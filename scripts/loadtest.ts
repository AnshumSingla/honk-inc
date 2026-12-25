// Fills a lobby with pretend geese that wander, grab and honk, then reports
// what each phone would have downloaded.
//
//   npm run loadtest                       64 bots against http://localhost:3000
//   BOTS=7 CODE=ABCD npm run loadtest      join your own lobby and keep you company

const BOTS = Number(process.env.BOTS) || 64;
const URL_BASE = (process.env.URL ?? 'http://localhost:3000').replace(/^http/, 'ws') + '/ws';
const CODE = process.env.CODE?.toUpperCase();

interface Bot {
  socket: WebSocket;
  bytes: number;
  snapshots: number;
  playing: boolean;
  playSeconds: number;
  since: number;
}

let code = CODE ?? '';
const bots: Bot[] = [];

function join(index: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(URL_BASE);
    const bot: Bot = { socket, bytes: 0, snapshots: 0, playing: false, playSeconds: 0, since: 0 };
    bots.push(bot);
    socket.onerror = () => reject(new Error(`Could not connect to ${URL_BASE}. Is the server running?`));
    socket.onopen = () => {
      socket.send(JSON.stringify(code ? { t: 'join', code, name: `Bot ${index}` } : { t: 'create', name: `Bot ${index}` }));
    };
    socket.onmessage = (event) => {
      const text = String(event.data);
      const msg = JSON.parse(text);
      if (bot.playing) bot.bytes += Buffer.byteLength(text);
      if (msg.t === 'joined') {
        code = msg.code;
        resolve();
      } else if (msg.t === 'error') reject(new Error(msg.msg));
      else if (msg.t === 'round') {
        bot.playing = true;
        bot.since = performance.now();
        if (index === 0) console.log(`Round ${msg.round} of ${msg.rounds}: ${msg.offices} office(s)`);
      } else if (msg.t === 's') bot.snapshots++;
      else if (msg.t === 'results') {
        if (bot.playing) bot.playSeconds += (performance.now() - bot.since) / 1000;
        bot.playing = false;
        if (index === 0 && msg.nextIn === null) {
          if (msg.champion) console.log(`Champion: ${msg.champion}`);
          // Let every other bot receive its results first, or the rates come out too high.
          if (!CODE) setTimeout(report, 1000);
        }
      }
    };
  });
}

function report(): void {
  const rates = bots.filter((b) => b.playSeconds).map((b) => b.bytes / 1024 / b.playSeconds);
  const hertz = bots.filter((b) => b.playSeconds).map((b) => b.snapshots / b.playSeconds);
  const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
  console.log(`${bots.length} bots`);
  console.log(`download per phone: average ${average(rates).toFixed(1)} KB/s, worst ${Math.max(...rates).toFixed(1)} KB/s (limit 20)`);
  console.log(`snapshots per second: average ${average(hertz).toFixed(1)}, lowest ${Math.min(...hertz).toFixed(1)} (target 20)`);
  process.exit(0);
}

for (let i = 0; i < BOTS; i++) await join(i);
console.log(`${BOTS} bots joined lobby ${code}`);
if (!CODE) bots[0].socket.send(JSON.stringify({ t: 'start' }));

setInterval(() => {
  for (const bot of bots) {
    if (!bot.playing) continue;
    const angle = Math.random() * Math.PI * 2;
    bot.socket.send(JSON.stringify({ t: 'input', x: Math.cos(angle), y: Math.sin(angle) }));
    if (Math.random() < 0.5) bot.socket.send(JSON.stringify({ t: 'act', a: Math.random() < 0.7 ? 'grab' : 'honk' }));
  }
}, 700);
