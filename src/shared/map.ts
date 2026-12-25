// The one office. Coordinates are on the ground plane; the client tilts them.

import type { ItemKind } from './constants.ts';

export const WORLD = { w: 1600, h: 1200 };

export interface Point {
  x: number;
  y: number;
}
export interface Rect extends Point {
  w: number;
  h: number;
}
export type SolidKind =
  | 'wall'
  | 'desk'
  | 'table'
  | 'counter'
  | 'fridge'
  | 'printer'
  | 'sofa'
  | 'plant'
  | 'screen';
export interface Solid extends Rect {
  kind: SolidKind;
  height: number;
}

const wall = (x: number, y: number, w: number, h: number): Solid => ({
  x,
  y,
  w,
  h,
  kind: 'wall',
  height: 46,
});
const thing = (kind: SolidKind, x: number, y: number, w: number, h: number, height: number): Solid => ({
  x,
  y,
  w,
  h,
  kind,
  height,
});

const PLANTS: Solid[] = [
  thing('plant', 560, 0, 40, 40, 44),
  thing('plant', 1080, 0, 40, 40, 44),
  thing('plant', 0, 470, 40, 40, 44),
  thing('plant', 1050, 730, 40, 40, 44),
  thing('plant', 1080, 1160, 40, 40, 44),
  thing('plant', 580, 1160, 40, 40, 44),
];
const PRINTER = thing('printer', 700, 0, 90, 60, 40);
const SOFA = thing('sofa', 330, 1060, 170, 60, 26);

export const SOLIDS: Solid[] = [
  // Meeting room (top left), doors to the right and below
  wall(540, 0, 20, 250),
  wall(540, 360, 20, 70),
  wall(0, 410, 220, 20),
  wall(340, 410, 220, 20),
  // Manager's cabin (top right), doors to the left and below
  wall(1120, 0, 20, 230),
  wall(1120, 350, 20, 70),
  wall(1140, 400, 160, 20),
  wall(1420, 400, 180, 20),
  // Pantry (bottom right), doors above and to the left
  wall(1120, 800, 160, 20),
  wall(1420, 800, 180, 20),
  wall(1120, 820, 20, 80),
  wall(1120, 1030, 20, 170),
  // Furniture
  thing('screen', 180, 0, 200, 16, 70),
  thing('table', 150, 165, 260, 100, 26),
  thing('desk', 1300, 150, 180, 80, 30),
  thing('desk', 380, 560, 150, 70, 30),
  thing('desk', 640, 560, 150, 70, 30),
  thing('desk', 900, 560, 150, 70, 30),
  thing('desk', 380, 800, 150, 70, 30),
  thing('desk', 640, 800, 150, 70, 30),
  thing('desk', 900, 800, 150, 70, 30),
  thing('counter', 1200, 1140, 300, 60, 34),
  thing('fridge', 1540, 850, 60, 90, 80),
  thing('table', 1300, 930, 110, 80, 26),
  PRINTER,
  SOFA,
  ...PLANTS,
];

export const WALLS = SOLIDS.filter((s) => s.kind === 'wall');
export const MEETING_ROOM: Rect = { x: 0, y: 0, w: 540, h: 410 };
export const CABIN: Rect = { x: 1140, y: 0, w: 460, h: 400 };
export const PANTRY: Rect = { x: 1140, y: 820, w: 460, h: 380 };
export const RECEPTION: Rect = { x: 690, y: 1050, w: 300, h: 150 };

export const NESTS = [
  { x: 110, y: 1110, r: 70 },
  { x: 900, y: 80, r: 70 },
];

export const HIDE_SPOTS: Solid[] = [...PLANTS, PRINTER, SOFA];
export const HIDE_REACH = 36;

export const SPAWNS: Point[] = [
  { x: 720, y: 1100 },
  { x: 780, y: 1100 },
  { x: 840, y: 1100 },
  { x: 900, y: 1100 },
  { x: 720, y: 1160 },
  { x: 780, y: 1160 },
  { x: 840, y: 1160 },
  { x: 900, y: 1160 },
];

export interface ItemHome extends Point {
  kind: ItemKind;
  /** Only on the floor during the lunch rush. */
  rushOnly?: boolean;
}
export const ITEM_HOMES: ItemHome[] = [
  { kind: 'laptop', x: 1390, y: 218 },
  { kind: 'keyboard', x: 455, y: 618 },
  { kind: 'keyboard', x: 715, y: 618 },
  { kind: 'keyboard', x: 455, y: 858 },
  { kind: 'keyboard', x: 975, y: 858 },
  { kind: 'documents', x: 975, y: 618 },
  { kind: 'documents', x: 715, y: 858 },
  { kind: 'documents', x: 280, y: 252 },
  { kind: 'lunch', x: 1260, y: 1148 },
  { kind: 'lunch', x: 1440, y: 1148 },
  { kind: 'lunch', x: 1355, y: 1000 },
  { kind: 'lunch', x: 455, y: 565, rushOnly: true },
  { kind: 'lunch', x: 715, y: 565, rushOnly: true },
  { kind: 'lunch', x: 975, y: 805, rushOnly: true },
];

export const MANAGER_HOME: Point = { x: 1390, y: 100 };
export const COFFEE_SPOT: Point = { x: 1240, y: 960 };
export const PRESENTER_SPOT: Point = { x: 280, y: 90 };
export const ADMIN_PATROL: Point[] = [
  { x: 300, y: 720 },
  { x: 840, y: 720 },
  { x: 840, y: 320 },
  { x: 840, y: 960 },
  { x: 300, y: 960 },
  { x: 300, y: 500 },
];

export const SECURITY_PATROL: Point[] = [
  { x: 1060, y: 520 },
  { x: 1060, y: 980 },
  { x: 600, y: 1000 },
  { x: 600, y: 320 },
  { x: 900, y: 260 },
];

export const inRect = (p: Point, r: Rect): boolean =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export const distToRect = (p: Point, r: Rect): number =>
  Math.hypot(p.x - Math.max(r.x, Math.min(p.x, r.x + r.w)), p.y - Math.max(r.y, Math.min(p.y, r.y + r.h)));
