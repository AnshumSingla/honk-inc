// What happens while a round is on screen: smoothing, prediction, HUD and input.

import {
  CALENDAR,
  CARRY_SPEED,
  GOOSE_COLORS,
  GOOSE_RADIUS,
  GOOSE_SPEED,
  ITEM_KINDS,
  POINTS,
  ROUND_SECONDS,
  TASK_KINDS,
  TETHERED_SPEED,
} from '../shared/constants.ts';
import type { CalendarKey } from '../shared/constants.ts';
import { distToRect, HIDE_REACH, HIDE_SPOTS, ITEM_HOMES, MEETING_ROOM, NESTS } from '../shared/map.ts';
import type { Point } from '../shared/map.ts';
import { findPath } from '../shared/nav.ts';
import { moveCircle } from '../shared/physics.ts';
import {
  GOOSE_AWAY,
  GOOSE_EATING,
  GOOSE_HONKING,
  GOOSE_IMMUNE,
  GOOSE_MOVING,
  GOOSE_STUNNED,
} from '../shared/protocol.ts';
import type { GameEvent, ItemWire, MeWire, RoundMessage, ServerMessage, Snapshot } from '../shared/protocol.ts';
import { caughtSound, eventSound, honkSound, muted, scoreSound, setMuted, unlockAudio } from './audio.ts';
import { createControls } from './input.ts';
import type { Net } from './net.ts';
import { Renderer } from './render.ts';
import type { Popup, Route, Scene, SceneGoose, SceneHuman } from './render.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const TASK_NAMES = ['Steal a lunch', 'Drag off a keyboard', 'Hide documents', 'Steal the laptop', 'Honk in a meeting'];
const BANNERS: Record<CalendarKey, string> = {
  standup: 'Stand-up! Honk in the meeting room',
  lunch: 'Lunch rush! Lunches score double',
  coffee: 'Coffee break. The laptop is unguarded',
  review: 'Quarterly review! Honks in there score double',
  crunch: 'Crunch time! Everything scores double',
};
/** Snapshots are shown this far in the past so there is always a next one to glide to. */
const DELAY = 0.1;

const section = $('game');
const renderer = new Renderer($<HTMLCanvasElement>('world'));
const grabButton = $<HTMLButtonElement>('grab');
const honkButton = $<HTMLButtonElement>('honk');

let net: Net | null = null;
let round: RoundMessage | null = null;
let snapshots: Snapshot[] = [];
let items: ItemWire[] = [];
let me: MeWire | null = null;
let clockOffset: number | null = null;
let predicted: Point | null = null;
let facing = -90;
let popups: Popup[] = [];
let bannerUntil = 0;
let route: Route | null = null;
let routeAt = 0;
let frame = 0;
let lastFrame = 0;
let lastSent = 0;
let sentX = 0;
let sentY = 0;
let lite = localStorage.getItem('honk:lite') === '1';
let slowSince = 0;
let fps = 60;
let drewLast = false;
const shown = new Map<string, string>();

/** Touch the page only when something actually changed. */
function setText(id: string, value: string): void {
  if (shown.get(id) === value) return;
  shown.set(id, value);
  $(id).textContent = value;
}

const own = (snapshot: Snapshot | undefined) =>
  round?.you == null ? undefined : snapshot?.g.find((g) => g[0] === round!.you);

const controls = createControls(
  section,
  $('stick'),
  () => {
    unlockAudio();
    // Say what was meant, so a late press can never do the opposite.
    const goose = own(snapshots[snapshots.length - 1]);
    if (goose) net?.send({ t: 'act', a: goose[5] >= 0 ? 'drop' : 'grab' });
  },
  () => {
    unlockAudio();
    if (round?.you != null) net?.send({ t: 'act', a: 'honk' });
  },
  grabButton,
  honkButton,
);

// A locked or backgrounded phone stops drawing, so stop the goose before it does.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden || !round) return;
  controls.reset();
  sentX = sentY = 0;
  net?.send({ t: 'input', x: 0, y: 0 });
});

function paintTools(): void {
  $('mute').textContent = muted ? 'Sound off' : 'Sound on';
  $('lite').textContent = lite ? 'Lite on' : 'Lite off';
}
$('mute').addEventListener('click', () => {
  setMuted(!muted);
  unlockAudio();
  paintTools();
});
$('lite').addEventListener('click', () => {
  lite = !lite;
  localStorage.setItem('honk:lite', lite ? '1' : '0');
  paintTools();
});

export function startRound(connection: Net, message: RoundMessage): void {
  net = connection;
  round = message;
  snapshots = [];
  items = [];
  me = null;
  clockOffset = null;
  predicted = null;
  popups = [];
  bannerUntil = 0;
  route = null;
  sentX = sentY = 0;
  shown.clear();
  controls.reset();
  paintTools();

  const watching = message.you === null;
  $('pad').hidden = watching;
  $('note').hidden = watching;
  $('board').hidden = !watching;
  $('hint').textContent = '';
  $('tasks').textContent = '';
  $('banner').textContent = '';
  paintWatchBar(message);
  if (!frame) {
    lastFrame = performance.now();
    frame = requestAnimationFrame(loop);
  }
}

export function stopRound(): void {
  cancelAnimationFrame(frame);
  frame = 0;
  round = null;
  controls.reset();
}

function paintWatchBar(message: RoundMessage): void {
  const bar = $('watchBar');
  bar.textContent = '';
  bar.hidden = message.you !== null;
  if (message.you !== null) return;
  const name = (office: number) => (message.round === message.rounds && message.rounds > 1 && office === 0 ? 'Board Meeting' : `Office ${office + 1}`);
  const label = document.createElement('span');
  const code = location.pathname.split('/').pop();
  const bigScreen = document.body.classList.contains('screen');
  const watching = message.offices > 1 ? `Watching ${name(message.office)}` : 'Watching';
  label.textContent = bigScreen ? `${watching} · Join with code ${code}` : "You're in! You play from the next round";
  bar.append(label);
  if (bigScreen && message.offices > 1) {
    const button = document.createElement('button');
    button.textContent = 'Next office';
    button.addEventListener('click', () => net?.send({ t: 'view', office: (message.office + 1) % message.offices }));
    bar.append(button);
  }
}

export function onSnapshot(msg: ServerMessage & { t: 's' }): void {
  if (!round) return;
  if (msg.i) items = msg.i;
  if (msg.me) me = msg.me;
  const offset = performance.now() / 1000 - msg.tm;
  // Follow the quickest packet closely and drift only slowly towards late ones.
  clockOffset = clockOffset === null || offset < clockOffset ? offset : clockOffset + (offset - clockOffset) * 0.02;
  snapshots.push(msg);
  if (snapshots.length > 30) snapshots.shift();
  for (const event of msg.e ?? []) onEvent(event, msg);
}

function volumeAt(snapshot: Snapshot, id: number): number {
  const from = snapshot.g.find((g) => g[0] === id);
  const to = own(snapshot);
  if (!from || !to) return 0.7;
  return Math.max(0, 1 - Math.hypot(from[1] - to[1], from[2] - to[2]) / 800);
}

function onEvent(event: GameEvent, snapshot: Snapshot): void {
  const you = round?.you;
  if (event[0] === 'honk') honkSound(event[1] === you ? 1 : volumeAt(snapshot, event[1]), event[1]);
  else if (event[0] === 'score') {
    const goose = snapshot.g.find((g) => g[0] === event[1]);
    const colour = round?.roster.find((r) => r.id === event[1])?.color ?? 0;
    if (goose) popups.push({ x: goose[1], y: goose[2], text: `+${event[2]}`, age: 0, color: GOOSE_COLORS[colour] });
    if (event[1] === you) {
      scoreSound();
      banner(event[4] ? `+${event[2]}  ${TASK_NAMES[event[3]]}` : `+${event[2]}  off your list`, 1.6);
    }
  } else if (event[0] === 'caught' && event[1] === you) {
    caughtSound();
    navigator.vibrate?.(200);
    banner('Caught! Out you go', 2);
  } else if (event[0] === 'startle' && event[1] === you) {
    navigator.vibrate?.(80);
    banner('You got honked!', 1);
  } else if (event[0] === 'cal') {
    eventSound();
    banner(BANNERS[event[1]], 3);
  }
}

function banner(text: string, seconds: number): void {
  setText('banner', text);
  bannerUntil = performance.now() + seconds * 1000;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The world as it was a moment ago, blended between the two snapshots around that moment. */
function interpolate(at: number): { a: Snapshot; b: Snapshot; t: number } | null {
  if (!snapshots.length) return null;
  let i = snapshots.length - 1;
  while (i > 0 && snapshots[i].tm > at) i--;
  const a = snapshots[i];
  const b = snapshots[i + 1] ?? a;
  const t = b.tm > a.tm ? Math.max(0, Math.min(1, (at - a.tm) / (b.tm - a.tm))) : 0;
  return { a, b, t };
}

function predict(latest: Snapshot, input: Point, dt: number): void {
  const goose = own(latest);
  if (!goose) {
    predicted = null;
    return;
  }
  const [, x, y, dir, flags, held] = goose;
  if (!predicted || Math.hypot(predicted.x - x, predicted.y - y) > 130) predicted = { x, y };
  const free = !(flags & GOOSE_STUNNED) && latest.tm >= 0;
  let speed = GOOSE_SPEED;
  if (held >= 0) {
    const tethered = items.some((i) => i[4] === round!.you && i[7]);
    speed *= tethered ? TETHERED_SPEED : CARRY_SPEED[ITEM_KINDS[held]];
  }
  const vx = free ? input.x * speed : 0;
  const vy = free ? input.y * speed : 0;
  moveCircle(predicted, vx * dt, vy * dt, GOOSE_RADIUS);
  // Ease towards where the server will have us by the time our input reaches it.
  const lead = Math.min(0.25, net!.rtt / 2 + 0.03);
  const k = 1 - Math.exp(-dt * (vx || vy ? 4 : 10));
  predicted.x += (x + vx * lead - predicted.x) * k;
  predicted.y += (y + vy * lead - predicted.y) * k;
  facing = vx || vy ? (Math.atan2(vy, vx) * 180) / Math.PI : dir;
}

function sendInput(input: Point, now: number): void {
  const x = Math.round(input.x * 100) / 100;
  const y = Math.round(input.y * 100) / 100;
  if (x === sentX && y === sentY) return;
  const stopping = !x && !y;
  if (!stopping && now - lastSent < 60) return;
  sentX = x;
  sentY = y;
  lastSent = now;
  net?.send({ t: 'input', x, y });
}

/** Where on the map each of your tasks currently points. */
function goals(position: Point, held: number, tm: number): Scene['goals'] {
  if (!me) return [];
  const nearest = (points: Point[]) =>
    points.reduce((best, p) => (Math.hypot(p.x - position.x, p.y - position.y) < Math.hypot(best.x - position.x, best.y - position.y) ? p : best));
  // With something in your beak, the dotted trail takes over.
  if (held >= 0) return [];
  const result: Scene['goals'] = [];
  for (const task of me.tasks) {
    if (task === 4) {
      if (meeting(tm) && distToRect(position, MEETING_ROOM) > 0) {
        result.push({ x: MEETING_ROOM.w / 2, y: MEETING_ROOM.h / 2, icon: 4 });
      }
      continue;
    }
    const free = items.filter((i) => i[1] === task && i[4] < 0);
    if (free.length) result.push({ ...nearest(free.map((i) => ({ x: i[2], y: i[3] }))), icon: task });
    else if (task === 3) {
      const home = ITEM_HOMES.find((h) => h.kind === 'laptop')!;
      result.push({ x: home.x, y: home.y, icon: task });
    }
  }
  return result;
}

const length = (from: Point, path: Point[]) =>
  path.reduce((sum, p, i) => sum + Math.hypot(p.x - (i ? path[i - 1] : from).x, p.y - (i ? path[i - 1] : from).y), 0);

/** The walk to where the thing you hold can be banked. */
function wayTo(position: Point, held: number, tethered: boolean): Route | null {
  if (held < 1) return null;
  const places =
    held === 2
      ? HIDE_SPOTS.map((s) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2, radius: Math.max(s.w, s.h) / 2 + HIDE_REACH, label: s.kind.toUpperCase(), there: distToRect(position, s) <= HIDE_REACH }))
      : NESTS.map((n) => ({ x: n.x, y: n.y, radius: n.r, label: 'NEST', there: !tethered && Math.hypot(position.x - n.x, position.y - n.y) <= n.r }));
  const straight = (p: Point) => Math.hypot(p.x - position.x, p.y - position.y);
  const options = places
    .sort((a, b) => straight(a) - straight(b))
    .slice(0, 3)
    .map((place) => {
      const points = findPath(position, place);
      // Stick with the current target unless another is clearly shorter, so the trail doesn't flicker.
      const same = route && route.end.x === place.x && route.end.y === place.y;
      return { place, points, cost: length(position, points) * (same ? 0.85 : 1) };
    });
  const best = options.reduce((a, b) => (b.cost < a.cost ? b : a));
  const { x, y, radius, label, there } = best.place;
  return { points: best.points, end: { x, y }, radius, label, arrived: there };
}

function during(key: CalendarKey, tm: number): boolean {
  const scale = (round?.duration ?? ROUND_SECONDS) / ROUND_SECONDS;
  const event = CALENDAR.find((e) => e.key === key)!;
  return tm >= event.at * scale && tm < (event.at + event.length) * scale;
}
const meeting = (tm: number) => during('standup', tm) || during('review', tm);

function officeTime(tm: number): string {
  const minutes = Math.floor((Math.max(0, Math.min(1, tm / round!.duration)) * 8 * 60) / 5) * 5;
  return `${9 + Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

function hud(latest: Snapshot): void {
  const tm = latest.tm;
  setText('clock', officeTime(tm));
  const now = performance.now();
  if (tm < 0) setText('banner', `Get ready… ${Math.ceil(-tm)}`);
  else if (now > bannerUntil) setText('banner', '');

  const names = new Map(round!.roster.map((r) => [r.id, r]));
  const goose = own(latest);
  if (!goose) {
    setText('score', round!.rounds > 1 ? `Round ${round!.round} of ${round!.rounds}` : '');
    const ranked = [...latest.g].sort((a, b) => b[6] - a[6]);
    const key = ranked.map((g) => `${g[0]}:${g[6]}`).join();
    if (shown.get('board') !== key) {
      shown.set('board', key);
      const board = $('board');
      board.textContent = '';
      for (const g of ranked) {
        const line = document.createElement('div');
        const name = document.createElement('span');
        const score = document.createElement('span');
        name.textContent = names.get(g[0])?.name ?? 'Goose';
        name.style.color = GOOSE_COLORS[names.get(g[0])?.color ?? 0];
        score.textContent = String(g[6]);
        line.append(name, score);
        board.append(line);
      }
    }
    return;
  }

  const place = 1 + latest.g.filter((g) => g[6] > goose[6]).length;
  const streak = me && me.streak > 0 ? ` · x${1 + 0.25 * Math.min(me.streak, 4)}` : '';
  setText('score', `${goose[6]} pts · #${place}${streak}`);

  if (me) {
    const key = `${me.tasks.join()}${during('lunch', tm)}${during('review', tm)}${during('crunch', tm)}`;
    if (shown.get('tasks') !== key) {
      shown.set('tasks', key);
      const list = $('tasks');
      list.textContent = '';
      for (const task of me.tasks) {
        const doubled = during('crunch', tm) || (task === 0 && during('lunch', tm)) || (task === 4 && during('review', tm));
        const line = document.createElement('li');
        const points = document.createElement('b');
        points.textContent = `${POINTS[TASK_KINDS[task]] * (doubled ? 2 : 1)}`;
        line.append(TASK_NAMES[task], points);
        list.append(line);
      }
    }
  }

  const held = goose[5];
  const tethered = items.some((i) => i[4] === round!.you && i[7]);
  let hint = '';
  if (goose[4] & GOOSE_STUNNED) hint = 'Shooed out. Back in a moment';
  else if (held === 0) hint = 'Stand still to eat it';
  else if (held === 1 && tethered) hint = 'Keep dragging until the cable snaps';
  else if (held >= 0 && route?.arrived) hint = 'Stand still!';
  else if (held === 2) hint = 'Follow the dots, then stand still to hide it';
  else if (held >= 0) hint = 'Follow the dots to a NEST';
  setText('hint', hint);
  setText('grab', held >= 0 ? 'DROP' : 'GRAB');

  const cooling = !!me && me.cd > 0;
  if (honkButton.classList.contains('cooling') !== cooling) honkButton.classList.toggle('cooling', cooling);
  setText('honk', cooling ? me!.cd.toFixed(1) : 'HONK');
}

/** If frames come slowly for a few seconds, switch lite mode on by itself. */
function watchSpeed(now: number, dt: number): void {
  if (document.hidden || dt > 0.5) return;
  fps = fps * 0.95 + (1 / Math.max(dt, 0.001)) * 0.05;
  if (lite || fps > 28) slowSince = 0;
  else if (!slowSince) slowSince = now;
  else if (now - slowSince > 3000) {
    lite = true;
    paintTools();
    banner('Lite mode on, to keep things smooth', 2);
  }
}

function loop(now: number): void {
  frame = requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  watchSpeed(now, (now - lastFrame) / 1000);
  // Lite mode draws every other frame on fast screens.
  if (lite && drewLast && dt < 0.025) {
    drewLast = false;
    return;
  }
  drewLast = true;
  lastFrame = now;
  const latest = snapshots[snapshots.length - 1];
  if (!round || !latest || clockOffset === null) return;

  const input = round.you === null ? { x: 0, y: 0 } : controls.read();
  if (round.you !== null) sendInput(input, now);
  predict(latest, input, dt);

  const mix = interpolate(performance.now() / 1000 - clockOffset - DELAY)!;
  const roster = new Map(round.roster.map((r) => [r.id, r]));
  const geese: SceneGoose[] = mix.b.g.map((b) => {
    const a = mix.a.g.find((g) => g[0] === b[0]) ?? b;
    // A jump across the map is a respawn, not something to glide through.
    const t = Math.hypot(b[1] - a[1], b[2] - a[2]) > 150 ? 1 : mix.t;
    const you = b[0] === round!.you;
    const fresh = you ? (own(latest) ?? b) : b;
    const look = roster.get(b[0]);
    return {
      id: b[0],
      x: you && predicted ? predicted.x : lerp(a[1], b[1], t),
      y: you && predicted ? predicted.y : lerp(a[2], b[2], t),
      dir: you ? facing : b[3],
      name: look?.name ?? 'Goose',
      color: look?.color ?? 0,
      prop: look?.prop ?? 0,
      moving: you ? !!(input.x || input.y) : !!(b[4] & GOOSE_MOVING),
      stunned: !!(fresh[4] & GOOSE_STUNNED),
      honking: !!(fresh[4] & GOOSE_HONKING),
      away: !!(fresh[4] & GOOSE_AWAY),
      immune: !!(fresh[4] & GOOSE_IMMUNE),
      held: fresh[5],
      eat: fresh[4] & GOOSE_EATING ? (you && me ? me.eat : 0.5) : 0,
      you,
    };
  });
  const humans: SceneHuman[] = mix.b.h.map((b) => {
    const a = mix.a.h.find((h) => h[0] === b[0]) ?? b;
    return {
      role: b[0],
      x: lerp(a[1], b[1], mix.t),
      y: lerp(a[2], b[2], mix.t),
      dir: (b[3] * Math.PI) / 180,
      mood: b[4],
      carrying: b[5],
      moving: a[1] !== b[1] || a[2] !== b[2],
    };
  });
  popups = popups.filter((p) => (p.age += dt) < 1.4);

  const mine = geese.find((g) => g.you);
  // Finding the way a few times a second is plenty, and cheap on a weak phone.
  if (!mine || mine.held < 1) route = null;
  else if (!route || now - routeAt > 250) {
    routeAt = now;
    route = wayTo(mine, mine.held, items.some((i) => i[4] === round!.you && !!i[7]));
  }
  renderer.draw({
    time: now / 1000,
    geese,
    humans,
    items: items.map((i) => ({ kind: i[1], x: i[2], y: i[3], holder: i[4], homeX: i[5], homeY: i[6], tethered: !!i[7] })),
    popups,
    focus: mine ? { x: mine.x, y: mine.y } : null,
    goals: mine ? goals(mine, mine.held, latest.tm) : [],
    route,
    presenting: meeting(latest.tm),
    lite,
  });
  hud(latest);
}
