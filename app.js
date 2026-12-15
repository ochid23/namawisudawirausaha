(function () {
  document.documentElement.classList.add('js');

  const STORAGE_KEY = 'wisuda_obs_state_v3';
  const params = new URLSearchParams(window.location.search);
  const isObsStage = document.body.classList.contains('obs-mode') || params.get('mode') === 'obs';
  const isTransparent = params.get('bg') === 'transparent';
  const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
  const isLocalServer = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  if (isObsStage && isTransparent) {
    document.body.classList.add('obs-transparent');
  }

  const graduates = Array.isArray(window.WISUDA_DATA) ? window.WISUDA_DATA.slice() : [];

  // index: -1 = Standby Logo, 0..N-1 = Graduate
  let state = {
    index: -1,
    showPoster: true,
    blackout: false,
  };

  let obsPopup = null;
  let sseConnected = false;

  // Browser-to-browser fallback sync (BroadcastChannel + localStorage + postMessage)
  let channel = null;
  try {
    channel = new BroadcastChannel('wisuda_obs_sync_v3');
  } catch (e) {
    channel = null;
  }

  function pushToLocalServer(payload) {
    if (!isHttp || !isLocalServer) return;
    fetch('/api/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }

  function broadcastState() {
    const payload = { type: 'WISUDA_STATE', ...state, ts: Date.now() };
    pushToLocalServer(payload);

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {}
    if (channel) {
      try {
        channel.postMessage(payload);
      } catch (e) {}
    }
    if (obsPopup && !obsPopup.closed) {
      try {
        obsPopup.postMessage(payload, '*');
      } catch (e) {}
    }
    if (window.opener && !window.opener.closed) {
      try {
        window.opener.postMessage(payload, '*');
      } catch (e) {}
    }
  }

  function applyRemoteState(incoming) {
    if (!incoming || typeof incoming.index !== 'number') return;
    const prevIdx = state.index;
    const prevPoster = state.showPoster;
    const prevBlackout = state.blackout;

    state.index = Math.max(-1, Math.min(graduates.length - 1, incoming.index));
    if (typeof incoming.showPoster === 'boolean') state.showPoster = incoming.showPoster;
    if (typeof incoming.blackout === 'boolean') state.blackout = incoming.blackout;

    if (state.index !== prevIdx || state.showPoster !== prevPoster || state.blackout !== prevBlackout) {
      render(state.index !== prevIdx);
    }
  }

  // Connect to local SSE server (works across OBS Browser Source, Chrome, Edge, any window!)
  function connectSSE() {
    if (!isHttp || !isLocalServer || typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource('/api/events');
      es.onopen = () => {
        sseConnected = true;
        if (!isObsStage) render(false);
      };
      es.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          applyRemoteState(data);
        } catch (e) {}
      };
      es.onerror = () => {
        sseConnected = false;
        es.close();
        setTimeout(connectSSE, 1500);
      };
    } catch (e) {}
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
  window.addEventListener('message', (ev) => {
    if (ev.data && ev.data.type === 'WISUDA_STATE') {
      applyRemoteState(ev.data);
    } else if (ev.data && ev.data.type === 'WISUDA_REQUEST_STATE' && !isObsStage) {
      broadcastState();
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

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function goTo(newIdx) {
    const clamped = Math.max(-1, Math.min(graduates.length - 1, newIdx));
    state.index = clamped;
    state.blackout = false;
    render(true);
    broadcastState();
  }

  function nextSlide() {
    if (state.index >= graduates.length - 1) {
      goTo(-1);
    } else {
      goTo(state.index + 1);
    }
  }

  function prevSlide() {
    goTo(state.index - 1);
  }

  function toggleBlackout() {
    state.blackout = !state.blackout;
    render(false);
    broadcastState();
  }

  function togglePosterLayout() {
    state.showPoster = !state.showPoster;
    render(false);
    broadcastState();
  }

  // ==========================================
  // OBS STAGE RENDERING (stage.html)
  // ==========================================
  function renderObsStage(animate = false) {
    const standbyView = document.getElementById('standbyView');
    const graduateView = document.getElementById('graduateView');
    const broadcastBug = document.getElementById('broadcastBug');
    const blackoutOverlay = document.getElementById('blackoutOverlay');

    blackoutOverlay.classList.toggle('hidden', !state.blackout);

    if (state.index < 0) {
      standbyView.classList.add('active');
      graduateView.classList.remove('active');
      broadcastBug.classList.remove('visible');
      return;
    }

    const g = graduates[state.index];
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
    setImageWithFallback(
      document.getElementById('gradPhoto'),
      document.getElementById('gradPhotoFallback'),
      g.photoLocal,
      g.photoFallback
    );

    const hasPoster = Boolean(g.posterLocal || g.posterFallback);
    graduateView.classList.toggle('no-poster', !state.showPoster || !hasPoster);
    if (state.showPoster && hasPoster) {
      setImageWithFallback(
        document.getElementById('gradPoster'),
        null,
        g.posterLocal,
        g.posterFallback,
        () => graduateView.classList.add('no-poster')
      );
    }

    graduateView.classList.add('active');
    if (animate) {
      graduateView.classList.remove('animating');
      void graduateView.offsetWidth;
      graduateView.classList.add('animating');
    }

    preloadNeighbors(state.index);
  }

  // ==========================================
  // OPERATOR CONTROL DECK RENDERING (index.html)
  // ==========================================
  function renderPreviewCard(container, idx) {
    if (idx < 0) {
      container.innerHTML = `
        <div class="preview-meta">
          <h2>Layar Standby</h2>
          <p>Logo Universitas AMIKOM Yogyakarta</p>
          <span>Siap menampilkan wisudawan #01</span>
        </div>
      `;
      return;
    }
    if (idx >= graduates.length) {
      container.innerHTML = `
        <div class="preview-meta">
          <h3>Selesai (Kembali ke Standby)</h3>
          <p>Seluruh 42 wisudawan sudah tampil</p>
          <span>Tekan Berikutnya untuk kembali ke Standby</span>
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

  function renderOperatorDeck() {
    const liveBox = document.getElementById('cLiveContent');
    const nextBox = document.getElementById('cNextContent');
    const queueList = document.getElementById('cQueueList');
    const statusEl = document.getElementById('consoleStatus');
    const btnLayout = document.getElementById('cBtnLayout');
    const btnBlackout = document.getElementById('cBtnBlackout');
    const q = (document.getElementById('cSearchInput')?.value || '').trim().toLowerCase();

    renderPreviewCard(liveBox, state.index);
    renderPreviewCard(nextBox, state.index + 1);

    if (statusEl) {
      const liveText = state.blackout
        ? 'Layar gelap'
        : state.index < 0
          ? 'Standby'
          : `Live ${String(state.index + 1).padStart(2, '0')} / ${graduates.length}`;
      const syncTag = sseConnected ? 'Server OBS aktif' : (isHttp ? 'Browser sync' : 'Gunakan START-WISUDA.bat');
      statusEl.textContent = `${liveText}, ${syncTag}`;
    }
    if (btnLayout) btnLayout.textContent = state.showPoster ? 'Poster: aktif' : 'Poster: mati';
    if (btnBlackout) btnBlackout.textContent = state.blackout ? 'Layar gelap: aktif' : 'Layar gelap';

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
          <div class="drawer-item-sub">${escapeHtml(g.namaUsaha)}</div>
        </div>
        <span class="drawer-item-num">${String(idx + 1).padStart(2, '0')}</span>
      `;
      btn.onclick = () => goTo(idx);
      queueList.appendChild(btn);
    });
  }

  function render(animate = false) {
    if (isObsStage) {
      renderObsStage(animate);
    } else {
      renderOperatorDeck();
    }
  }

  function getStageUrl() {
    const base = window.location.href.split('?')[0].split('#')[0];
    if (base.endsWith('/')) return `${base}stage.html`;
    if (base.endsWith('index.html')) return base.replace(/index\.html$/, 'stage.html');
    return `${base.replace(/\/[^/]*$/, '')}/stage.html`;
  }

  function bindEvents() {
    if (!isObsStage) {
      document.getElementById('cBtnStandby').onclick = () => goTo(-1);
      document.getElementById('cBtnPrev').onclick = prevSlide;
      document.getElementById('cBtnNext').onclick = nextSlide;
      document.getElementById('cBtnBlackout').onclick = toggleBlackout;
      document.getElementById('cBtnLayout').onclick = togglePosterLayout;
      document.getElementById('cSearchInput').oninput = renderOperatorDeck;

      document.getElementById('cBtnOpenStage').onclick = () => {
        const url = getStageUrl();
        obsPopup = window.open(url, 'WisudaOBSStage', 'width=1280,height=720,menubar=no,toolbar=no,location=no,status=no');
        setTimeout(broadcastState, 500);
        setTimeout(broadcastState, 1200);
      };

      const copyBtn = document.getElementById('cBtnCopyLink');
      copyBtn.onclick = () => {
        const url = getStageUrl();
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(() => {
            copyBtn.textContent = 'Link tersalin';
            setTimeout(() => { copyBtn.textContent = 'Salin link OBS'; }, 1800);
          }).catch(() => {
            window.prompt('Salin link khusus OBS ini:', url);
          });
        } else {
          window.prompt('Salin link khusus OBS ini:', url);
        }
      };
    } else if (window.opener && !window.opener.closed) {
      try {
        window.opener.postMessage({ type: 'WISUDA_REQUEST_STATE' }, '*');
      } catch (e) {}
    }

    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (isTyping) {
        if (e.key === 'Escape') e.target.blur();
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
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        toggleBlackout();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        togglePosterLayout();
      } else if (!isObsStage && e.key === '/') {
        e.preventDefault();
        document.getElementById('cSearchInput')?.focus();
      }
    });
  }

  if (!isLocalServer) {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && typeof saved.index === 'number') {
        state.index = Math.max(-1, Math.min(graduates.length - 1, saved.index));
        if (typeof saved.showPoster === 'boolean') state.showPoster = saved.showPoster;
        if (typeof saved.blackout === 'boolean') state.blackout = saved.blackout;
      }
    } catch (e) {}
  }

  bindEvents();
  connectSSE();
  render(false);
})();
