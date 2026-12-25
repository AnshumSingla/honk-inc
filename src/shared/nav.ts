// Grid path finding, so the humans walk through doors instead of into walls,
// and so the phone can show you the way there.

import { HUMAN_RADIUS } from './constants.ts';
import { distToRect, SOLIDS, WORLD } from './map.ts';
import type { Point } from './map.ts';

const CELL = 40;
const COLS = Math.ceil(WORLD.w / CELL);
const ROWS = Math.ceil(WORLD.h / CELL);

const centre = (i: number): Point => ({ x: (i % COLS) * CELL + CELL / 2, y: Math.floor(i / COLS) * CELL + CELL / 2 });

const blocked: boolean[] = Array.from({ length: COLS * ROWS }, (_, i) =>
  SOLIDS.some((s) => distToRect(centre(i), s) < HUMAN_RADIUS - 2),
);

function nearestOpen(p: Point): number {
  const col = Math.max(0, Math.min(COLS - 1, Math.floor(p.x / CELL)));
  const row = Math.max(0, Math.min(ROWS - 1, Math.floor(p.y / CELL)));
  for (let ring = 0; ring < 6; ring++) {
    let best = -1;
    let bestD = Infinity;
    for (let r = row - ring; r <= row + ring; r++) {
      for (let c = col - ring; c <= col + ring; c++) {
        if (r < 0 || c < 0 || r >= ROWS || c >= COLS) continue;
        const i = r * COLS + c;
        if (blocked[i]) continue;
        const q = centre(i);
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    if (best >= 0) return best;
  }
  return row * COLS + col;
}

/** Breadth-first path from a to b as a list of waypoints ending at b. */
export function findPath(a: Point, b: Point): Point[] {
  const start = nearestOpen(a);
  const goal = nearestOpen(b);
  if (start === goal) return [{ x: b.x, y: b.y }];
  const from = new Int32Array(COLS * ROWS).fill(-1);
  from[start] = start;
  const queue = [start];
  for (let head = 0; head < queue.length && from[goal] === -1; head++) {
    const cur = queue[head];
    const c = cur % COLS;
    const r = Math.floor(cur / COLS);
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nc = c + dc;
      const nr = r + dr;
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
      const next = nr * COLS + nc;
      if (from[next] !== -1 || blocked[next]) continue;
      // No cutting across the corner of a wall.
      if (dc && dr && (blocked[r * COLS + nc] || blocked[nr * COLS + c])) continue;
      from[next] = cur;
      queue.push(next);
    }
  }
  if (from[goal] === -1) return [{ x: b.x, y: b.y }];
  const path: Point[] = [{ x: b.x, y: b.y }];
  for (let i = from[goal]; i !== start; i = from[i]) path.push(centre(i));
  return path.reverse();
}
