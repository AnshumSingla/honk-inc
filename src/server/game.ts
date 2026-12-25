// One office, one round. No sockets and no clocks in here, so it can be tested directly.

import {
  CABLE_LENGTH,
  CALENDAR,
  BANK_SECONDS,
  CARRY_SPEED,
  COUNTDOWN_SECONDS,
  GOOSE_RADIUS,
  GOOSE_SPEED,
  HEARING_RADIUS,
  HONK_COOLDOWN,
  HONK_HALF_ANGLE,
  HONK_RANGE,
  HUMAN_RADIUS,
  ITEM_KINDS,
  POINTS,
  REACH,
  RESPAWN_SECONDS,
  ROUND_SECONDS,
  TASK_KINDS,
  TETHERED_SPEED,
} from '../shared/constants.ts';
import type { CalendarKey, TaskKind } from '../shared/constants.ts';
import {
  ADMIN_PATROL,
  COFFEE_SPOT,
  distToRect,
  HIDE_REACH,
  HIDE_SPOTS,
  inRect,
  ITEM_HOMES,
  MANAGER_HOME,
  MEETING_ROOM,
  NESTS,
  PRESENTER_SPOT,
  SECURITY_PATROL,
  SPAWNS,
  WALLS,
} from '../shared/map.ts';
import type { ItemHome, Point } from '../shared/map.ts';
import { moveCircle } from '../shared/physics.ts';
import {
  GOOSE_AWAY,
  GOOSE_EATING,
  GOOSE_HONKING,
  GOOSE_IMMUNE,
  GOOSE_MOVING,
  GOOSE_STUNNED,
} from '../shared/protocol.ts';
import type { Action, Award, GameEvent, GooseWire, HumanWire, ItemWire, MeWire } from '../shared/protocol.ts';
import { findPath } from '../shared/nav.ts';

const CATCH_REACH = 32;
const MANAGER_SPEED = 155;
const ADMIN_SPEED = 165;
const PRESENTER_SPEED = 190;
const ADMIN_SIGHT = 210;
const MANAGER_REACTION = 0.8;
/** Staff lose patience in the last hour. */
const CRUNCH_HURRY = 1.1;
const LOST_ITEM_SECONDS = 20;

export interface Goose {
  id: number;
  x: number;
  y: number;
  dir: number;
  ix: number;
  iy: number;
  score: number;
  streak: number;
  tasks: TaskKind[];
  held: Item | null;
  honkCd: number;
  honkShow: number;
  stun: number;
  noGrab: number;
  immune: number;
  /** Seconds spent standing still to bank what you carry. */
  eat: number;
  away: boolean;
  presented: number;
  queued: Action[];
  stats: { honks: number; caught: number; lunch: number; keyboard: number; documents: number; laptop: number };
}

export interface Item {
  id: number;
  home: ItemHome;
  x: number;
  y: number;
  holder: number | null;
  byHuman: boolean;
  /** Not in the office right now: waiting to come back. */
  out: boolean;
  respawn: number;
  idle: number;
  tethered: boolean;
}

export interface Human {
  role: 'manager' | 'admin' | 'presenter' | 'security';
  route: Point[];
  x: number;
  y: number;
  dir: number;
  state: 'idle' | 'chase' | 'look' | 'fetch' | 'return';
  target: number | null;
  carrying: Item | null;
  wait: number;
  react: number;
  chased: number;
  rest: number;
  look: Point | null;
  patrol: number;
  path: Point[];
  goal: Point | null;
  repath: number;
  present: boolean;
}

export interface GameOptions {
  duration?: number;
  countdown?: number;
  rng?: () => number;
}

const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

function canSee(a: Point, b: Point): boolean {
  const steps = Math.ceil(dist(a, b) / 16);
  for (let i = 1; i < steps; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
    if (WALLS.some((w) => inRect(p, w))) return false;
  }
  return true;
}

const atHome = (item: Item): boolean => dist(item, item.home) < 2;

export class Game {
  readonly duration: number;
  time: number;
  readonly geese = new Map<number, Goose>();
  readonly items: Item[];
  readonly humans: Human[];
  /** Bumped whenever an item changes in a way phones must hear about. */
  itemsVersion = 1;
  events: GameEvent[] = [];
  private readonly rng: () => number;
  private announced = new Set<CalendarKey>();

  constructor(ids: number[], options: GameOptions = {}) {
    this.duration = options.duration ?? ROUND_SECONDS;
    this.time = -(options.countdown ?? COUNTDOWN_SECONDS);
    this.rng = options.rng ?? Math.random;
    ids.forEach((id, i) => {
      const spawn = SPAWNS[i % SPAWNS.length];
      this.geese.set(id, {
        id,
        x: spawn.x,
        y: spawn.y,
        dir: -Math.PI / 2,
        ix: 0,
        iy: 0,
        score: 0,
        streak: 0,
        tasks: this.shuffle([...TASK_KINDS]).slice(0, 3),
        held: null,
        honkCd: 0,
        honkShow: 0,
        stun: 0,
        noGrab: 0,
        immune: 0,
        eat: 0,
        away: false,
        presented: 0,
        queued: [],
        stats: { honks: 0, caught: 0, lunch: 0, keyboard: 0, documents: 0, laptop: 0 },
      });
    });
    this.items = ITEM_HOMES.map((home, id) => ({
      id,
      home,
      x: home.x,
      y: home.y,
      holder: null,
      byHuman: false,
      out: !!home.rushOnly,
      respawn: 0,
      idle: 0,
      tethered: home.kind === 'keyboard',
    }));
    const human = (role: Human['role'], at: Point, present: boolean): Human => ({
      role,
      route: role === 'security' ? SECURITY_PATROL : ADMIN_PATROL,
      x: at.x,
      y: at.y,
      dir: Math.PI / 2,
      state: 'idle',
      target: null,
      carrying: null,
      wait: 0,
      react: 0,
      chased: 0,
      rest: 0,
      look: null,
      patrol: 0,
      path: [],
      goal: null,
      repath: 0,
      present,
    });
    this.humans = [
      human('manager', MANAGER_HOME, true),
      human('admin', ADMIN_PATROL[2], true),
      human('presenter', PRESENTER_SPOT, false),
      human('security', SECURITY_PATROL[0], true),
    ];
  }

  get over(): boolean {
    return this.time >= this.duration;
  }

  private shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  setInput(id: number, x: number, y: number): void {
    const g = this.geese.get(id);
    if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const len = Math.max(1, Math.hypot(x, y));
    g.ix = x / len;
    g.iy = y / len;
  }

  /** Actions wait here until the next tick, so ties are settled fairly. */
  act(id: number, action: Action): void {
    const g = this.geese.get(id);
    if (g && g.queued.length < 4) g.queued.push(action);
  }

  setAway(id: number, away: boolean): void {
    const g = this.geese.get(id);
    if (!g) return;
    g.away = away;
    if (away) {
      g.ix = g.iy = 0;
      g.queued = [];
      this.drop(g);
    }
  }

  remove(id: number): void {
    const g = this.geese.get(id);
    if (!g) return;
    this.drop(g);
    this.geese.delete(id);
  }

  /** Is a calendar event running? */
  during(key: CalendarKey): boolean {
    const scale = this.duration / ROUND_SECONDS;
    const event = CALENDAR.find((e) => e.key === key)!;
    return this.time >= event.at * scale && this.time < (event.at + event.length) * scale;
  }

  private slot(): number {
    return this.during('standup') ? 1 : this.during('review') ? 2 : 0;
  }

  tick(dt: number): void {
    this.events = [];
    if (this.over) return;
    this.time += dt;
    if (this.time < 0) {
      for (const g of this.geese.values()) g.queued = [];
      return;
    }
    this.runCalendar();
    for (const g of this.geese.values()) {
      g.honkCd = Math.max(0, g.honkCd - dt);
      g.honkShow = Math.max(0, g.honkShow - dt);
      g.stun = Math.max(0, g.stun - dt);
      g.noGrab = Math.max(0, g.noGrab - dt);
      g.immune = Math.max(0, g.immune - dt);
    }
    this.resolveActions();
    for (const g of this.geese.values()) this.moveGoose(g, dt);
    for (const g of this.geese.values()) this.useCarried(g, dt);
    const hurry = this.during('crunch') ? dt * CRUNCH_HURRY : dt;
    for (const h of this.humans) {
      if (h.role === 'manager') this.runManager(h, hurry);
      else if (h.role === 'presenter') this.runPresenter(h, hurry);
      else this.runAdmin(h, hurry);
    }
    this.runItems(dt);
  }

  private runCalendar(): void {
    for (const e of CALENDAR) {
      if (this.announced.has(e.key) || !this.during(e.key)) continue;
      this.announced.add(e.key);
      this.events.push(['cal', e.key]);
    }
    const rush = this.during('lunch');
    for (const item of this.items) {
      if (!item.home.rushOnly) continue;
      if (rush && item.out && item.respawn <= 0) this.restore(item);
      else if (!rush && !item.out && item.holder === null && atHome(item)) {
        item.out = true;
        this.itemsVersion++;
      }
    }
  }

  // Honks first, then drops, then grabs. Grabs for the same item are settled together.
  private resolveActions(): void {
    const geese = [...this.geese.values()];
    for (const g of geese) if (g.queued.includes('honk')) this.honk(g);
    for (const g of geese) if (g.queued.includes('drop')) this.drop(g);
    const claims = new Map<Item, { goose: Goose; d: number }[]>();
    for (const g of geese) {
      if (!g.queued.includes('grab') || g.held || g.noGrab > 0 || g.stun > 0) continue;
      let best: Item | null = null;
      let bestD = REACH;
      for (const item of this.items) {
        if (item.out || item.byHuman || item.holder !== null) continue;
        const d = dist(g, item);
        if (d <= bestD) {
          best = item;
          bestD = d;
        }
      }
      if (!best) continue;
      const list = claims.get(best);
      if (list) list.push({ goose: g, d: bestD });
      else claims.set(best, [{ goose: g, d: bestD }]);
    }
    for (const [item, list] of claims) {
      const nearest = Math.min(...list.map((c) => c.d));
      const tied = list.filter((c) => c.d - nearest < 0.5);
      const winner = tied[Math.floor(this.rng() * tied.length)].goose;
      item.holder = winner.id;
      item.idle = 0;
      winner.held = item;
      winner.eat = 0;
      this.itemsVersion++;
    }
    for (const g of geese) g.queued = [];
  }

  private honk(g: Goose): void {
    if (g.honkCd > 0 || g.stun > 0) return;
    g.honkCd = HONK_COOLDOWN;
    g.honkShow = 0.6;
    g.stats.honks++;
    this.events.push(['honk', g.id]);

    for (const other of this.geese.values()) {
      if (other === g || other.away || other.immune > 0) continue;
      const d = dist(g, other);
      if (d > HONK_RANGE) continue;
      const off = Math.atan2(other.y - g.y, other.x - g.x) - g.dir;
      // Very close geese are startled even if they are slightly behind your beak.
      if (d > GOOSE_RADIUS * 2.5 && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) > HONK_HALF_ANGLE) continue;
      this.drop(other);
      other.noGrab = 1;
      other.immune = 2;
      other.eat = 0;
      this.events.push(['startle', other.id]);
    }

    for (const h of this.humans) {
      if (!h.present || h.state === 'chase' || h.carrying || dist(g, h) > HEARING_RADIUS) continue;
      if (h.role === 'manager' && this.during('coffee')) continue;
      if (h.role === 'presenter') continue;
      h.state = 'look';
      h.look = { x: g.x, y: g.y };
      h.wait = 2.5;
    }

    const slot = this.slot();
    if (slot && g.presented !== slot && inRect(g, MEETING_ROOM)) {
      g.presented = slot;
      this.complete(g, 'present');
      const presenter = this.humans.find((h) => h.role === 'presenter')!;
      presenter.state = 'chase';
      presenter.target = g.id;
      presenter.chased = 0;
    }
  }

  private drop(g: Goose): void {
    const item = g.held;
    if (!item) return;
    g.held = null;
    g.eat = 0;
    item.holder = null;
    item.idle = 0;
    // A keyboard still on its cable springs back to the desk.
    item.x = item.tethered ? item.home.x : g.x;
    item.y = item.tethered ? item.home.y : g.y;
    this.itemsVersion++;
  }

  private moveGoose(g: Goose, dt: number): void {
    if (g.stun > 0 || (!g.ix && !g.iy)) return;
    let speed = GOOSE_SPEED;
    if (g.held) speed *= g.held.tethered ? TETHERED_SPEED : CARRY_SPEED[g.held.home.kind];
    g.dir = Math.atan2(g.iy, g.ix);
    moveCircle(g, g.ix * speed * dt, g.iy * speed * dt, GOOSE_RADIUS);
  }

  private useCarried(g: Goose, dt: number): void {
    const item = g.held;
    if (!item) return;
    item.x = g.x;
    item.y = g.y;
    const kind = item.home.kind;
    if (item.tethered && dist(g, item.home) > CABLE_LENGTH) {
      item.tethered = false;
      this.itemsVersion++;
    }
    const still = g.stun <= 0 && Math.hypot(g.ix, g.iy) < 0.15;
    g.eat = still && this.canBank(g, item) ? g.eat + dt : 0;
    if (g.eat >= BANK_SECONDS[kind]) this.deliver(g, item);
  }

  /** Is this a place where what you hold can be eaten, hidden or stashed? */
  private canBank(g: Goose, item: Item): boolean {
    if (item.home.kind === 'lunch') return true;
    if (item.home.kind === 'documents') return HIDE_SPOTS.some((spot) => distToRect(g, spot) <= HIDE_REACH);
    return !item.tethered && NESTS.some((n) => dist(g, n) <= n.r);
  }

  private deliver(g: Goose, item: Item): void {
    g.held = null;
    g.eat = 0;
    item.holder = null;
    item.out = true;
    item.respawn = RESPAWN_SECONDS[item.home.kind] * Math.max(0.5, 1 - (this.geese.size - 1) * 0.07);
    this.itemsVersion++;
    this.complete(g, item.home.kind);
  }

  private complete(g: Goose, task: TaskKind): void {
    const onList = g.tasks.includes(task);
    const doubled =
      this.during('crunch') ||
      (task === 'lunch' && this.during('lunch')) ||
      (task === 'present' && this.during('review'));
    const streak = 1 + 0.25 * Math.min(g.streak, 4);
    const points = Math.round(POINTS[task] * (onList ? 1 : 0.5) * streak * (doubled ? 2 : 1));
    g.score += points;
    g.streak++;
    if (task !== 'present') g.stats[task]++;
    if (onList) {
      const fresh = TASK_KINDS.filter((t) => !g.tasks.includes(t));
      g.tasks[g.tasks.indexOf(task)] = fresh[Math.floor(this.rng() * fresh.length)];
    }
    this.events.push(['score', g.id, points, TASK_KINDS.indexOf(task), onList ? 1 : 0]);
  }

  private catchGoose(g: Goose): void {
    this.drop(g);
    const spawn = SPAWNS[Math.floor(this.rng() * SPAWNS.length)];
    g.x = spawn.x;
    g.y = spawn.y;
    g.stun = 3;
    g.immune = 5;
    g.streak = 0;
    g.stats.caught++;
    this.events.push(['caught', g.id]);
  }

  private walk(h: Human, goal: Point, speed: number, dt: number): void {
    h.repath -= dt;
    if (h.repath <= 0 || !h.goal || dist(h.goal, goal) > 60) {
      h.path = findPath(h, goal);
      h.goal = { x: goal.x, y: goal.y };
      h.repath = 0.5;
    }
    while (h.path.length > 1 && dist(h, h.path[0]) < 14) h.path.shift();
    const next = dist(h, goal) < 60 ? goal : (h.path[0] ?? goal);
    const d = dist(h, next);
    if (d < 2) return;
    const step = Math.min(d, speed * dt);
    h.dir = Math.atan2(next.y - h.y, next.x - h.x);
    moveCircle(h, ((next.x - h.x) / d) * step, ((next.y - h.y) / d) * step, HUMAN_RADIUS);
  }

  private chasable(id: number | null): Goose | null {
    const g = id === null ? undefined : this.geese.get(id);
    return g && !g.away && g.stun <= 0 ? g : null;
  }

  private tryCatch(h: Human, g: Goose): boolean {
    if (g.immune > 0 || dist(h, g) > CATCH_REACH) return false;
    this.catchGoose(g);
    h.state = 'return';
    h.target = null;
    h.rest = 1.5;
    return true;
  }

  private pickUp(h: Human, item: Item): void {
    h.carrying = item;
    item.byHuman = true;
    this.itemsVersion++;
  }

  private carryHome(h: Human, speed: number, dt: number): void {
    const item = h.carrying!;
    this.walk(h, item.home, speed, dt);
    item.x = h.x;
    item.y = h.y;
    if (dist(h, item.home) > 55) return;
    h.carrying = null;
    this.restore(item);
    h.state = 'return';
  }

  private restore(item: Item): void {
    item.x = item.home.x;
    item.y = item.home.y;
    item.holder = null;
    item.byHuman = false;
    item.out = false;
    item.respawn = 0;
    item.idle = 0;
    item.tethered = item.home.kind === 'keyboard';
    this.itemsVersion++;
  }

  private lookAround(h: Human, speed: number, dt: number): void {
    if (h.look && dist(h, h.look) > 40) {
      this.walk(h, h.look, speed, dt);
      h.wait -= dt / 4;
    } else h.wait -= dt;
    if (h.wait <= 0) h.state = 'return';
  }

  private runManager(h: Human, dt: number): void {
    h.rest = Math.max(0, h.rest - dt);
    if (h.carrying) return this.carryHome(h, MANAGER_SPEED, dt);
    if (this.during('coffee')) {
      h.state = 'idle';
      h.target = null;
      h.react = 0;
      return this.walk(h, COFFEE_SPOT, MANAGER_SPEED, dt);
    }
    const laptop = this.items.find((i) => i.home.kind === 'laptop')!;
    const thief = this.chasable(laptop.holder);
    if (thief && h.rest <= 0) {
      // A short moment of disbelief before giving chase.
      h.react += dt;
      if (h.react >= MANAGER_REACTION) {
        h.state = 'chase';
        h.target = thief.id;
        if (!this.tryCatch(h, thief)) this.walk(h, thief, MANAGER_SPEED, dt);
        return;
      }
    } else h.react = 0;
    if (h.state === 'chase') h.state = 'return';
    if (!laptop.out && laptop.holder === null && !laptop.byHuman && !atHome(laptop)) {
      h.state = 'fetch';
      if (dist(h, laptop) <= 36) this.pickUp(h, laptop);
      else this.walk(h, laptop, MANAGER_SPEED, dt);
      return;
    }
    if (h.state === 'look') return this.lookAround(h, MANAGER_SPEED * 0.8, dt);
    this.walk(h, MANAGER_HOME, MANAGER_SPEED * 0.8, dt);
    if (dist(h, MANAGER_HOME) < 6) {
      h.state = 'idle';
      h.dir = Math.PI / 2;
    }
  }

  private runAdmin(h: Human, dt: number): void {
    h.rest = Math.max(0, h.rest - dt);
    if (h.state === 'chase') {
      const g = this.chasable(h.target);
      h.chased += dt;
      if (g?.held && h.chased < 8 && dist(h, g) < 650) {
        if (!this.tryCatch(h, g)) this.walk(h, g, ADMIN_SPEED, dt);
        return;
      }
      h.state = 'return';
      h.target = null;
      h.rest = 1;
    }
    if (h.carrying) return this.carryHome(h, ADMIN_SPEED * 0.8, dt);
    if (h.rest <= 0) {
      for (const g of this.geese.values()) {
        if (!g.held || g.away || g.stun > 0 || g.immune > 0 || dist(h, g) > ADMIN_SIGHT || !canSee(h, g)) continue;
        h.state = 'chase';
        h.target = g.id;
        h.chased = 0;
        return;
      }
    }
    if (h.state === 'look') return this.lookAround(h, ADMIN_SPEED * 0.7, dt);
    const lost = this.items.find(
      (i) =>
        !i.out && !i.byHuman && i.holder === null && i.home.kind !== 'laptop' && i.idle > 2 && !atHome(i),
    );
    if (lost) {
      h.state = 'fetch';
      if (dist(h, lost) <= 36) this.pickUp(h, lost);
      else this.walk(h, lost, ADMIN_SPEED * 0.8, dt);
      return;
    }
    h.state = 'idle';
    const spot = h.route[h.patrol];
    this.walk(h, spot, ADMIN_SPEED * 0.65, dt);
    if (dist(h, spot) < 30) h.patrol = (h.patrol + 1) % h.route.length;
  }

  private runPresenter(h: Human, dt: number): void {
    const slot = this.slot();
    if (!slot) {
      if (h.present) {
        h.present = false;
        h.state = 'idle';
        h.target = null;
      }
      return;
    }
    if (!h.present) {
      h.present = true;
      h.x = PRESENTER_SPOT.x;
      h.y = PRESENTER_SPOT.y;
    }
    if (h.state === 'chase') {
      const g = this.chasable(h.target);
      h.chased += dt;
      if (g && h.chased < 5 && inRect(g, MEETING_ROOM)) {
        if (!this.tryCatch(h, g)) this.walk(h, g, PRESENTER_SPEED, dt);
        return;
      }
      h.state = 'return';
      h.target = null;
    }
    this.walk(h, PRESENTER_SPOT, PRESENTER_SPEED * 0.6, dt);
    if (dist(h, PRESENTER_SPOT) < 6) h.dir = Math.PI / 2;
  }

  private runItems(dt: number): void {
    for (const item of this.items) {
      if (item.out) {
        if (item.respawn > 0) {
          item.respawn -= dt;
          if (item.respawn <= 0 && !item.home.rushOnly) this.restore(item);
        }
        continue;
      }
      if (item.holder !== null || item.byHuman || atHome(item)) continue;
      item.idle += dt;
      if (item.idle > LOST_ITEM_SECONDS) this.restore(item);
    }
  }

  gooseWire(): GooseWire[] {
    return [...this.geese.values()].map((g) => {
      let flags = 0;
      if ((g.ix || g.iy) && g.stun <= 0) flags |= GOOSE_MOVING;
      if (g.stun > 0) flags |= GOOSE_STUNNED;
      if (g.immune > 0) flags |= GOOSE_IMMUNE;
      if (g.honkShow > 0) flags |= GOOSE_HONKING;
      if (g.away) flags |= GOOSE_AWAY;
      if (g.eat > 0) flags |= GOOSE_EATING;
      const held = g.held ? ITEM_KINDS.indexOf(g.held.home.kind) : -1;
      return [g.id, Math.round(g.x), Math.round(g.y), Math.round((g.dir * 180) / Math.PI), flags, held, g.score];
    });
  }

  humanWire(): HumanWire[] {
    const roles = ['manager', 'admin', 'presenter', 'security'];
    return this.humans
      .filter((h) => h.present)
      .map((h) => [
        roles.indexOf(h.role),
        Math.round(h.x),
        Math.round(h.y),
        Math.round((h.dir * 180) / Math.PI),
        h.state === 'chase' ? 1 : h.state === 'look' ? 2 : 0,
        h.carrying ? ITEM_KINDS.indexOf(h.carrying.home.kind) : -1,
      ]);
  }

  itemWire(): ItemWire[] {
    return this.items
      .filter((i) => !i.out && !i.byHuman)
      .map((i) => [
        i.id,
        ITEM_KINDS.indexOf(i.home.kind),
        Math.round(i.x),
        Math.round(i.y),
        i.holder ?? -1,
        i.home.x,
        i.home.y,
        i.tethered ? 1 : 0,
      ]);
  }

  me(id: number): MeWire | undefined {
    const g = this.geese.get(id);
    if (!g) return undefined;
    return {
      tasks: g.tasks.map((t) => TASK_KINDS.indexOf(t)),
      cd: Math.round(g.honkCd * 10) / 10,
      streak: g.streak,
      eat: g.held ? Math.round(Math.min(1, g.eat / BANK_SECONDS[g.held.home.kind]) * 100) / 100 : 0,
    };
  }

  /** Best first. Equal scores share a place. */
  ranking(): { id: number; score: number; place: number }[] {
    const sorted = [...this.geese.values()].sort((a, b) => b.score - a.score || a.stats.caught - b.stats.caught);
    let place = 0;
    return sorted.map((g, i) => {
      if (i === 0 || g.score !== sorted[i - 1].score) place = i + 1;
      return { id: g.id, score: g.score, place };
    });
  }

  awards(): Award[] {
    const geese = [...this.geese.values()];
    const awards: Award[] = [];
    const give = (title: string, value: (g: Goose) => number) => {
      const best = geese.reduce<Goose | null>((top, g) => (value(g) > (top ? value(top) : 0) ? g : top), null);
      if (best) awards.push({ id: best.id, title });
    };
    give('Employee of the Month', (g) => g.score);
    give('Lunch Bandit', (g) => g.stats.lunch);
    give('Loudest Colleague', (g) => g.stats.honks);
    give("HR's Most Wanted", (g) => g.stats.caught);
    give('Paper Shredder', (g) => g.stats.documents);
    give('IT Ticket', (g) => g.stats.keyboard);
    return awards;
  }
}
