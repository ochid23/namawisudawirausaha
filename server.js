const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// Independent states for Wisudawan OBS & Pemaparan OBS
const channels = {
  wisuda: {
    state: { index: -1, showPoster: true, blackout: false, ts: Date.now() },
    clients: new Set(),
  },
  pemaparan: {
    state: { index: 0, blackout: false, ts: Date.now() },
    clients: new Set(),
  },
};

function broadcastSSE(chKey) {
  const ch = channels[chKey];
  const data = `data: ${JSON.stringify(ch.state)}\n\n`;
  for (const res of ch.clients) {
    try {
      res.write(data);
    } catch (e) {
      ch.clients.delete(res);
    }
  }
}

function handleSSE(chKey, req, res) {
  const ch = channels[chKey];
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  res.write(`data: ${JSON.stringify(ch.state)}\n\n`);
  ch.clients.add(res);
  req.on('close', () => {
    ch.clients.delete(res);
  });
}

function handleGetState(chKey, res) {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(channels[chKey].state));
}

function handlePostState(chKey, req, res) {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 16384) req.destroy();
  });
  req.on('end', () => {
    try {
      const parsed = JSON.parse(body || '{}');
      const st = channels[chKey].state;
      if (typeof parsed.index === 'number') st.index = parsed.index;
      if (typeof parsed.showPoster === 'boolean') st.showPoster = parsed.showPoster;
      if (typeof parsed.blackout === 'boolean') st.blackout = parsed.blackout;
      st.ts = Date.now();
      broadcastSSE(chKey);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(st));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Invalid JSON' }));
    }
  });
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Channel 1: Wisudawan OBS
  if (pathname === '/api/events' && req.method === 'GET') return handleSSE('wisuda', req, res);
  if (pathname === '/api/state' && req.method === 'GET') return handleGetState('wisuda', res);
  if (pathname === '/api/state' && req.method === 'POST') return handlePostState('wisuda', req, res);

  // Channel 2: Pemaparan (PPT) OBS
  if (pathname === '/api/pemaparan/events' && req.method === 'GET') return handleSSE('pemaparan', req, res);
  if (pathname === '/api/pemaparan/state' && req.method === 'GET') return handleGetState('pemaparan', res);
  if (pathname === '/api/pemaparan/state' && req.method === 'POST') return handlePostState('pemaparan', req, res);

  // Static files
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const fullPath = path.normalize(path.join(ROOT, safePath));
  if (!fullPath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=86400',
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

// Keep SSE connections alive
setInterval(() => {
  for (const ch of Object.values(channels)) {
    for (const res of ch.clients) {
      try {
        res.write(': ping\n\n');
      } catch (e) {
        ch.clients.delete(res);
      }
    }
  }
}, 20000);

server.listen(PORT, '127.0.0.1', () => {
  console.log('');
  console.log('===========================================================');
  console.log('  WISUDA WIRAUSAHA AMIKOM - SERVER OBS AKTIF (OFFLINE)');
  console.log('===========================================================');
  console.log(`  Panel Operator      : http://localhost:${PORT}/`);
  console.log(`  OBS Wisudawan       : http://localhost:${PORT}/stage.html`);
  console.log(`  OBS Pemaparan (PPT) : http://localhost:${PORT}/pemaparan.html`);
  console.log('===========================================================');
  console.log('  Jangan tutup jendela ini selama acara berlangsung.');
  console.log('');
});
