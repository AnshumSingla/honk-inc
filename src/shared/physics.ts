// Used by the server to move everyone, and by the phone to predict its own goose.

import { SOLIDS, WORLD } from './map.ts';
import type { Point } from './map.ts';

/** Moves a circle by (dx, dy), sliding along walls and furniture. Mutates p. */
export function moveCircle(p: Point, dx: number, dy: number, r: number): void {
  let x = Math.max(r, Math.min(WORLD.w - r, p.x + dx));
  let y = Math.max(r, Math.min(WORLD.h - r, p.y + dy));
  for (const s of SOLIDS) {
    const cx = Math.max(s.x, Math.min(x, s.x + s.w));
    const cy = Math.max(s.y, Math.min(y, s.y + s.h));
    const ox = x - cx;
    const oy = y - cy;
    const d2 = ox * ox + oy * oy;
    if (d2 >= r * r) continue;
    if (d2 > 1e-6) {
      const d = Math.sqrt(d2);
      x = cx + (ox / d) * r;
      y = cy + (oy / d) * r;
    } else {
      // The centre ended up inside: leave by the nearest side.
      // A side that leads out of the office is never an option.
      const left = s.x >= r ? x - s.x : Infinity;
      const right = s.x + s.w <= WORLD.w - r ? s.x + s.w - x : Infinity;
      const up = s.y >= r ? y - s.y : Infinity;
      const down = s.y + s.h <= WORLD.h - r ? s.y + s.h - y : Infinity;
      const least = Math.min(left, right, up, down);
      if (least === left) x = s.x - r;
      else if (least === right) x = s.x + s.w + r;
      else if (least === up) y = s.y - r;
      else y = s.y + s.h + r;
    }
  }
  p.x = x;
  p.y = y;
}
