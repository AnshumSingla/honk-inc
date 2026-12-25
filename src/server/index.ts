// One service: serves the page, and runs the games over a WebSocket.

import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { TICK, TICK_RATE } from '../shared/constants.ts';
import type { ClientMessage, ServerMessage } from '../shared/protocol.ts';
import { Room } from './lobby.ts';
import type { Conn, Player, RoomOptions } from './lobby.ts';

const PORT = Number(process.env.PORT) || 3000;
const MAX_ROOMS = 300;
const EMPTY_ROOM_SECONDS = 600;
const MAX_MESSAGES_PER_SECOND = 90;

// Shorter rounds are handy when testing.
const options: RoomOptions = {
  roundSeconds: Number(process.env.ROUND_SECONDS) || undefined,
  breakSeconds: Number(process.env.BREAK_SECONDS) || undefined,
};

// ---------- the page ----------

const root = fileURLToPath(new URL('../../dist/client', import.meta.url));
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

interface Asset {
  type: string;
  raw: Buffer;
  br: Buffer;
  gz: Buffer;
}
const assets = new Map<string, Asset>();

// Read and compress once at start-up; the whole site is only a few small files.
function loadAssets(dir: string): void {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      loadAssets(path);
      continue;
    }
    const raw = readFileSync(path);
    assets.set('/' + relative(root, path).replaceAll('\\', '/'), {
      type: TYPES[extname(name)] ?? 'application/octet-stream',
      raw,
      br: brotliCompressSync(raw),
      gz: gzipSync(raw),
    });
  }
}
if (existsSync(root)) loadAssets(root);
else console.warn('No built page found. Run "npm run build" first.');

function serve(req: IncomingMessage, res: ServerResponse): void {
  const path = (req.url ?? '/').split('?')[0];
  if (path === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, lobbies: rooms.size }));
    return;
  }
  const isPage = path === '/' || /^\/(join|screen)\/[A-Za-z]{4}\/?$/.test(path);
  const asset = assets.get(isPage ? '/index.html' : path);
  if (!asset || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
    return;
  }
  const accepts = String(req.headers['accept-encoding'] ?? '');
  const encoding = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
  const body = encoding === 'br' ? asset.br : encoding === 'gzip' ? asset.gz : asset.raw;
  res.writeHead(200, {
    'content-type': asset.type,
    'content-length': body.length,
    ...(encoding ? { 'content-encoding': encoding } : {}),
    vary: 'accept-encoding',
    // Built files have a hash in their name, so they can be kept forever.
    'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

// ---------- the games ----------

const rooms = new Map<string, Room>();
// No vowels, so a random code can't spell anything awkward.
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';

function newCode(): string {
  let code: string;
  do {
    code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

const server = createServer(serve);
const sockets = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });
const alive = new WeakSet<WebSocket>();

sockets.on('connection', (socket) => {
  let room: Room | null = null;
  let player: Player | null = null;
  let windowStart = Date.now();
  let count = 0;
  alive.add(socket);

  const conn: Conn = {
    send(msg: ServerMessage) {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    },
    buffered: () => socket.bufferedAmount,
    close: () => socket.close(),
  };

  socket.on('pong', () => alive.add(socket));
  socket.on('error', () => socket.terminate());
  socket.on('close', () => room?.disconnect(conn));

  socket.on('message', (data) => {
    const now = Date.now();
    if (now - windowStart > 1000) {
      windowStart = now;
      count = 0;
    }
    if (++count > MAX_MESSAGES_PER_SECOND) return socket.close();

    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (room && player && player.conn === conn) room.heard(player);

    if (msg.t === 'ping') return conn.send({ t: 'pong', n: Number(msg.n) });

    if (!room) {
      if (msg.t === 'create') {
        if (rooms.size >= MAX_ROOMS) {
          return conn.send({ t: 'error', msg: 'The server is full. Try again in a few minutes.', fatal: true });
        }
        room = new Room(newCode(), options);
        rooms.set(room.code, room);
        player = room.join(conn, msg.name);
      } else if (msg.t === 'join' || msg.t === 'watch') {
        const found = rooms.get(String(msg.code).toUpperCase());
        if (!found) return conn.send({ t: 'error', msg: 'That lobby does not exist any more.', fatal: true });
        if (msg.t === 'watch') {
          room = found;
          found.watch(conn);
        } else {
          const token = typeof msg.token === 'string' ? msg.token : undefined;
          player = found.join(conn, msg.name, token, msg.soft === true);
          if (player) room = found;
        }
      }
      return;
    }

    if (msg.t === 'view') room.view(conn, Number(msg.office));
    else if (player && player.conn === conn) room.handle(player, msg);
  });
});

// Phones that vanish without saying goodbye are noticed here.
setInterval(() => {
  for (const socket of sockets.clients) {
    if (!alive.has(socket)) {
      socket.terminate();
      continue;
    }
    alive.delete(socket);
    socket.ping();
  }
}, 10_000);

let last = performance.now();
let owed = 0;
let worstTickMs = 0;
setInterval(() => {
  const now = performance.now();
  // If the process stalls, drop time rather than racing to catch up.
  owed = Math.min(owed + (now - last) / 1000, 0.25);
  last = now;
  while (owed >= TICK) {
    owed -= TICK;
    const started = performance.now();
    for (const [code, room] of rooms) {
      try {
        room.tick(TICK);
      } catch (error) {
        // A fault in one lobby must not take everyone else's game down.
        console.error(`lobby ${code} failed`, error);
        rooms.delete(code);
        continue;
      }
      if (room.emptyFor > EMPTY_ROOM_SECONDS) rooms.delete(code);
    }
    worstTickMs = Math.max(worstTickMs, performance.now() - started);
  }
}, 1000 / TICK_RATE / 2);

if (process.env.TICK_STATS) {
  setInterval(() => {
    console.log(`slowest tick in the last 5 s: ${worstTickMs.toFixed(1)} ms (budget ${1000 * TICK} ms)`);
    worstTickMs = 0;
  }, 5000);
}

server.listen(PORT, () => console.log(`HONK, Inc. is on http://localhost:${PORT}`));
