// Screens around the game: home, lobby and results.

import qrcode from 'qrcode-generator';
import { MAX_OFFICE } from '../shared/constants.ts';
import type { ClientMessage, LobbyMessage, ResultsMessage, ServerMessage } from '../shared/protocol.ts';
import { unlockAudio } from './audio.ts';
import { Net } from './net.ts';
import { onSnapshot, startRound, stopRound } from './play.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
type Screen = 'home' | 'lobby' | 'game' | 'results';

const route = location.pathname.match(/^\/(join|screen)\/([a-z]{4})/i);
const isBigScreen = route?.[1].toLowerCase() === 'screen';

let screen: Screen = 'home';
let code: string | null = route ? route[2].toUpperCase() : null;
let myId: number | null = null;
let name = localStorage.getItem('honk:name') ?? '';
let lobby: LobbyMessage | null = null;
let results: ResultsMessage | null = null;
let countdown = 0;
let wakeLock: { release(): Promise<void> } | null = null;

// The tab's own token survives a reload; the shared one only rescues a goose that has gone.
function savedToken(): { token?: string; soft?: boolean } {
  const mine = sessionStorage.getItem(`honk:${code}`);
  if (mine) return { token: mine };
  const shared = localStorage.getItem(`honk:${code}`);
  return shared ? { token: shared, soft: true } : {};
}

function hello(): ClientMessage {
  if (!code) return { t: 'create', name };
  if (isBigScreen) return { t: 'watch', code };
  return { t: 'join', code, name, ...savedToken() };
}

const net = new Net(hello, onMessage, (online) => ($('offline').hidden = online));

function show(next: Screen): void {
  if (next !== 'game' && screen === 'game') {
    stopRound();
    void wakeLock?.release().catch(() => {});
    wakeLock = null;
  }
  screen = next;
  for (const id of ['home', 'lobby', 'game', 'results']) $(id).hidden = id !== next;
}

function goHome(error: string): void {
  net.stop();
  code = null;
  myId = null;
  lobby = null;
  history.replaceState(null, '', '/');
  $('invite').hidden = true;
  $('primary').textContent = 'Create a lobby';
  $('codeForm').hidden = false;
  $('error').textContent = error;
  clearInterval(countdown);
  show('home');
}

function onMessage(msg: ServerMessage): void {
  switch (msg.t) {
    case 'joined':
      code = msg.code;
      myId = msg.you;
      sessionStorage.setItem(`honk:${code}`, msg.token);
      localStorage.setItem(`honk:${code}`, msg.token);
      history.replaceState(null, '', `/join/${code}`);
      break;
    case 'lobby':
      lobby = msg;
      paintLobby();
      if (msg.phase === 'lobby' || screen === 'home') show('lobby');
      else if (screen === 'results') paintResultsButton();
      break;
    case 'round':
      clearInterval(countdown);
      show('game');
      startRound(net, msg);
      void (navigator as { wakeLock?: { request(type: 'screen'): Promise<typeof wakeLock> } }).wakeLock
        ?.request('screen')
        .then((lock) => (wakeLock = lock))
        .catch(() => {});
      break;
    case 's':
      onSnapshot(msg);
      break;
    case 'results':
      results = msg;
      paintResults(msg);
      show('results');
      break;
    case 'kicked':
      goHome('The host removed you from the lobby.');
      break;
    case 'replaced':
      goHome('You joined from another tab.');
      break;
    case 'error':
      if (msg.fatal) goHome(msg.msg);
      break;
  }
}

// ---------- home ----------

const nameInput = $<HTMLInputElement>('name');
nameInput.value = name;

function enter(): void {
  name = nameInput.value.trim() || 'Goose';
  localStorage.setItem('honk:name', name);
  $('error').textContent = '';
  unlockAudio();
  net.start();
}

$('nameForm').addEventListener('submit', (e) => {
  e.preventDefault();
  enter();
});
$('codeForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const typed = $<HTMLInputElement>('code').value.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(typed)) {
    $('error').textContent = 'A code is 4 letters.';
    return;
  }
  code = typed;
  enter();
});

// ---------- lobby ----------

const link = () => `${location.origin}/join/${code}`;

function drawQr(): void {
  const qr = qrcode(0, 'M');
  qr.addData(link());
  qr.make();
  const count = qr.getModuleCount();
  const size = Math.floor((isBigScreen ? 360 : 232) / (count + 4));
  const canvas = $<HTMLCanvasElement>('qr');
  canvas.width = canvas.height = size * (count + 4);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) if (qr.isDark(r, c)) ctx.fillRect((c + 2) * size, (r + 2) * size, size, size);
  }
}

function paintLobby(): void {
  if (!lobby) return;
  const host = myId !== null && lobby.hostId === myId;
  const here = lobby.players.filter((p) => p.connected).length;
  $('lobbyCode').textContent = lobby.code;
  $('linkText').textContent = link();
  $<HTMLAnchorElement>('screenLink').href = `/screen/${lobby.code}`;
  $('screenLink').parentElement!.hidden = isBigScreen;
  $('format').textContent =
    here > MAX_OFFICE
      ? `${here} geese · Tournament: ${Math.ceil(here / MAX_OFFICE)} offices, 3 rounds`
      : `${here} ${here === 1 ? 'goose' : 'geese'} · One office${here === MAX_OFFICE ? ' (one more makes it a tournament)' : ''}`;

  const list = $('players');
  list.textContent = '';
  for (const player of lobby.players) {
    const item = document.createElement('li');
    if (!player.connected) item.className = 'away';
    const label = document.createElement('span');
    const tags = [player.id === myId ? 'you' : '', player.id === lobby.hostId ? 'host' : ''].filter(Boolean);
    label.textContent = tags.length ? `${player.name} (${tags.join(', ')})` : player.name;
    item.append(label);
    if (host && player.id !== myId) {
      const kick = document.createElement('button');
      kick.textContent = 'Remove';
      kick.addEventListener('click', () => net.send({ t: 'kick', id: player.id }));
      item.append(kick);
    }
    list.append(item);
  }

  $('lockRow').hidden = !host;
  $<HTMLInputElement>('lock').checked = lobby.locked;
  $('start').hidden = !host;
  $('start').textContent = lobby.phase === 'done' ? 'Play again' : 'Start the day';
  $('waiting').hidden = host;
  if (isBigScreen) {
    $('qr').hidden = false;
    $('waiting').textContent = 'Scan to join. The host starts the game from their phone.';
  }
  if (!$('qr').hidden) drawQr();
}

async function copyLink(button: HTMLElement): Promise<void> {
  try {
    await navigator.clipboard.writeText(link());
  } catch {
    // Older browsers, and pages served without https.
    const field = document.createElement('textarea');
    field.value = link();
    document.body.append(field);
    field.select();
    document.execCommand('copy');
    field.remove();
  }
  const before = button.textContent;
  button.textContent = 'Copied!';
  setTimeout(() => (button.textContent = before), 1500);
}

$('share').addEventListener('click', () => {
  if (!navigator.share) return void copyLink($('share'));
  navigator.share({ title: 'HONK, Inc.', text: 'Come be a goose in the office with us', url: link() }).catch(() => {});
});
$('copy').addEventListener('click', () => void copyLink($('copy')));
$('qrToggle').addEventListener('click', () => {
  $('qr').hidden = !$('qr').hidden;
  if (!$('qr').hidden) drawQr();
});
$<HTMLInputElement>('lock').addEventListener('change', (e) => {
  net.send({ t: 'lock', locked: (e.target as HTMLInputElement).checked });
});
$('start').addEventListener('click', () => {
  unlockAudio();
  net.send({ t: 'start' });
});

// ---------- results ----------

function paintResultsButton(): void {
  const finished = results?.nextIn === null;
  const host = myId !== null && lobby?.hostId === myId;
  $('again').hidden = !(finished && host);
  if (finished) $('next').textContent = host ? '' : 'The host can start another day.';
}

function paintResults(msg: ResultsMessage): void {
  const tournament = msg.rounds > 1;
  $('resultsTitle').textContent = !tournament
    ? "That's 5 PM!"
    : msg.nextIn === null
      ? 'Tournament over'
      : `Round ${msg.round} of ${msg.rounds} done`;
  $('champion').hidden = !msg.champion;
  $('champion').textContent = msg.champion ? `🏆 ${msg.champion} is the champion` : '';

  const entry = (label: string, value: string, mine: boolean) => {
    const item = document.createElement('li');
    if (mine) item.className = 'mine';
    const right = document.createElement('span');
    right.textContent = value;
    item.append(label, right);
    return item;
  };
  const rows = $('rows');
  rows.textContent = '';
  for (const row of msg.rows) {
    const item = entry(row.name, String(row.score), row.id === myId);
    item.value = row.place;
    rows.append(item);
  }
  const awards = $('awards');
  awards.textContent = '';
  for (const award of msg.awards) {
    const item = document.createElement('li');
    const who = msg.rows.find((r) => r.id === award.id)?.name ?? 'A goose';
    item.textContent = `${award.title}: ${who}`;
    awards.append(item);
  }

  $('standingsBox').hidden = !msg.standings;
  $('standingsTitle').textContent = msg.champion ? 'Final standings (the Board Meeting decides the top places)' : 'Tournament standings';
  const standings = $('standings');
  standings.textContent = '';
  msg.standings?.forEach((s, i) => {
    if (i >= 10 && s.id !== myId) return;
    const item = entry(s.name, `${s.points} pts · ${s.score}`, s.id === myId);
    item.value = i + 1;
    standings.append(item);
  });

  clearInterval(countdown);
  let left = msg.nextIn;
  if (left !== null) {
    const tick = () => {
      $('next').textContent = `Next round in ${Math.max(0, left!)}…`;
      left!--;
    };
    tick();
    countdown = window.setInterval(tick, 1000);
  }
  paintResultsButton();
}

$('again').addEventListener('click', () => net.send({ t: 'start' }));

// ---------- start-up ----------

// Any tap unlocks sound, which the big screen would otherwise never get.
document.addEventListener('pointerdown', unlockAudio, { once: true });

if (isBigScreen) {
  document.body.classList.add('screen');
  show('home');
  $('nameForm').hidden = true;
  $('codeForm').hidden = true;
  $('invite').hidden = false;
  $('invite').textContent = `Connecting to lobby ${code}…`;
  net.start();
} else if (code) {
  $('invite').hidden = false;
  $('invite').textContent = `You're invited to lobby ${code}`;
  $('primary').textContent = 'Join the lobby';
  $('codeForm').hidden = true;
  // A reload in the middle of a game goes straight back in.
  if (sessionStorage.getItem(`honk:${code}`)) net.start();
}
