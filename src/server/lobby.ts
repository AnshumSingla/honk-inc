// A lobby: who is in it, who is host, and which rounds are being played.

import { randomUUID } from 'node:crypto';
import {
  BREAK_SECONDS,
  COUNTDOWN_SECONDS,
  GOOSE_COLORS,
  MAX_LOBBY,
  MAX_OFFICE,
  PLACEMENT_POINTS,
  ROUND_SECONDS,
} from '../shared/constants.ts';
import type {
  ClientMessage,
  Phase,
  ResultsMessage,
  RosterEntry,
  ServerMessage,
  Standing,
} from '../shared/protocol.ts';
import { Game } from './game.ts';
import { ROUNDS, splitFinal, splitRandom, splitSnake } from './tournament.ts';

/** Anything that can receive messages: a real socket, or a fake one in tests. */
export interface Conn {
  send(msg: ServerMessage): void;
  /** Bytes still waiting to go out; a slow phone lets this grow. */
  buffered(): number;
  close(): void;
}

export interface Player {
  id: number;
  token: string;
  name: string;
  conn: Conn | null;
  /** Seconds since the connection dropped. */
  gone: number;
  /** Seconds since the phone last said anything at all. */
  quiet: number;
  points: number;
  total: number;
  results: ResultsMessage | null;
}

interface Office {
  game: Game;
  roster: RosterEntry[];
}

export interface RoomOptions {
  roundSeconds?: number;
  breakSeconds?: number;
  countdown?: number;
  rng?: () => number;
}

const SLOW_CONNECTION_BYTES = 64 * 1024;
const HOST_GRACE_SECONDS = 8;
const LOBBY_GRACE_SECONDS = 45;
// Phones ping every 2 s, so this long without a word means the signal or screen has gone.
const QUIET_SECONDS = 5;

export function cleanName(name: unknown): string {
  const text = typeof name === 'string' ? name : '';
  // Drop control and invisible formatting characters, then tidy the spaces.
  const tidy = text.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...tidy].slice(0, 12).join('') || 'Goose';
}

export class Room {
  readonly code: string;
  readonly players = new Map<number, Player>();
  /** Connections that only watch, and which office each one is looking at. */
  private readonly screens = new Map<Conn, number>();
  private readonly banned = new Set<string>();
  private readonly options: RoomOptions;
  private nextId = 1;
  hostId: number | null = null;
  locked = false;
  phase: Phase = 'lobby';
  offices: Office[] = [];
  round = 0;
  rounds = 1;
  private breakLeft = 0;
  /** Seconds with nobody connected, so abandoned lobbies can be thrown away. */
  emptyFor = 0;
  private sentItems = new WeakMap<Conn, number>();

  constructor(code: string, options: RoomOptions = {}) {
    this.code = code;
    this.options = options;
  }

  // ---------- joining and leaving ----------

  join(conn: Conn, rawName: unknown, token?: string, soft = false): Player | null {
    if (token && this.banned.has(token)) {
      conn.send({ t: 'error', msg: 'The host removed you from this lobby.', fatal: true });
      return null;
    }
    let player = token ? [...this.players.values()].find((p) => p.token === token) : undefined;
    // A second tab with a remembered token is a new goose, not a takeover.
    if (player && soft && player.conn) player = undefined;

    if (player) {
      if (player.conn) {
        player.conn.send({ t: 'replaced' });
        player.conn.close();
      }
      player.conn = conn;
      player.gone = 0;
      player.quiet = 0;
    } else {
      if (this.locked) {
        conn.send({ t: 'error', msg: 'The host has locked this lobby.', fatal: true });
        return null;
      }
      if (this.players.size >= MAX_LOBBY && !this.evictOneGone()) {
        conn.send({ t: 'error', msg: 'This lobby is full (64 geese).', fatal: true });
        return null;
      }
      player = {
        id: this.nextId++,
        token: randomUUID(),
        name: this.uniqueName(cleanName(rawName)),
        conn,
        gone: 0,
        quiet: 0,
        points: 0,
        total: 0,
        results: null,
      };
      this.players.set(player.id, player);
    }
    if (this.hostId === null || !this.players.has(this.hostId)) this.hostId = player.id;

    conn.send({ t: 'joined', code: this.code, you: player.id, token: player.token });
    this.broadcastLobby();
    if (this.phase === 'playing') {
      const office = this.officeOf(player.id);
      this.offices[office]?.game.setAway(player.id, false);
      this.sendRound(conn, Math.max(0, office), office >= 0 ? player.id : null);
    } else if (player.results && (this.phase === 'break' || this.phase === 'done')) {
      conn.send({ ...player.results, nextIn: this.phase === 'break' ? Math.ceil(this.breakLeft) : null });
    }
    return player;
  }

  watch(conn: Conn): void {
    this.screens.set(conn, 0);
    conn.send({ t: 'watching', code: this.code });
    conn.send(this.lobbyMessage());
    if (this.phase === 'playing') this.sendRound(conn, 0, null);
  }

  disconnect(conn: Conn): void {
    if (this.screens.delete(conn)) return;
    const player = [...this.players.values()].find((p) => p.conn === conn);
    if (!player) return;
    player.conn = null;
    player.gone = 0;
    this.offices[this.officeOf(player.id)]?.game.setAway(player.id, true);
    this.broadcastLobby();
  }

  /** Any message at all shows that the phone is still there. */
  heard(player: Player): void {
    if (player.quiet > QUIET_SECONDS) this.offices[this.officeOf(player.id)]?.game.setAway(player.id, false);
    player.quiet = 0;
  }

  private evictOneGone(): boolean {
    let oldest: Player | null = null;
    for (const p of this.players.values()) if (!p.conn && (!oldest || p.gone > oldest.gone)) oldest = p;
    if (oldest) this.players.delete(oldest.id);
    return !!oldest;
  }

  private uniqueName(name: string): string {
    const taken = new Set([...this.players.values()].map((p) => p.name));
    if (!taken.has(name)) return name;
    for (let n = 2; ; n++) {
      const next = `${[...name].slice(0, 9).join('')} ${n}`;
      if (!taken.has(next)) return next;
    }
  }

  // ---------- messages from a player ----------

  handle(player: Player, msg: ClientMessage): void {
    const game = this.offices[this.officeOf(player.id)]?.game;
    const isHost = player.id === this.hostId;
    switch (msg.t) {
      case 'input':
        if (this.phase === 'playing') game?.setInput(player.id, Number(msg.x), Number(msg.y));
        break;
      case 'act':
        if (this.phase === 'playing' && ['grab', 'drop', 'honk'].includes(msg.a)) game?.act(player.id, msg.a);
        break;
      case 'start':
        if (isHost && (this.phase === 'lobby' || this.phase === 'done')) this.start();
        break;
      case 'lock':
        if (isHost) {
          this.locked = msg.locked === true;
          this.broadcastLobby();
        }
        break;
      case 'kick':
        if (isHost && msg.id !== player.id) this.kick(msg.id);
        break;
    }
  }

  view(conn: Conn, office: number): void {
    if (!this.screens.has(conn) || !this.offices[office]) return;
    this.screens.set(conn, office);
    if (this.phase === 'playing') this.sendRound(conn, office, null);
  }

  private kick(id: number): void {
    const target = this.players.get(id);
    if (!target) return;
    this.banned.add(target.token);
    this.offices[this.officeOf(id)]?.game.remove(id);
    this.players.delete(id);
    target.conn?.send({ t: 'kicked' });
    target.conn?.close();
    this.broadcastLobby();
  }

  // ---------- rounds ----------

  private connected(): Player[] {
    return [...this.players.values()].filter((p) => p.conn);
  }

  private ranked(): Player[] {
    return this.connected().sort((a, b) => b.points - a.points || b.total - a.total);
  }

  private officeOf(id: number): number {
    return this.offices.findIndex((o) => o.game.geese.has(id));
  }

  private start(): void {
    const count = this.connected().length;
    if (!count) return;
    // Anyone who wandered off before the game began is not carried into it.
    for (const p of [...this.players.values()]) if (!p.conn) this.players.delete(p.id);
    for (const p of this.players.values()) {
      p.points = 0;
      p.total = 0;
    }
    this.round = 0;
    this.rounds = count > MAX_OFFICE ? ROUNDS : 1;
    this.startRound();
  }

  private startRound(): void {
    this.round++;
    const rng = this.options.rng ?? Math.random;
    let groups: Player[][];
    if (this.rounds === 1 || this.round === 1) groups = splitRandom(this.connected(), rng);
    else if (this.round < this.rounds) groups = splitSnake(this.ranked());
    else groups = splitFinal(this.ranked());
    if (!groups.length) {
      this.phase = 'lobby';
      this.offices = [];
      this.broadcastLobby();
      return;
    }

    this.offices = groups.map((group) => ({
      game: new Game(
        group.map((p) => p.id),
        {
          duration: this.options.roundSeconds ?? ROUND_SECONDS,
          countdown: this.options.countdown ?? COUNTDOWN_SECONDS,
          rng,
        },
      ),
      roster: group.map((p, i) => ({ id: p.id, name: p.name, color: i % GOOSE_COLORS.length, prop: p.id % 4 })),
    }));
    this.phase = 'playing';
    this.sentItems = new WeakMap();
    for (const p of this.players.values()) p.results = null;
    this.broadcastLobby();

    for (const p of this.connected()) {
      const office = this.officeOf(p.id);
      this.sendRound(p.conn!, Math.max(0, office), office >= 0 ? p.id : null);
    }
    for (const [conn, viewing] of this.screens) {
      const office = this.offices[viewing] ? viewing : 0;
      this.screens.set(conn, office);
      this.sendRound(conn, office, null);
    }
  }

  private sendRound(conn: Conn, office: number, you: number | null): void {
    const current = this.offices[office];
    if (!current) return;
    this.sentItems.delete(conn);
    conn.send({
      t: 'round',
      roster: current.roster,
      round: this.round,
      rounds: this.rounds,
      office,
      offices: this.offices.length,
      isFinal: this.rounds > 1 && this.round === this.rounds && office === 0,
      duration: current.game.duration,
      you,
    });
  }

  private finishRound(): void {
    const tournament = this.rounds > 1;
    const last = this.round >= this.rounds;
    const tables = this.offices.map((office) => {
      const byId = new Map(office.roster.map((r) => [r.id, r]));
      const rows = office.game
        .ranking()
        .map((r) => ({ ...r, name: byId.get(r.id)!.name, color: byId.get(r.id)!.color }));
      for (const row of rows) {
        const player = this.players.get(row.id);
        if (!player) continue;
        player.total += row.score;
        // Doing nothing earns nothing, however many geese tie on zero.
        if (tournament && !last && row.score > 0) player.points += PLACEMENT_POINTS[row.place - 1] ?? 0;
      }
      return { rows, awards: office.game.awards() };
    });

    let standings: Standing[] | null = null;
    let champion: string | null = null;
    if (tournament) {
      // After the final, the finalists come first in the order they finished it.
      const finalOrder = last ? tables[0].rows.map((r) => r.id) : [];
      const place = (id: number) => (finalOrder.includes(id) ? finalOrder.indexOf(id) : finalOrder.length);
      standings = [...this.players.values()]
        .sort((a, b) => place(a.id) - place(b.id) || b.points - a.points || b.total - a.total)
        .map((p) => ({ id: p.id, name: p.name, points: p.points, score: p.total }));
      if (last) champion = tables[0].rows[0]?.name ?? null;
    }

    this.phase = last ? 'done' : 'break';
    this.breakLeft = this.options.breakSeconds ?? BREAK_SECONDS;
    const message = (office: number): ResultsMessage => ({
      t: 'results',
      rows: tables[office].rows,
      awards: tables[office].awards,
      round: this.round,
      rounds: this.rounds,
      nextIn: last ? null : Math.ceil(this.breakLeft),
      standings,
      champion,
    });

    for (const p of this.players.values()) {
      const office = this.officeOf(p.id);
      p.results = message(Math.max(0, office));
      p.conn?.send(p.results);
    }
    for (const [conn, viewing] of this.screens) conn.send(message(tables[viewing] ? viewing : 0));
    this.broadcastLobby();
  }

  // ---------- the clock ----------

  tick(dt: number): void {
    const anyone = this.screens.size > 0 || this.connected().length > 0;
    this.emptyFor = anyone ? 0 : this.emptyFor + dt;

    for (const p of this.players.values()) {
      if (!p.conn) p.gone += dt;
      else if ((p.quiet += dt) > QUIET_SECONDS && this.phase === 'playing') {
        // Without this a goose would keep walking until the dead socket was noticed.
        this.offices[this.officeOf(p.id)]?.game.setAway(p.id, true);
      }
    }
    this.tidyUp();

    if (this.phase === 'break') {
      this.breakLeft -= dt;
      if (this.breakLeft <= 0) this.startRound();
      return;
    }
    if (this.phase !== 'playing') return;

    for (const office of this.offices) office.game.tick(dt);
    this.sendSnapshots();
    if (this.offices.every((o) => o.game.over)) this.finishRound();
  }

  private tidyUp(): void {
    let changed = false;
    if (this.phase === 'lobby') {
      for (const p of [...this.players.values()]) {
        if (!p.conn && p.gone > LOBBY_GRACE_SECONDS) {
          this.players.delete(p.id);
          changed = true;
        }
      }
    }
    // The host's job passes on if they stay away.
    const host = this.hostId === null ? undefined : this.players.get(this.hostId);
    if (!host || (!host.conn && host.gone > HOST_GRACE_SECONDS)) {
      const next = this.connected()[0];
      if (next) {
        this.hostId = next.id;
        changed = true;
      }
    }
    if (changed) this.broadcastLobby();
  }

  private sendSnapshots(): void {
    const shared = this.offices.map(({ game }) => ({
      game,
      tm: Math.round(game.time * 100) / 100,
      g: game.gooseWire(),
      h: game.humanWire(),
      i: game.itemWire(),
      e: game.events,
    }));
    const send = (conn: Conn, office: number, you: number | null) => {
      // Skipping a frame is better than queueing stale ones on weak Wi-Fi.
      if (conn.buffered() > SLOW_CONNECTION_BYTES) return;
      const s = shared[office];
      if (!s) return;
      const fresh = this.sentItems.get(conn) !== s.game.itemsVersion;
      if (fresh) this.sentItems.set(conn, s.game.itemsVersion);
      conn.send({
        t: 's',
        tm: s.tm,
        g: s.g,
        h: s.h,
        i: fresh ? s.i : undefined,
        e: s.e.length ? s.e : undefined,
        me: you === null ? undefined : s.game.me(you),
      });
    };
    for (const p of this.players.values()) {
      if (!p.conn) continue;
      const office = this.officeOf(p.id);
      send(p.conn, Math.max(0, office), office >= 0 ? p.id : null);
    }
    for (const [conn, office] of this.screens) send(conn, office, null);
  }

  private lobbyMessage(): ServerMessage {
    return {
      t: 'lobby',
      code: this.code,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, connected: !!p.conn })),
      hostId: this.hostId,
      locked: this.locked,
      phase: this.phase,
    };
  }

  private broadcastLobby(): void {
    const msg = this.lobbyMessage();
    for (const p of this.players.values()) p.conn?.send(msg);
    for (const conn of this.screens.keys()) conn.send(msg);
  }
}
