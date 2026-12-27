// Graphics (image / text) placed on a garment view, in the view's millimetre frame:
// x = distance from the centre line (+ = viewer's right), y = distance below the high point of shoulder.
import type { ViewId } from "./templates/index.ts";

export const TECHNIQUES = [
  { id: "screen", label: "Serigrafi" },
  { id: "dtg", label: "DTG (dijital)" },
  { id: "embroidery", label: "Nakış" },
  { id: "patch", label: "Arma / patch" },
  { id: "puff", label: "Puff baskı" },
  { id: "transfer", label: "Transfer" },
] as const;
export type Technique = (typeof TECHNIQUES)[number]["id"];

/** System font stacks only (nothing is embedded or redistributed); production files convert text to outlines (S5). */
export const FONTS = [
  { id: "sans", label: "Grotesk", family: "'Helvetica Neue', Helvetica, Arial, sans-serif", weight: 700 },
  { id: "condensed", label: "Dar kalın", family: "Impact, 'Arial Narrow', 'Helvetica Neue', sans-serif", weight: 400 },
  { id: "serif", label: "Serif", family: "Georgia, 'Times New Roman', serif", weight: 700 },
  { id: "mono", label: "Mono", family: "'Courier New', Courier, monospace", weight: 700 },
] as const;
export type FontId = (typeof FONTS)[number]["id"];
export const fontOf = (id: FontId) => FONTS.find((f) => f.id === id)!;

export const MIN_MM = 5, MAX_MM = 1500, MAX_GAP_MM = 500;

export interface GraphicBase {
  readonly id: string;
  readonly name: string;
  readonly view: ViewId;
  /** Host region: the graphic is clipped to it (prints cannot leave the garment piece). */
  readonly region: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  /** height / width */
  readonly aspect: number;
  readonly rotation: number;
  readonly hidden: boolean;
  readonly locked: boolean;
  readonly technique: Technique;
  /** Tile the whole host region; gap between tiles in mm. */
  readonly repeat: null | { readonly gap: number };
}
export interface ImageGraphic extends GraphicBase { readonly kind: "image"; readonly asset: string }
export interface TextGraphic extends GraphicBase { readonly kind: "text"; readonly text: string; readonly font: FontId; readonly color: string }
export type Graphic = ImageGraphic | TextGraphic;

/** Fields a command may change. Text fields are only valid on text graphics. */
export type GraphicPatch = Partial<Omit<GraphicBase, "id">> & Partial<Pick<TextGraphic, "text" | "font" | "color">>;
export const MAX_TEXT = 120;

export interface Asset {
  readonly id: string;
  readonly name: string;
  readonly mime: "image/png" | "image/jpeg" | "image/svg+xml";
  /** data: URL (embedded so a saved file is self-contained). */
  readonly data: string;
  readonly px: readonly [number, number];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
export const clampMm = (n: number) => r2(Math.min(MAX_MM, Math.max(MIN_MM, n)));
/** Normalize to (-180, 180]. */
export function normAngle(a: number): number {
  let d = ((a % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return r2(d);
}

export function nextGraphicId(existing: readonly { id: string }[]): string {
  let n = 0;
  for (const g of existing) { const m = /^g-(\d+)$/.exec(g.id); if (m) n = Math.max(n, Number(m[1])); }
  return `g-${n + 1}`;
}

/** Corners of the graphic's box in view mm (for hit tests, measurements and handles). */
export function corners(g: Pick<Graphic, "x" | "y" | "width" | "aspect" | "rotation">): [number, number][] {
  const w = g.width / 2, h = (g.width * g.aspect) / 2, t = (g.rotation * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return ([[-w, -h], [w, -h], [w, h], [-w, h]] as const).map(([a, b]) => [r2(g.x + a * c - b * s), r2(g.y + a * s + b * c)]);
}
