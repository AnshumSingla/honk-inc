// Every message that crosses the socket.

import type { CalendarKey } from './constants.ts';

export type Action = 'grab' | 'drop' | 'honk';

export type ClientMessage =
  | { t: 'create'; name: string }
  | { t: 'join'; code: string; name: string; token?: string; soft?: boolean }
  | { t: 'watch'; code: string }
  | { t: 'view'; office: number }
  | { t: 'input'; x: number; y: number }
  | { t: 'act'; a: Action }
  | { t: 'start' }
  | { t: 'kick'; id: number }
  | { t: 'lock'; locked: boolean }
  | { t: 'ping'; n: number };

export interface LobbyPlayer {
  id: number;
  name: string;
  connected: boolean;
}

export type Phase = 'lobby' | 'playing' | 'break' | 'done';

export interface LobbyMessage {
  t: 'lobby';
  code: string;
  players: LobbyPlayer[];
  hostId: number | null;
  locked: boolean;
  phase: Phase;
}

export interface RosterEntry {
  /** Player id. */
  id: number;
  name: string;
  /** Index into GOOSE_COLORS, unique inside one office. */
  color: number;
  prop: number;
}

export interface RoundMessage {
  t: 'round';
  roster: RosterEntry[];
  round: number;
  rounds: number;
  office: number;
  offices: number;
  isFinal: boolean;
  duration: number;
  /** Your player id if you are a goose this round, null if you are watching. */
  you: number | null;
}

export const GOOSE_MOVING = 1;
export const GOOSE_STUNNED = 2;
export const GOOSE_IMMUNE = 4;
export const GOOSE_HONKING = 8;
export const GOOSE_AWAY = 16;
export const GOOSE_EATING = 32;

/** [id, x, y, facing in degrees, flags, carried item kind or -1, score] */
export type GooseWire = [number, number, number, number, number, number, number];
/** [kind: 0 manager 1 admin 2 presenter 3 security, x, y, facing, mood: 0 calm 1 chasing 2 looking, carried kind or -1] */
export type HumanWire = [number, number, number, number, number, number];
/** [id, kind, x, y, holder player id or -1, home x, home y, tethered 0|1] */
export type ItemWire = [number, number, number, number, number, number, number, number];

export type GameEvent =
  | ['honk', number]
  | ['startle', number]
  | ['score', number, number, number, number] // goose, points, task index, on list
  | ['caught', number]
  | ['cal', CalendarKey];

export interface MeWire {
  /** Task kind indexes on your sticky note. */
  tasks: number[];
  /** Seconds until you can honk again. */
  cd: number;
  streak: number;
  /** 0 to 1 while eating, hiding or stashing. */
  eat: number;
}

export interface Snapshot {
  t: 's';
  /** Seconds since the round began; negative during the countdown. */
  tm: number;
  g: GooseWire[];
  h: HumanWire[];
  /** Sent only when an item changed. */
  i?: ItemWire[];
  e?: GameEvent[];
  me?: MeWire;
}

export interface ResultRow {
  id: number;
  name: string;
  color: number;
  score: number;
  place: number;
}
export interface Award {
  id: number;
  title: string;
}
export interface Standing {
  id: number;
  name: string;
  points: number;
  score: number;
}

export interface ResultsMessage {
  t: 'results';
  rows: ResultRow[];
  awards: Award[];
  round: number;
  rounds: number;
  /** Seconds until the next round starts by itself, or null if this was the last. */
  nextIn: number | null;
  standings: Standing[] | null;
  champion: string | null;
}

export type ServerMessage =
  | { t: 'joined'; code: string; you: number; token: string }
  | { t: 'watching'; code: string }
  | LobbyMessage
  | RoundMessage
  | Snapshot
  | ResultsMessage
  | { t: 'error'; msg: string; fatal?: boolean }
  | { t: 'kicked' }
  | { t: 'replaced' }
  | { t: 'pong'; n: number };
