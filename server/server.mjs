// TURBO APEX '98 online server.
// Serves the built game from dist/ and relays messages between the two players of a room.
//   npm run build && npm start        (PORT env var, default 8080)
// Protocol (JSON text frames on /ws):
//   client -> server  {t:'create'} | {t:'join', code} | {t:'leave'} | {t:'relay', d}
//   server -> client  {t:'created', code} | {t:'joined', code} | {t:'peer-joined'} | {t:'peer-left'}
//                     | {t:'error', msg} | {t:'relay', d}
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT) || 8080;
// testing aid: simulate internet delay on relayed game messages (one way, in ms), order kept
const LAG_MS = Number(process.env.LAG_MS) || 0;
const JITTER_MS = Number(process.env.JITTER_MS) || 0;
const ROOT = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(`ok ${rooms.size} rooms\n`);
    return;
  }
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  if (path === '' || path.endsWith('/')) path += 'index.html';
  const file = join(ROOT, path);
  if (!file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(existsSync(join(ROOT, 'index.html')) ? 404 : 503, { 'content-type': 'text/plain' });
    res.end(existsSync(join(ROOT, 'index.html')) ? 'not found\n' : 'game not built: run npm run build\n');
    return;
  }
  const hashed = path.startsWith('assets/');
  res.writeHead(200, {
    'content-type': MIME[extname(file)] ?? 'application/octet-stream',
    'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  createReadStream(file).pipe(res);
});

/** code -> { host: ws, guest: ws | null } */
const rooms = new Map();
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I / O: easy to read out loud

function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += ALPHA[(Math.random() * ALPHA.length) | 0];
    if (!rooms.has(c)) return c;
  }
}

const send = (ws, msg) => {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
};

function leave(ws) {
  const code = ws.room;
  if (!code) return;
  ws.room = null;
  const room = rooms.get(code);
  if (!room) return;
  if (room.host === ws) {
    // the host owns the room: close it, the guest goes back to the lobby
    rooms.delete(code);
    if (room.guest) {
      room.guest.room = null;
      send(room.guest, { t: 'peer-left' });
    }
  } else if (room.guest === ws) {
    room.guest = null;
    send(room.host, { t: 'peer-left' });
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
wss.on('connection', (ws) => {
  ws.room = null;
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (m.t === 'relay') {
      const room = rooms.get(ws.room);
      if (!room) return;
      const to = room.host === ws ? room.guest : room.host;
      if (!LAG_MS && !JITTER_MS) send(to, { t: 'relay', d: m.d });
      else if (to) {
        const at = Math.max(Date.now() + LAG_MS + Math.random() * JITTER_MS, (to.lastAt ?? 0) + 1);
        to.lastAt = at;
        setTimeout(() => send(to, { t: 'relay', d: m.d }), at - Date.now());
      }
    } else if (m.t === 'create') {
      leave(ws);
      const code = newCode();
      rooms.set(code, { host: ws, guest: null });
      ws.room = code;
      send(ws, { t: 'created', code });
    } else if (m.t === 'join') {
      leave(ws);
      const code = String(m.code ?? '').toUpperCase().slice(0, 4);
      const room = rooms.get(code);
      if (!room) send(ws, { t: 'error', msg: 'ROOM NOT FOUND' });
      else if (room.guest) send(ws, { t: 'error', msg: 'ROOM IS FULL' });
      else {
        room.guest = ws;
        ws.room = code;
        send(ws, { t: 'joined', code });
        send(room.host, { t: 'peer-joined' });
      }
    } else if (m.t === 'leave') leave(ws);
  });
  ws.on('close', () => leave(ws));
});

// drop connections that stopped answering (closed laptops, lost Wi-Fi)
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 10000).unref();

server.listen(PORT, () => {
  console.log(`TURBO APEX '98 server on http://localhost:${PORT}  (relay at /ws)`);
  if (!existsSync(join(ROOT, 'index.html'))) console.log('note: dist/ is missing, run `npm run build` to serve the game');
});
