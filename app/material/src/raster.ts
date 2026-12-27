import { sha256Hex } from "./sha256.ts";

/** Pixels per millimetre of every mask raster (same as the MAT-005/006 prototypes). */
export const PIXELS_PER_MM = 2;

/** Raster window in mm: pixel (col,row) covers [left+col/2, left+(col+1)/2) and is sampled at its centre. */
export interface Grid { readonly left: number; readonly top: number; readonly width: number; readonly height: number }
export const makeGrid = (left: number, top: number, width: number, height: number): Grid => ({ left, top, width, height });
export const gridPoint = (g: Grid, col: number, row: number): [number, number] => [g.left + (col + 0.5) / PIXELS_PER_MM, g.top + (row + 0.5) / PIXELS_PER_MM];
const range = (lo: number, hi: number, origin: number, count: number): [number, number] => [Math.max(0, Math.floor((lo - origin) * PIXELS_PER_MM)), Math.min(count, Math.ceil((hi - origin) * PIXELS_PER_MM))];
export const gridColumns = (g: Grid, lo: number, hi: number) => range(lo, hi, g.left, g.width);
export const gridRows = (g: Grid, lo: number, hi: number) => range(lo, hi, g.top, g.height);

export const smooth = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
/** Python's round(): halves go to the even neighbour (keeps masks byte-identical with the reference). */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x), d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

/** Seeded value noise on a mm lattice; lattice values come from sha256("seed:i:j"), so a seed always gives the same mask. */
export function noiseSampler(seed: number, scaleMm: number): (x: number, y: number) => number {
  const cache = new Map<string, number>();
  const lattice = (i: number, j: number) => {
    const key = `${i}:${j}`;
    let v = cache.get(key);
    if (v === undefined) { v = parseInt(sha256Hex(`${seed}:${i}:${j}`).slice(0, 8), 16) / 0xffffffff; cache.set(key, v); }
    return v;
  };
  return (x, y) => {
    const fx = x / scaleMm, fy = y / scaleMm, i = Math.floor(fx), j = Math.floor(fy), u = smooth(fx - i), v = smooth(fy - j);
    const upper = (1 - u) * lattice(i, j) + u * lattice(i + 1, j), lower = (1 - u) * lattice(i, j + 1) + u * lattice(i + 1, j + 1);
    return (1 - v) * upper + v * lower;
  };
}
export const alphaAt = (support: number, noise: number, intensity: number) => roundHalfEven(255 * support * intensity * (0.35 + 0.65 * noise));
