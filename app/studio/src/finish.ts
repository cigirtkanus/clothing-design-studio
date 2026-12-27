// Garment finishes: washes and edge abrasion. The masks reuse app/material's seeded value noise (`noiseSampler`,
// sha256 lattice, same as the MAT-005/006 wash prototypes), so a seed always gives the same look on screen and in files.
import { noiseSampler, smooth } from "../../material/src/raster.ts";
import { pngDataUrl } from "./png.ts";

export const WASHES = [
  { id: "none", label: "Yok" },
  { id: "garmentDye", label: "Garment dye" },
  { id: "pigment", label: "Pigment boya" },
  { id: "enzyme", label: "Enzim (vintage)" },
  { id: "stone", label: "Taş yıkama" },
  { id: "acid", label: "Asit yıkama" },
] as const;
export type WashId = (typeof WASHES)[number]["id"];

export interface Finish {
  readonly wash: WashId;
  /** 0..1 */
  readonly intensity: number;
  readonly seed: number;
  /** edge abrasion 0..1 (0 = off) */
  readonly abrasion: number;
}
export const DEFAULT_FINISH: Finish = { wash: "none", intensity: 0.6, seed: 1, abrasion: 0 };
export const MAX_SEED = 9999;

/** How a wash is laid over the garment: tone colour, its strongest opacity, and the mask shape. */
export const WASH_LOOK: Record<Exclude<WashId, "none">, { tone: string; opacity: number }> = {
  garmentDye: { tone: "#000000", opacity: 0.28 },
  pigment: { tone: "#ffffff", opacity: 0.5 },
  enzyme: { tone: "#ffffff", opacity: 0.45 },
  stone: { tone: "#ffffff", opacity: 0.6 },
  acid: { tone: "#ffffff", opacity: 0.8 },
};

const step = (lo: number, hi: number, v: number) => smooth((v - lo) / (hi - lo));

/** Mask value 0..1 at a mm point for a wash kind. */
function washField(kind: Exclude<WashId, "none">, seed: number): (x: number, y: number) => number {
  const big = noiseSampler(seed, kind === "garmentDye" ? 80 : kind === "pigment" ? 46 : kind === "acid" ? 30 : 26);
  const fine = noiseSampler(seed + 7919, kind === "stone" ? 7 : kind === "acid" ? 10 : 12);
  switch (kind) {
    case "garmentDye": return (x, y) => step(0.25, 0.85, big(x, y));
    case "pigment": return (x, y) => step(0.3, 0.8, 0.65 * big(x, y) + 0.35 * fine(x, y));
    case "enzyme": return (x, y) => Math.pow(0.5 * big(x, y) + 0.5 * fine(x, y), 1.6);
    case "stone": return (x, y) => step(0.42, 0.85, 0.45 * big(x, y) + 0.55 * fine(x, y));
    case "acid": return (x, y) => {
      // bleached marbling: bright veins where the noise crosses its middle, plus bleached patches
      const n = 0.65 * big(x, y) + 0.35 * fine(x, y);
      return Math.min(1, 1 - step(0, 0.1, Math.abs(n - 0.5)) + 0.7 * step(0.56, 0.7, n));
    };
  }
}
const abrasionField = (seed: number) => { const n = noiseSampler(seed + 104729, 6); return (x: number, y: number) => step(0.35, 0.78, n(x, y)); };

export interface Mask { readonly href: string; readonly x: number; readonly y: number; readonly width: number; readonly height: number; /** mm per pixel */ readonly px: number }
const cache = new Map<string, Mask>();

/** Grayscale mask over a mm box (white = full effect), cached by its inputs. */
function rasterMask(key: string, box: readonly [number, number, number, number], mmPerPx: number, f: (x: number, y: number) => number): Mask {
  const hit = cache.get(key);
  if (hit) return hit;
  const [x0, y0, w, h] = box, cols = Math.ceil(w / mmPerPx), rows = Math.ceil(h / mmPerPx);
  const px = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) px[r * cols + c] = Math.round(255 * f(x0 + (c + 0.5) * mmPerPx, y0 + (r + 0.5) * mmPerPx));
  const m = { href: pngDataUrl(cols, rows, px), x: x0, y: y0, width: cols * mmPerPx, height: rows * mmPerPx, px: mmPerPx };
  if (cache.size > 24) cache.delete(cache.keys().next().value!);
  cache.set(key, m);
  return m;
}

export const washMask = (kind: Exclude<WashId, "none">, seed: number, box: readonly [number, number, number, number]) =>
  rasterMask(`w|${kind}|${seed}|${box.join(",")}`, box, 3, washField(kind, seed));
export const abrasionMask = (seed: number, box: readonly [number, number, number, number]) =>
  rasterMask(`a|${seed}|${box.join(",")}`, box, 3, abrasionField(seed));
