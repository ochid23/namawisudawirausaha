(function () {
  document.documentElement.classList.add('js');

  const params = new URLSearchParams(window.location.search);
  const isPemaparanStage = document.body.classList.contains('pemaparan-mode');
  const isWisudaStage = document.body.classList.contains('obs-mode') && !isPemaparanStage;
  const isOperator = !isWisudaStage && !isPemaparanStage;
  const isTransparent = params.get('bg') === 'transparent';
  const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
  const isLocalServer = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  if ((isWisudaStage || isPemaparanStage) && isTransparent) {
    document.body.classList.add('obs-transparent');
  }

  const graduates = Array.isArray(window.WISUDA_DATA) ? window.WISUDA_DATA.slice() : [];

  const PEMAPARAN_SLIDES = [
    { id: 0, title: 'Tabel 1: Program Studi', sub: '7 program studi, total 42 peserta' },
    { id: 1, title: 'Tabel 2: Bidang Usaha', sub: '6 bidang usaha, total 42 usaha' },
  ];

  // Independent states
  let activeTab = 'wisuda'; // 'wisuda' | 'pemaparan'
  let wisudaState = { index: -1, showPoster: true, blackout: false };
  let pemaparanState = { index: 0, blackout: false };

  let wisudaPopup = null;
  let pemaparanPopup = null;
  let sseWisudaOk = false;
  let ssePemaparanOk = false;

  const WISUDA_KEY = 'wisuda_obs_state_v3';
  const PEMAPARAN_KEY = 'pemaparan_obs_state_v1';

  let chWisuda = null;
  let chPemaparan = null;
  try { chWisuda = new BroadcastChannel('wisuda_obs_sync_v3'); } catch (e) {}
  try { chPemaparan = new BroadcastChannel('pemaparan_obs_sync_v1'); } catch (e) {}

  function postServer(endpoint, payload) {
    if (!isHttp || !isLocalServer) return;
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }

  function broadcastWisuda() {
    const payload = { type: 'WISUDA_STATE', ...wisudaState, ts: Date.now() };
    postServer('/api/state', payload);
    try { localStorage.setItem(WISUDA_KEY, JSON.stringify(payload)); } catch (e) {}
    if (chWisuda) { try { chWisuda.postMessage(payload); } catch (e) {} }
    if (wisudaPopup && !wisudaPopup.closed) { try { wisudaPopup.postMessage(payload, '*'); } catch (e) {} }
    if (window.opener && !window.opener.closed && isWisudaStage) { try { window.opener.postMessage(payload, '*'); } catch (e) {} }
  }

  function broadcastPemaparan() {
    const payload = { type: 'PEMAPARAN_STATE', ...pemaparanState, ts: Date.now() };
    postServer('/api/pemaparan/state', payload);
    try { localStorage.setItem(PEMAPARAN_KEY, JSON.stringify(payload)); } catch (e) {}
    if (chPemaparan) { try { chPemaparan.postMessage(payload); } catch (e) {} }
    if (pemaparanPopup && !pemaparanPopup.closed) { try { pemaparanPopup.postMessage(payload, '*'); } catch (e) {} }
    if (window.opener && !window.opener.closed && isPemaparanStage) { try { window.opener.postMessage(payload, '*'); } catch (e) {} }
  }

  function applyWisudaRemote(incoming) {
    if (!incoming || typeof incoming.index !== 'number') return;
    const prevIdx = wisudaState.index;
    const prevPoster = wisudaState.showPoster;
    const prevBlack = wisudaState.blackout;
    wisudaState.index = Math.max(-1, Math.min(graduates.length - 1, incoming.index));
    if (typeof incoming.showPoster === 'boolean') wisudaState.showPoster = incoming.showPoster;
    if (typeof incoming.blackout === 'boolean') wisudaState.blackout = incoming.blackout;
    if (wisudaState.index !== prevIdx || wisudaState.showPoster !== prevPoster || wisudaState.blackout !== prevBlack) {
      if (isWisudaStage) renderWisudaStage(wisudaState.index !== prevIdx);
      if (isOperator) renderOperator();
    }
  }

  function applyPemaparanRemote(incoming) {
    if (!incoming || typeof incoming.index !== 'number') return;
    const prevIdx = pemaparanState.index;
    const prevBlack = pemaparanState.blackout;
    pemaparanState.index = Math.max(0, Math.min(PEMAPARAN_SLIDES.length - 1, incoming.index));
    if (typeof incoming.blackout === 'boolean') pemaparanState.blackout = incoming.blackout;
    if (pemaparanState.index !== prevIdx || pemaparanState.blackout !== prevBlack) {
      if (isPemaparanStage) renderPemaparanStage();
      if (isOperator) renderOperator();
    }
  }

  function connectSSE(endpoint, onMsg, onStatus) {
    if (!isHttp || !isLocalServer || typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource(endpoint);
      es.onopen = () => onStatus(true);
      es.onmessage = (ev) => {
        try { onMsg(JSON.parse(ev.data)); } catch (e) {}
      };
      es.onerror = () => {
        onStatus(false);
        es.close();
        setTimeout(() => connectSSE(endpoint, onMsg, onStatus), 1500);
      };
    } catch (e) {}
  }

  if (chWisuda) chWisuda.onmessage = (ev) => applyWisudaRemote(ev.data);
  if (chPemaparan) chPemaparan.onmessage = (ev) => applyPemaparanRemote(ev.data);

  window.addEventListener('storage', (ev) => {
    if (ev.key === WISUDA_KEY && ev.newValue) {
      try { applyWisudaRemote(JSON.parse(ev.newValue)); } catch (e) {}
    } else if (ev.key === PEMAPARAN_KEY && ev.newValue) {
      try { applyPemaparanRemote(JSON.parse(ev.newValue)); } catch (e) {}
    }
  });

  window.addEventListener('message', (ev) => {
    if (!ev.data) return;
    if (ev.data.type === 'WISUDA_STATE') applyWisudaRemote(ev.data);
    else if (ev.data.type === 'PEMAPARAN_STATE') applyPemaparanRemote(ev.data);
    else if (ev.data.type === 'WISUDA_REQUEST_STATE' && isOperator) broadcastWisuda();
    else if (ev.data.type === 'PEMAPARAN_REQUEST_STATE' && isOperator) broadcastPemaparan();
  });

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getInitials(name) {
    return (name || 'WW').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  }

  function getPhotoSrc(g) { return g.photoLocal || g.photoFallback || ''; }
  function getPosterSrc(g) { return g.posterLocal || g.posterFallback || ''; }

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
    let tried = false;
    imgEl.onerror = () => {
      if (!tried && secondarySrc && secondarySrc !== primarySrc) {
        tried = true;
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

  // ==========================================
  // STAGE 1: WISUDAWAN OBS (stage.html)
  // ==========================================
  function renderWisudaStage(animate = false) {
    const standbyView = document.getElementById('standbyView');
    const graduateView = document.getElementById('graduateView');
    const broadcastBug = document.getElementById('broadcastBug');
    const blackoutOverlay = document.getElementById('blackoutOverlay');
    if (!standbyView) return;

    blackoutOverlay.classList.toggle('hidden', !wisudaState.blackout);

    if (wisudaState.index < 0) {
      standbyView.classList.add('active');
      graduateView.classList.remove('active');
      broadcastBug.classList.remove('visible');
      return;
    }

    const g = graduates[wisudaState.index];
    standbyView.classList.remove('active');
    broadcastBug.classList.add('visible');

    document.getElementById('gradName').textContent = g.nama;
    document.getElementById('gradProdi').textContent = g.prodi;
    document.getElementById('gradNim').textContent = g.nim;
    document.getElementById('gradUsaha').textContent = g.namaUsaha || 'Usaha Mandiri';

    const bidangEl = document.getElementById('gradBidang');
    bidangEl.textContent = g.bidangUsaha || '';
    bidangEl.classList.toggle('hidden', !g.bidangUsaha);

    document.getElementById('gradInitials').textContent = getInitials(g.nama);
    setImageWithFallback(document.getElementById('gradPhoto'), document.getElementById('gradPhotoFallback'), g.photoLocal, g.photoFallback);

    const hasPoster = Boolean(g.posterLocal || g.posterFallback);
    graduateView.classList.toggle('no-poster', !wisudaState.showPoster || !hasPoster);
    if (wisudaState.showPoster && hasPoster) {
      setImageWithFallback(document.getElementById('gradPoster'), null, g.posterLocal, g.posterFallback, () => {
        graduateView.classList.add('no-poster');
      });
    }

    graduateView.classList.add('active');
    if (animate) {
      graduateView.classList.remove('animating');
      void graduateView.offsetWidth;
      graduateView.classList.add('animating');
    }
    preloadNeighbors(wisudaState.index);
  }

  // ==========================================
  // STAGE 2: PEMAPARAN OBS (pemaparan.html)
  // ==========================================
  function renderPemaparanStage() {
    const slides = document.querySelectorAll('.deck-slide');
    const bug = document.getElementById('pemaparanBug');
    const blackout = document.getElementById('pemaparanBlackout');
    if (!slides.length) return;

    blackout.classList.toggle('hidden', !pemaparanState.blackout);
    if (bug) {
      bug.classList.add('visible');
    }

    slides.forEach((s) => {
      const idx = Number(s.getAttribute('data-slide'));
      s.classList.toggle('active', idx === pemaparanState.index);
    });
  }

  // ==========================================
  // OPERATOR PANEL (index.html)
  // ==========================================
  function goWisuda(idx) {
    wisudaState.index = Math.max(-1, Math.min(graduates.length - 1, idx));
    wisudaState.blackout = false;
    if (isOperator) renderOperator();
    if (isWisudaStage) renderWisudaStage(true);
    broadcastWisuda();
  }

  function nextWisuda() {
    goWisuda(wisudaState.index >= graduates.length - 1 ? -1 : wisudaState.index + 1);
  }

  function prevWisuda() {
    goWisuda(wisudaState.index - 1);
  }

  function goPemaparan(idx) {
    pemaparanState.index = Math.max(0, Math.min(PEMAPARAN_SLIDES.length - 1, idx));
    pemaparanState.blackout = false;
    if (isOperator) renderOperator();
    if (isPemaparanStage) renderPemaparanStage();
    broadcastPemaparan();
  }

  function nextPemaparan() {
    goPemaparan(pemaparanState.index >= PEMAPARAN_SLIDES.length - 1 ? 0 : pemaparanState.index + 1);
  }

  function prevPemaparan() {
    goPemaparan(pemaparanState.index - 1);
  }

  function getPageUrl(filename) {
    const base = window.location.href.split('?')[0].split('#')[0];
    if (base.endsWith('/')) return `${base}${filename}`;
    if (base.endsWith('index.html')) return base.replace(/index\.html$/, filename);
    return `${base.replace(/\/[^/]*$/, '')}/${filename}`;
  }

  function renderWisudaPreview(container, idx) {
    if (idx < 0) {
      container.innerHTML = `<div class="preview-meta"><h2>Layar Standby</h2><p>Logo Universitas AMIKOM Yogyakarta</p><span>Siap menampilkan wisudawan #01</span></div>`;
      return;
    }
    if (idx >= graduates.length) {
      container.innerHTML = `<div class="preview-meta"><h3>Selesai</h3><p>Kembali ke Standby</p><span>42 wisudawan selesai ditampilkan</span></div>`;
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

  function renderPemaparanPreview(container, idx) {
    const s = PEMAPARAN_SLIDES[idx];
    if (!s) {
      container.innerHTML = `<div class="preview-meta"><h3>Akhir pemaparan</h3><p>Kembali ke Slide 1 (Cover)</p><span>Total ${PEMAPARAN_SLIDES.length} slide</span></div>`;
      return;
    }
    container.innerHTML = `
      <div class="preview-meta">
        <h3>Slide ${idx + 1}: ${escapeHtml(s.title)}</h3>
        <p>${escapeHtml(s.sub)}</p>
        <span>${idx + 1} dari ${PEMAPARAN_SLIDES.length}</span>
      </div>
    `;
  }

  function renderOperator() {
    // Tab visibility
    const isP = activeTab === 'pemaparan';
    document.getElementById('panelWisuda').classList.toggle('hidden', isP);
    document.getElementById('panelPemaparan').classList.toggle('hidden', !isP);
    document.getElementById('tabBtnWisuda').classList.toggle('active', !isP);
    document.getElementById('tabBtnWisuda').setAttribute('aria-selected', String(!isP));
    document.getElementById('tabBtnPemaparan').classList.toggle('active', isP);
    document.getElementById('tabBtnPemaparan').setAttribute('aria-selected', String(isP));

    // Top action button labels
    const openBtn = document.getElementById('cBtnOpenStage');
    openBtn.textContent = isP ? 'Buka OBS Pemaparan' : 'Buka OBS Wisudawan';

    // Status pill
    const statusEl = document.getElementById('consoleStatus');
    const syncLabel = (isP ? ssePemaparanOk : sseWisudaOk) ? 'Server OBS aktif' : (isHttp ? 'Browser sync' : 'Jalankan START-WISUDA.bat');
    if (isP) {
      const pTxt = pemaparanState.blackout ? 'Layar gelap' : `Slide ${pemaparanState.index + 1} / ${PEMAPARAN_SLIDES.length}`;
      statusEl.textContent = `${pTxt}, ${syncLabel}`;
    } else {
      const wTxt = wisudaState.blackout ? 'Layar gelap' : (wisudaState.index < 0 ? 'Standby' : `Live ${String(wisudaState.index + 1).padStart(2, '0')} / ${graduates.length}`);
      statusEl.textContent = `${wTxt}, ${syncLabel}`;
    }

    // Wisudawan panel
    renderWisudaPreview(document.getElementById('cLiveContent'), wisudaState.index);
    renderWisudaPreview(document.getElementById('cNextContent'), wisudaState.index + 1);
    document.getElementById('cBtnLayout').textContent = wisudaState.showPoster ? 'Poster: aktif' : 'Poster: mati';
    document.getElementById('cBtnBlackout').textContent = wisudaState.blackout ? 'Layar gelap: aktif' : 'Layar gelap';

    const q = (document.getElementById('cSearchInput')?.value || '').trim().toLowerCase();
    const queueList = document.getElementById('cQueueList');
    queueList.innerHTML = '';
    graduates.forEach((g, idx) => {
      const hay = `${g.nama} ${g.nim} ${g.prodi} ${g.namaUsaha} ${g.bidangUsaha}`.toLowerCase();
      if (q && !hay.includes(q)) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `drawer-item ${wisudaState.index === idx ? 'active' : ''}`;
      btn.innerHTML = `
        <img class="drawer-thumb" src="${escapeHtml(getPhotoSrc(g))}" width="40" height="50" alt="" loading="lazy" onerror="this.style.visibility='hidden'" />
        <div class="drawer-item-info">
          <div class="drawer-item-name">${escapeHtml(g.nama)}</div>
          <div class="drawer-item-sub">${escapeHtml(g.namaUsaha)}</div>
        </div>
        <span class="drawer-item-num">${String(idx + 1).padStart(2, '0')}</span>
      `;
      btn.onclick = () => goWisuda(idx);
      queueList.appendChild(btn);
    });

    // Pemaparan panel
    renderPemaparanPreview(document.getElementById('pLiveContent'), pemaparanState.index);
    renderPemaparanPreview(document.getElementById('pNextContent'), pemaparanState.index + 1);
    document.getElementById('pBtnBlackout').textContent = pemaparanState.blackout ? 'Layar gelap Pemaparan: aktif' : 'Layar gelap Pemaparan';

    const pList = document.getElementById('pSlideList');
    pList.innerHTML = '';
    PEMAPARAN_SLIDES.forEach((s, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `drawer-item ${pemaparanState.index === idx ? 'active' : ''}`;
      btn.innerHTML = `
        <div class="drawer-item-info">
          <div class="drawer-item-name">${escapeHtml(s.title)}</div>
          <div class="drawer-item-sub">${escapeHtml(s.sub)}</div>
        </div>
        <span class="drawer-item-num">0${idx + 1}</span>
      `;
      btn.onclick = () => goPemaparan(idx);
      pList.appendChild(btn);
    });
  }

  // ==========================================
  // BINDINGS & INIT
  // ==========================================
  if (isOperator) {
    document.getElementById('tabBtnWisuda').onclick = (e) => { e.currentTarget.blur(); activeTab = 'wisuda'; renderOperator(); };
    document.getElementById('tabBtnPemaparan').onclick = (e) => { e.currentTarget.blur(); activeTab = 'pemaparan'; renderOperator(); };

    // Wisuda controls
    document.getElementById('cBtnStandby').onclick = () => goWisuda(-1);
    document.getElementById('cBtnPrev').onclick = prevWisuda;
    document.getElementById('cBtnNext').onclick = nextWisuda;
    document.getElementById('cBtnLayout').onclick = () => {
      wisudaState.showPoster = !wisudaState.showPoster;
      renderOperator();
      broadcastWisuda();
    };
    document.getElementById('cBtnBlackout').onclick = () => {
      wisudaState.blackout = !wisudaState.blackout;
      renderOperator();
      broadcastWisuda();
    };
    document.getElementById('cSearchInput').oninput = renderOperator;

    // Pemaparan controls
    document.getElementById('pBtnCover').onclick = () => goPemaparan(0);
    document.getElementById('pBtnPrev').onclick = prevPemaparan;
    document.getElementById('pBtnNext').onclick = nextPemaparan;
    document.getElementById('pBtnBlackout').onclick = () => {
      pemaparanState.blackout = !pemaparanState.blackout;
      renderOperator();
      broadcastPemaparan();
    };

    // Open dedicated OBS popup for active tab
    document.getElementById('cBtnOpenStage').onclick = () => {
      if (activeTab === 'pemaparan') {
        pemaparanPopup = window.open(getPageUrl('pemaparan.html'), 'WisudaOBSPemaparan', 'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no');
        setTimeout(broadcastPemaparan, 500);
        setTimeout(broadcastPemaparan, 1200);
      } else {
        wisudaPopup = window.open(getPageUrl('stage.html'), 'WisudaOBSStage', 'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no');
        setTimeout(broadcastWisuda, 500);
        setTimeout(broadcastWisuda, 1200);
      }
    };

    const copyBtn = document.getElementById('cBtnCopyLink');
    copyBtn.onclick = () => {
      const url = getPageUrl(activeTab === 'pemaparan' ? 'pemaparan.html' : 'stage.html');
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(() => {
          copyBtn.textContent = 'Link tersalin';
          setTimeout(() => { copyBtn.textContent = 'Salin link OBS'; }, 1800);
        }).catch(() => window.prompt('Salin link OBS:', url));
      } else {
        window.prompt('Salin link OBS:', url);
      }
    };

    connectSSE('/api/events', applyWisudaRemote, (ok) => { sseWisudaOk = ok; renderOperator(); });
    connectSSE('/api/pemaparan/events', applyPemaparanRemote, (ok) => { ssePemaparanOk = ok; renderOperator(); });
    renderOperator();
  } else if (isWisudaStage) {
    if (window.opener && !window.opener.closed) {
      try { window.opener.postMessage({ type: 'WISUDA_REQUEST_STATE' }, '*'); } catch (e) {}
    }
    connectSSE('/api/events', applyWisudaRemote, () => {});
    renderWisudaStage(false);
  } else if (isPemaparanStage) {
    if (window.opener && !window.opener.closed) {
      try { window.opener.postMessage({ type: 'PEMAPARAN_REQUEST_STATE' }, '*'); } catch (e) {}
    }
    connectSSE('/api/pemaparan/events', applyPemaparanRemote, () => {});
    renderPemaparanStage();
  }

  // Global keyboard shortcuts (work in Panel Operator, stage.html, AND pemaparan.html)
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (isTyping) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }

    const controlPemaparan = isPemaparanStage || (isOperator && activeTab === 'pemaparan');
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown') {
      e.preventDefault();
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') {
        document.activeElement.blur();
      }
      if (controlPemaparan) nextPemaparan(); else nextWisuda();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault();
      if (document.activeElement && document.activeElement.tagName === 'BUTTON') {
        document.activeElement.blur();
      }
      if (controlPemaparan) prevPemaparan(); else prevWisuda();
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (controlPemaparan) goPemaparan(0); else goWisuda(-1);
    } else if (e.key === 'b' || e.key === 'B') {
      e.preventDefault();
      if (controlPemaparan) {
        pemaparanState.blackout = !pemaparanState.blackout;
        if (isPemaparanStage) renderPemaparanStage();
        if (isOperator) renderOperator();
        broadcastPemaparan();
      } else {
        wisudaState.blackout = !wisudaState.blackout;
        if (isWisudaStage) renderWisudaStage(false);
        if (isOperator) renderOperator();
        broadcastWisuda();
      }
    } else if (!controlPemaparan && (e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      wisudaState.showPoster = !wisudaState.showPoster;
      if (isWisudaStage) renderWisudaStage(false);
      if (isOperator) renderOperator();
      broadcastWisuda();
    }
  });
})();
