// How a crowd is split into offices. Pure functions, no state.

import { MAX_OFFICE } from '../shared/constants.ts';

export const ROUNDS = 3;

/** As few offices as possible, sizes differing by at most one. */
export function officeSizes(n: number): number[] {
  if (n <= 0) return [];
  const count = Math.ceil(n / MAX_OFFICE);
  const base = Math.floor(n / count);
  return Array.from({ length: count }, (_, i) => base + (i < n % count ? 1 : 0));
}

export function splitRandom<T>(ids: T[], rng: () => number = Math.random): T[][] {
  const list = [...ids];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  let at = 0;
  return officeSizes(list.length).map((size) => list.slice(at, (at += size)));
}

/**
 * Deals ranked players back and forth across offices, so every office gets a
 * similar mix. That keeps placement points comparable between offices.
 */
export function splitSnake<T>(ranked: T[]): T[][] {
  const sizes = officeSizes(ranked.length);
  const offices: T[][] = sizes.map(() => []);
  let next = 0;
  for (let lap = 0; next < ranked.length; lap++) {
    for (let k = 0; k < offices.length && next < ranked.length; k++) {
      const office = lap % 2 === 0 ? k : offices.length - 1 - k;
      if (offices[office].length < sizes[office]) offices[office].push(ranked[next++]);
    }
  }
  return offices;
}

/** A full office of 8, but never so many that the rest are left playing alone. */
export function finalistCount(n: number): number {
  return n >= MAX_OFFICE + 4 ? MAX_OFFICE : Math.ceil(n / 2);
}

/** The first office is the final. Everyone else plays at the same time. */
export function splitFinal<T>(ranked: T[]): T[][] {
  if (ranked.length <= MAX_OFFICE) return ranked.length ? [[...ranked]] : [];
  const top = finalistCount(ranked.length);
  const rest = ranked.slice(top);
  let at = 0;
  return [ranked.slice(0, top), ...officeSizes(rest.length).map((size) => rest.slice(at, (at += size)))];
}
