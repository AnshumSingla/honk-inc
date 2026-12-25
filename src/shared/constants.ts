// Numbers that both the server and the phone need to agree on.

export const TICK_RATE = 20;
export const TICK = 1 / TICK_RATE;

export const ROUND_SECONDS = 180;
export const COUNTDOWN_SECONDS = 3;
export const BREAK_SECONDS = 12;

export const MAX_OFFICE = 8;
export const MAX_LOBBY = 64;

export const GOOSE_RADIUS = 16;
export const GOOSE_SPEED = 220;
export const HUMAN_RADIUS = 18;

export const HONK_COOLDOWN = 3;
export const HONK_RANGE = 140;
export const HONK_HALF_ANGLE = Math.PI * 0.3;
export const HEARING_RADIUS = 480;
export const REACH = 44;

export const TASK_KINDS = ['lunch', 'keyboard', 'documents', 'laptop', 'present'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

// The first four task kinds are also things you can carry, with the same index.
export const ITEM_KINDS = ['lunch', 'keyboard', 'documents', 'laptop'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const POINTS: Record<TaskKind, number> = {
  lunch: 20,
  keyboard: 30,
  documents: 30,
  laptop: 80,
  present: 40,
};

/** Fraction of free walking speed while carrying each item. */
export const CARRY_SPEED: Record<ItemKind, number> = {
  lunch: 0.9,
  keyboard: 0.65,
  documents: 0.75,
  laptop: 0.6,
};
export const TETHERED_SPEED = 0.4;
export const CABLE_LENGTH = 160;
/** Seconds you must stand still to bank each item: eating, stashing in a nest, hiding. */
export const BANK_SECONDS: Record<ItemKind, number> = {
  lunch: 3,
  keyboard: 1.5,
  documents: 2,
  laptop: 1.5,
};
/** Seconds before a banked item is back, with a lone goose. Busier offices restock sooner. */
export const RESPAWN_SECONDS: Record<ItemKind, number> = {
  lunch: 14,
  keyboard: 18,
  documents: 18,
  laptop: 30,
};

/** Times are in seconds of a 180 s round; shorter test rounds scale them. */
export const CALENDAR = [
  { key: 'standup', at: 22.5, length: 20 },
  { key: 'lunch', at: 67.5, length: 30 },
  { key: 'coffee', at: 112.5, length: 20 },
  { key: 'review', at: 135, length: 20 },
  { key: 'crunch', at: 157.5, length: 22.5 },
] as const;
export type CalendarKey = (typeof CALENDAR)[number]['key'];

export const PLACEMENT_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];

export const GOOSE_COLORS = [
  '#e5484d',
  '#3b82f6',
  '#22a06b',
  '#f59e0b',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#84552b',
];
