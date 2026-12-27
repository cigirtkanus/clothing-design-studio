import type { P } from "./geom.ts";

export type ViewId = "front" | "back";
export const VIEW_LABEL: Record<ViewId, string> = { front: "Ön", back: "Arka" };

export interface RegionDef {
  readonly id: string;
  readonly label: string;
  readonly defaultColor: string;
  /** Mirror twin (left ↔ right); colouring with "symmetric" on updates both. */
  readonly pair?: string;
  /** Accessory (cord, zip…): skipped by "apply to whole garment", has no fabric. */
  readonly trim?: boolean;
  /** Fabric of a new design (absent on trims). Regions sharing it form a "fabric group". */
  readonly defaultFabric?: string;
}

/** Shading drawn above a region fill and its fabric texture (never changes the colour value). */
export type Overlay = "shadow";

export type Shape =
  /** grain: fabric texture direction in degrees (sleeves follow their axis) */
  /** inside: seen through an opening (inside of the back through a neckline); prints never land on it */
  | { readonly kind: "fill"; readonly region: string; readonly d: string; readonly overlay?: Overlay; readonly grain?: number; readonly inside?: boolean }
  | { readonly kind: "cord"; readonly region: string; readonly d: string; readonly width: number };

export interface Detail {
  readonly d: string;
  /** stitch: visible topstitch (type/thread from the stitch trim); seam: plain seam line; metal: hardware finish;
   *  tip: plastic cord tip; teeth: zipper teeth along the line; thread: embroidered eyelet ring */
  readonly style: "stitch" | "seam" | "metal" | "tip" | "teeth" | "thread";
  readonly transform?: string;
  /** second needle line of a double-needle stitch (transform applied on top of `transform`) */
  readonly twin?: string;
}

/** One-click print position (graphic centre, mm in the view frame). */
export interface Preset {
  readonly id: string;
  readonly label: string;
  readonly region: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly rotation: number;
}

export interface ViewDef {
  readonly viewBox: readonly [number, number, number, number];
  /** Paint order: later shapes cover earlier ones. */
  readonly shapes: readonly Shape[];
  readonly details: readonly Detail[];
  /** A point (mm) inside each visible region where that region is topmost: used by tests and E2E clicks. */
  readonly probes: Readonly<Record<string, P>>;
  readonly presets: readonly Preset[];
}

export interface StyleOption {
  readonly id: string;
  readonly label: string;
  readonly choices: readonly { readonly id: string; readonly label: string }[];
  readonly default: string;
}

export interface BuildInput {
  readonly style: Readonly<Record<string, string>>;
  readonly trims: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/** Point of measure: value at the base size (M) read from the flat's own geometry, grade per size step, tolerance (mm). */
export interface PomDef {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  /** how to measure */
  readonly how: string;
  readonly base: number;
  readonly grade: number;
  readonly tol: number;
  /** where the measurement is drawn on the front flat (mm) */
  readonly line?: readonly [P, P];
  /** where along the line its code label sits (0..1, default 0.5) */
  readonly at?: number;
}

/** What a template builds for a style: its views plus the measurements the drawing implies. */
export interface Built {
  readonly front: ViewDef;
  readonly back: ViewDef;
  readonly poms: readonly PomDef[];
}

export interface Template {
  readonly id: string;
  readonly name: string;
  readonly regions: readonly RegionDef[];
  /** Style variants (closure, pocket, fit…): they change the drawing, not the data of regions. */
  readonly options: readonly StyleOption[];
  /** Views for a style + trim set (pure; callers memoise through `viewsOf`). */
  readonly build: (input: BuildInput) => Built;
}
