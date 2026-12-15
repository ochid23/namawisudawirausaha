(function () {
  document.documentElement.classList.add('js');
  const STORAGE_KEY = 'wisuda_wirausaha_state_v1';
  const isConsoleMode = new URLSearchParams(window.location.search).get('mode') === 'operator';

  let originalData = Array.isArray(window.WISUDA_DATA) ? window.WISUDA_DATA.slice() : [];
  let graduates = originalData.slice();

  // Slide index: -1 = Cover, 0..N-1 = Graduate, N = Closing
  let state = {
    index: -1,
    showPoster: true,
    blackout: false,
    sortBy: 'original',
  };

  let hudPinnedHidden = false;
  let hudTimer = null;
  let drawerOpen = false;
  let posterModalOpen = false;

  // Cross-window sync (BroadcastChannel + localStorage fallback)
  let channel = null;
  try {
    channel = new BroadcastChannel('wisuda_wirausaha_sync');
  } catch (e) {
    channel = null;
  }

  function broadcastState() {
    const payload = { ...state, ts: Date.now() };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {}
    if (channel) {
      try {
        channel.postMessage(payload);
      } catch (e) {}
    }
  }

  function applyRemoteState(incoming) {
    if (!incoming || typeof incoming.index !== 'number') return;
    const sortChanged = incoming.sortBy && incoming.sortBy !== state.sortBy;
    state.index = Math.max(-1, Math.min(graduates.length, incoming.index));
    if (typeof incoming.showPoster === 'boolean') state.showPoster = incoming.showPoster;
    if (typeof incoming.blackout === 'boolean') state.blackout = incoming.blackout;
    if (sortChanged) {
      state.sortBy = incoming.sortBy;
      applySort(state.sortBy, false);
    }
    render();
  }

  if (channel) {
    channel.onmessage = (ev) => applyRemoteState(ev.data);
  }
  window.addEventListener('storage', (ev) => {
    if (ev.key === STORAGE_KEY && ev.newValue) {
      try {
        applyRemoteState(JSON.parse(ev.newValue));
      } catch (e) {}
    }
  });

  function getInitials(name) {
    return (name || 'WW')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('');
  }

  function getPhotoSrc(g) {
    return g.photoLocal || g.photoFallback || '';
  }

  function getPosterSrc(g) {
    return g.posterLocal || g.posterFallback || '';
  }

  function setImageWithFallback(imgEl, fallbackEl, primarySrc, secondarySrc, onAllFail) {
    imgEl.onerror = null;
    imgEl.onload = null;
    if (!primarySrc && !secondarySrc) {
      imgEl.classList.add('hidden');
      if (fallbackEl) fallbackEl.classList.remove('hidden');
      if (onAllFail) onAllFail();
      return;
    }

    imgEl.classList.remove('hidden');
    if (fallbackEl) fallbackEl.classList.add('hidden');

    let triedFallback = false;
    imgEl.onerror = () => {
      if (!triedFallback && secondarySrc && secondarySrc !== primarySrc) {
        triedFallback = true;
        imgEl.src = secondarySrc;
      } else {
        imgEl.classList.add('hidden');
        if (fallbackEl) fallbackEl.classList.remove('hidden');
        if (onAllFail) onAllFail();
      }
    };
    imgEl.src = primarySrc || secondarySrc;
  }

  function preloadNeighbors(idx) {
    [idx + 1, idx + 2, idx - 1].forEach((n) => {
      if (n >= 0 && n < graduates.length) {
        const g = graduates[n];
        const p = getPhotoSrc(g);
        const po = getPosterSrc(g);
        if (p) { const i = new Image(); i.src = p; }
        if (po) { const i2 = new Image(); i2.src = po; }
      }
    });
  }

  function applySort(mode, shouldBroadcast = true) {
    state.sortBy = mode;
    const currentId = state.index >= 0 && state.index < graduates.length ? graduates[state.index].id : null;

    graduates = originalData.slice();
    if (mode === 'name') {
      graduates.sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
    } else if (mode === 'prodi') {
      graduates.sort((a, b) => a.prodi.localeCompare(b.prodi, 'id') || a.nama.localeCompare(b.nama, 'id'));
    } else if (mode === 'usaha') {
      graduates.sort((a, b) => a.namaUsaha.localeCompare(b.namaUsaha, 'id'));
    }

    if (currentId !== null) {
      const newIdx = graduates.findIndex((g) => g.id === currentId);
      if (newIdx !== -1) state.index = newIdx;
    }

    const sortSel = document.getElementById('sortSelect');
    const cSortSel = document.getElementById('cSortSelect');
    if (sortSel) sortSel.value = mode;
    if (cSortSel) cSortSel.value = mode;

    render();
    if (shouldBroadcast) broadcastState();
  }

  function goTo(newIdx) {
    const clamped = Math.max(-1, Math.min(graduates.length, newIdx));
    if (clamped === state.index && !state.blackout) return;
    state.index = clamped;
    state.blackout = false;
    closePosterModal();
    render(true);
    broadcastState();
  }

  function nextSlide() {
    goTo(state.index + 1);
  }

  function prevSlide() {
    goTo(state.index - 1);
  }

  function toggleBlackout() {
    state.blackout = !state.blackout;
    render();
    broadcastState();
  }

  function togglePosterLayout() {
    state.showPoster = !state.showPoster;
    render();
    broadcastState();
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==========================================
  // STAGE VIEW RENDERING
  // ==========================================
  const el = {
    stageApp: document.getElementById('stageApp'),
    consoleApp: document.getElementById('consoleApp'),
    coverSlide: document.getElementById('coverSlide'),
    graduateSlide: document.getElementById('graduateSlide'),
    closingSlide: document.getElementById('closingSlide'),
    slideCounter: document.getElementById('slideCounter'),
    totalGraduatesCount: document.getElementById('totalGraduatesCount'),
    closingCount: document.getElementById('closingCount'),
    stageProgressFill: document.getElementById('stageProgressFill'),
    blackoutOverlay: document.getElementById('blackoutOverlay'),
    gradPhoto: document.getElementById('gradPhoto'),
    gradPhotoFallback: document.getElementById('gradPhotoFallback'),
    gradInitials: document.getElementById('gradInitials'),
    gradNim: document.getElementById('gradNim'),
    gradProdi: document.getElementById('gradProdi'),
    gradNumber: document.getElementById('gradNumber'),
    gradName: document.getElementById('gradName'),
    gradBidang: document.getElementById('gradBidang'),
    gradUsaha: document.getElementById('gradUsaha'),
    gradDeskripsi: document.getElementById('gradDeskripsi'),
    gradMeta: document.getElementById('gradMeta'),
    gradPoster: document.getElementById('gradPoster'),
    gradPosterFallback: document.getElementById('gradPosterFallback'),
    posterCard: document.getElementById('posterCard'),
    posterModal: document.getElementById('posterModal'),
    posterModalImg: document.getElementById('posterModalImg'),
    posterModalCaption: document.getElementById('posterModalCaption'),
    operatorHud: document.getElementById('operatorHud'),
    jumpDrawer: document.getElementById('jumpDrawer'),
    searchInput: document.getElementById('searchInput'),
    drawerList: document.getElementById('drawerList'),
    btnLayout: document.getElementById('btnLayout'),
  };

  function renderStage(animate = false) {
    el.totalGraduatesCount.textContent = String(graduates.length);
    if (el.closingCount) el.closingCount.textContent = String(graduates.length);
    el.blackoutOverlay.classList.toggle('hidden', !state.blackout);
    el.btnLayout.textContent = state.showPoster ? 'Poster aktif' : 'Poster mati';

    el.coverSlide.classList.remove('active');
    el.graduateSlide.classList.remove('active');
    el.closingSlide.classList.remove('active');

    if (state.index < 0) {
      el.coverSlide.classList.add('active');
      el.slideCounter.textContent = 'Standby';
      el.stageProgressFill.style.transform = 'scaleX(0)';
    } else if (state.index >= graduates.length) {
      el.closingSlide.classList.add('active');
      el.slideCounter.textContent = 'Selesai';
      el.stageProgressFill.style.transform = 'scaleX(1)';
    } else {
      const g = graduates[state.index];
      const numStr = String(state.index + 1).padStart(2, '0');
      const totalStr = String(graduates.length).padStart(2, '0');
      const ratio = (state.index + 1) / Math.max(1, graduates.length);

      el.slideCounter.textContent = `${numStr} / ${totalStr}`;
      el.stageProgressFill.style.transform = `scaleX(${ratio.toFixed(4)})`;

      el.gradName.textContent = g.nama;
      el.gradNim.textContent = g.nim;
      el.gradProdi.textContent = g.prodi;
      el.gradUsaha.textContent = g.namaUsaha || 'Usaha Mandiri';
      el.gradBidang.textContent = g.bidangUsaha || 'Wirausaha';
      el.gradDeskripsi.textContent = g.deskripsi || 'Usaha rintisan mahasiswa wirausaha Universitas AMIKOM Yogyakarta.';
      el.gradInitials.textContent = getInitials(g.nama);

      // Build clean metadata definition list
      el.gradMeta.innerHTML = '';
      const metaItems = [];
      if (g.medsos) {
        const cleanMed = g.medsos.replace(/https?:\/\/(www\.)?/gi, '').slice(0, 42);
        metaItems.push({ label: 'Media sosial', val: cleanMed });
      }
      if (g.website) {
        const cleanWeb = g.website.replace(/https?:\/\/(www\.)?/gi, '').slice(0, 36);
        metaItems.push({ label: 'Website', val: cleanWeb });
      }
      if (g.legalitas) {
        metaItems.push({ label: 'Legalitas', val: g.legalitas });
      }

      el.gradMeta.classList.toggle('hidden', metaItems.length === 0);
      metaItems.slice(0, 3).forEach((m) => {
        const pair = document.createElement('div');
        pair.className = 'meta-pair';
        pair.innerHTML = `<dt>${escapeHtml(m.label)}</dt><dd>${escapeHtml(m.val)}</dd>`;
        el.gradMeta.appendChild(pair);
      });

      // Photo
      setImageWithFallback(el.gradPhoto, el.gradPhotoFallback, g.photoLocal, g.photoFallback);

      // Poster
      const hasPoster = Boolean(g.posterLocal || g.posterFallback);
      el.graduateSlide.classList.toggle('no-poster', !state.showPoster || !hasPoster);
      if (state.showPoster && hasPoster) {
        setImageWithFallback(el.gradPoster, el.gradPosterFallback, g.posterLocal, g.posterFallback, () => {
          el.graduateSlide.classList.add('no-poster');
        });
      }

      el.graduateSlide.classList.add('active');
      if (animate) {
        el.graduateSlide.classList.remove('animating');
        void el.graduateSlide.offsetWidth;
        el.graduateSlide.classList.add('animating');
      }

      preloadNeighbors(state.index);
    }

    if (drawerOpen) renderDrawerList();
  }

  function renderDrawerList() {
    const q = (el.searchInput.value || '').trim().toLowerCase();
    el.drawerList.innerHTML = '';

    if (!q) {
      const coverBtn = document.createElement('button');
      coverBtn.type = 'button';
      coverBtn.className = `drawer-item ${state.index === -1 ? 'active' : ''}`;
      coverBtn.innerHTML = `
        <div class="drawer-item-info">
          <div class="drawer-item-name">Halaman cover</div>
          <div class="drawer-item-sub">Tampilan pembuka sebelum wisudawan pertama</div>
        </div>
        <span class="drawer-item-num">00</span>
      `;
      coverBtn.onclick = () => { goTo(-1); toggleDrawer(false); };
      el.drawerList.appendChild(coverBtn);
    }

    graduates.forEach((g, idx) => {
      const hay = `${g.nama} ${g.nim} ${g.prodi} ${g.namaUsaha} ${g.bidangUsaha}`.toLowerCase();
      if (q && !hay.includes(q)) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `drawer-item ${state.index === idx ? 'active' : ''}`;
      const thumbSrc = getPhotoSrc(g);
      btn.innerHTML = `
        <img class="drawer-thumb" src="${escapeHtml(thumbSrc)}" width="40" height="50" alt="" loading="lazy" onerror="this.style.visibility='hidden'" />
        <div class="drawer-item-info">
          <div class="drawer-item-name">${escapeHtml(g.nama)}</div>
          <div class="drawer-item-sub">${escapeHtml(g.namaUsaha)}, ${escapeHtml(g.prodi)}</div>
        </div>
        <span class="drawer-item-num">${String(idx + 1).padStart(2, '0')}</span>
      `;
      btn.onclick = () => {
        goTo(idx);
        toggleDrawer(false);
      };
      el.drawerList.appendChild(btn);
    });
  }

  function toggleDrawer(force) {
    drawerOpen = typeof force === 'boolean' ? force : !drawerOpen;
    el.jumpDrawer.classList.toggle('hidden', !drawerOpen);
    if (drawerOpen) {
      renderDrawerList();
      setTimeout(() => {
        el.searchInput.focus();
        el.searchInput.select();
      }, 30);
    }
  }

  function openPosterModal() {
    if (state.index < 0 || state.index >= graduates.length) return;
    const g = graduates[state.index];
    const src = getPosterSrc(g);
    if (!src) return;
    posterModalOpen = true;
    el.posterModalImg.src = src;
    el.posterModalCaption.textContent = `${g.namaUsaha}, ${g.nama}`;
    el.posterModal.classList.remove('hidden');
  }

  function closePosterModal() {
    posterModalOpen = false;
    if (el.posterModal) el.posterModal.classList.add('hidden');
  }

  function showHudTemporarily() {
    if (isConsoleMode || hudPinnedHidden) return;
    el.operatorHud.classList.remove('hud-hidden');
    el.stageApp.classList.remove('cursor-hidden');
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => {
      if (!drawerOpen && !posterModalOpen) {
        el.operatorHud.classList.add('hud-hidden');
        if (document.fullscreenElement) {
          el.stageApp.classList.add('cursor-hidden');
        }
      }
    }, 3000);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  // ==========================================
  // OPERATOR CONSOLE VIEW RENDERING
  // ==========================================
  function renderPreviewCard(container, idx) {
    if (idx < 0) {
      container.innerHTML = `
        <div class="preview-meta">
          <h3>Halaman cover</h3>
          <p>Wisuda Wirausaha, Universitas AMIKOM Yogyakarta</p>
          <span>Siap memulai presentasi</span>
        </div>
      `;
      return;
    }
    if (idx >= graduates.length) {
      container.innerHTML = `
        <div class="preview-meta">
          <h3>Halaman penutup</h3>
          <p>Semua wisudawan telah ditampilkan</p>
          <span>Selesai (${graduates.length} wisudawan)</span>
        </div>
      `;
      return;
    }
    const g = graduates[idx];
    const num = String(idx + 1).padStart(2, '0');
    container.innerHTML = `
      <img src="${escapeHtml(getPhotoSrc(g))}" width="74" height="96" alt="" onerror="this.style.visibility='hidden'" />
      <div class="preview-meta">
        <h3>${num}. ${escapeHtml(g.nama)}</h3>
        <p>${escapeHtml(g.namaUsaha)}</p>
        <span>${escapeHtml(g.nim)}, ${escapeHtml(g.prodi)}</span>
      </div>
    `;
  }

  function renderConsole() {
    const liveBox = document.getElementById('cLiveContent');
    const nextBox = document.getElementById('cNextContent');
    const queueList = document.getElementById('cQueueList');
    const q = (document.getElementById('cSearchInput')?.value || '').trim().toLowerCase();

    renderPreviewCard(liveBox, state.index);
    renderPreviewCard(nextBox, state.index + 1);

    const statusEl = document.getElementById('consoleStatus');
    if (statusEl) {
      statusEl.textContent = state.blackout
        ? 'Layar sedang gelap'
        : state.index < 0
          ? 'Cover aktif'
          : state.index >= graduates.length
            ? 'Penutup aktif'
            : `Slide ${state.index + 1} dari ${graduates.length}`;
    }

    queueList.innerHTML = '';
    graduates.forEach((g, idx) => {
      const hay = `${g.nama} ${g.nim} ${g.prodi} ${g.namaUsaha} ${g.bidangUsaha}`.toLowerCase();
      if (q && !hay.includes(q)) return;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `drawer-item ${state.index === idx ? 'active' : ''}`;
      btn.innerHTML = `
        <img class="drawer-thumb" src="${escapeHtml(getPhotoSrc(g))}" width="40" height="50" alt="" loading="lazy" onerror="this.style.visibility='hidden'" />
        <div class="drawer-item-info">
          <div class="drawer-item-name">${escapeHtml(g.nama)}</div>
          <div class="drawer-item-sub">${escapeHtml(g.namaUsaha)}, ${escapeHtml(g.prodi)}</div>
        </div>
        <span class="drawer-item-num">${String(idx + 1).padStart(2, '0')}</span>
      `;
      btn.onclick = () => goTo(idx);
      queueList.appendChild(btn);
    });
  }

  function render(animate = false) {
    if (isConsoleMode) {
      renderConsole();
    } else {
      renderStage(animate);
    }
  }

  // ==========================================
  // CSV IMPORT
  // ==========================================
  function parseCSVText(str) {
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < str.length; i++) {
      const c = str[i], n = str[i + 1];
      if (inQuotes) {
        if (c === '"' && n === '"') { field += '"'; i++; }
        else if (c === '"') { inQuotes = false; }
        else { field += c; }
      } else {
        if (c === '"') { inQuotes = true; }
        else if (c === ',') { row.push(field); field = ''; }
        else if (c === '\r' && n === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
        else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
        else { field += c; }
      }
    }
    if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
    return rows;
  }

  function extractDriveId(url) {
    if (!url) return null;
    const m1 = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m1) return m1[1];
    const m2 = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (m2) return m2[1];
    return null;
  }

  function handleCsvUpload(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const rows = parseCSVText(String(reader.result || ''));
      if (rows.length < 2) return;
      const parsed = rows.slice(1).filter((r) => r[2] && r[2].trim()).map((r, idx) => {
        const posterId = extractDriveId(r[19] || '');
        const photoId = extractDriveId(r[20] || '');
        return {
          id: idx + 1,
          nama: (r[2] || '').trim(),
          nim: (r[3] || '').trim(),
          prodi: (r[4] || '').trim(),
          namaUsaha: (r[9] || '').trim(),
          bidangUsaha: (r[10] || '').trim(),
          legalitas: (r[12] || '').trim(),
          website: (r[16] || '').trim(),
          medsos: (r[17] || '').trim(),
          deskripsi: (r[18] || '').trim(),
          photoLocal: '',
          posterLocal: '',
          photoFallback: photoId ? `https://lh3.googleusercontent.com/d/${photoId}=w1000` : '',
          posterFallback: posterId ? `https://lh3.googleusercontent.com/d/${posterId}=w1400` : '',
        };
      });
      if (parsed.length > 0) {
        originalData = parsed;
        state.index = -1;
        applySort(state.sortBy);
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  // ==========================================
  // EVENT LISTENERS
  // ==========================================
  function bindEvents() {
    if (isConsoleMode) {
      el.stageApp.classList.add('hidden');
      el.consoleApp.classList.remove('hidden');
      document.title = 'Panel Operator, Wisuda Wirausaha';

      document.getElementById('cBtnCover').onclick = () => goTo(-1);
      document.getElementById('cBtnPrev').onclick = prevSlide;
      document.getElementById('cBtnNext').onclick = nextSlide;
      document.getElementById('cBtnBlackout').onclick = toggleBlackout;
      document.getElementById('cBtnLayout').onclick = togglePosterLayout;
      document.getElementById('cSearchInput').oninput = renderConsole;
      document.getElementById('cSortSelect').onchange = (e) => applySort(e.target.value);
    } else {
      document.getElementById('btnStart').onclick = () => goTo(0);
      document.getElementById('btnCoverList').onclick = () => toggleDrawer(true);
      document.getElementById('btnBackCover').onclick = () => goTo(-1);

      document.getElementById('btnCover').onclick = () => goTo(-1);
      document.getElementById('btnPrev').onclick = prevSlide;
      document.getElementById('btnNext').onclick = nextSlide;
      document.getElementById('btnDrawer').onclick = () => toggleDrawer();
      document.getElementById('closeDrawer').onclick = () => toggleDrawer(false);
      document.getElementById('btnLayout').onclick = togglePosterLayout;
      document.getElementById('btnBlackout').onclick = toggleBlackout;
      document.getElementById('btnFullscreen').onclick = toggleFullscreen;
      document.getElementById('btnOpenConsole').onclick = () => {
        const url = `${window.location.href.split('?')[0]}?mode=operator`;
        window.open(url, 'WisudaOperatorConsole', 'width=1180,height=740');
      };

      el.posterCard.onclick = openPosterModal;
      document.getElementById('closePosterModal').onclick = closePosterModal;
      document.getElementById('posterModalBackdrop').onclick = closePosterModal;

      el.searchInput.oninput = renderDrawerList;
      el.searchInput.onkeydown = (e) => {
        if (e.key === 'Enter') {
          const first = el.drawerList.querySelector('.drawer-item');
          if (first) first.click();
        } else if (e.key === 'Escape') {
          toggleDrawer(false);
        }
      };

      document.getElementById('sortSelect').onchange = (e) => applySort(e.target.value);
      document.getElementById('csvFileInput').onchange = (e) => {
        if (e.target.files && e.target.files[0]) handleCsvUpload(e.target.files[0]);
      };

      window.addEventListener('mousemove', showHudTemporarily);
      window.addEventListener('touchstart', showHudTemporarily);
      showHudTemporarily();
    }

    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (isTyping) {
        if (e.key === 'Escape') {
          e.target.blur();
          if (drawerOpen) toggleDrawer(false);
        }
        return;
      }

      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        nextSlide();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        prevSlide();
      } else if (e.key === 'Home') {
        e.preventDefault();
        goTo(-1);
      } else if (e.key === 'End') {
        e.preventDefault();
        goTo(graduates.length - 1);
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        toggleBlackout();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        togglePosterLayout();
      } else if (!isConsoleMode && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        toggleFullscreen();
      } else if (!isConsoleMode && (e.key === 'g' || e.key === 'G' || e.key === '/')) {
        e.preventDefault();
        toggleDrawer(true);
      } else if (!isConsoleMode && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        if (posterModalOpen) closePosterModal();
        else openPosterModal();
      } else if (!isConsoleMode && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        hudPinnedHidden = !hudPinnedHidden;
        el.operatorHud.classList.toggle('hud-hidden', hudPinnedHidden);
        if (!hudPinnedHidden) showHudTemporarily();
      } else if (e.key === 'Escape') {
        if (posterModalOpen) closePosterModal();
        else if (drawerOpen) toggleDrawer(false);
        else if (state.blackout) toggleBlackout();
      }
    });
  }

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved && typeof saved.index === 'number') {
      state.index = Math.max(-1, Math.min(graduates.length, saved.index));
      if (typeof saved.showPoster === 'boolean') state.showPoster = saved.showPoster;
      if (typeof saved.blackout === 'boolean') state.blackout = saved.blackout;
      if (saved.sortBy) state.sortBy = saved.sortBy;
    }
  } catch (e) {}

  bindEvents();
  applySort(state.sortBy, false);
})();
