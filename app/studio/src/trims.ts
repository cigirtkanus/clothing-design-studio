// Trim (accessory) library: specs that go to the tech pack, and that the drawing shows where they are visible.
// A trim applies only when the garment style has it (a zipper needs a zip closure, cord trims need a drawcord).
export type Style = Readonly<Record<string, string>>;
export type Trims = Readonly<Record<string, Readonly<Record<string, string>>>>;

export interface TrimField {
  readonly id: string;
  readonly label: string;
  /** "color" fields hold "#rrggbb" or "tonal" (thread matched to the fabric) */
  readonly kind: "choice" | "color";
  readonly choices?: readonly { readonly id: string; readonly label: string }[];
  readonly default: string;
}
export interface TrimDef {
  readonly id: string;
  readonly label: string;
  readonly fields: readonly TrimField[];
  readonly applies: (style: Style) => boolean;
}

const always = () => true;
const withCord = (s: Style) => s.drawcord === "yes";

export const FINISHES = [
  { id: "nickel", label: "Nikel (gümüş)", hex: "#c3c6ca" },
  { id: "gunmetal", label: "Füme (gunmetal)", hex: "#5b5e63" },
  { id: "brass", label: "Pirinç (altın)", hex: "#c4a55c" },
  { id: "black", label: "Siyah mat", hex: "#2b2b2d" },
] as const;
export const finishHex = (id: string) => FINISHES.find((f) => f.id === id)?.hex ?? FINISHES[0].hex;

export const TRIMS: readonly TrimDef[] = [
  { id: "hardware", label: "Metal aksesuar", applies: (s) => withCord(s) || s.closure === "fullZip", fields: [
    { id: "finish", label: "Kaplama", kind: "choice", default: "nickel", choices: FINISHES.map(({ id, label }) => ({ id, label })) },
  ] },
  { id: "zipper", label: "Fermuar", applies: (s) => s.closure === "fullZip", fields: [
    { id: "type", label: "Tip", kind: "choice", default: "coil", choices: [{ id: "coil", label: "Spiral (naylon)" }, { id: "metal", label: "Metal dişli" }, { id: "molded", label: "Plastik dişli (vislon)" }] },
    { id: "size", label: "Numara", kind: "choice", default: "5", choices: [{ id: "3", label: "No. 3" }, { id: "5", label: "No. 5" }, { id: "8", label: "No. 8" }] },
  ] },
  { id: "drawcord", label: "Kapüşon ipi", applies: withCord, fields: [
    { id: "shape", label: "Şekil", kind: "choice", default: "round", choices: [{ id: "round", label: "Yuvarlak örme" }, { id: "flat", label: "Yassı" }] },
    { id: "tip", label: "Uç", kind: "choice", default: "metal", choices: [{ id: "metal", label: "Metal uç" }, { id: "plastic", label: "Plastik uç" }, { id: "knot", label: "Düğüm" }] },
  ] },
  { id: "eyelet", label: "Kuşgözü", applies: withCord, fields: [
    { id: "type", label: "Tip", kind: "choice", default: "metal", choices: [{ id: "metal", label: "Metal kuşgözü" }, { id: "stitched", label: "Nakış ilik" }] },
  ] },
  { id: "stitch", label: "Dikiş", applies: always, fields: [
    { id: "type", label: "Görünür dikiş", kind: "choice", default: "single", choices: [{ id: "single", label: "Tek iğne" }, { id: "double", label: "Çift iğne" }, { id: "flatlock", label: "Flatlock" }] },
    { id: "thread", label: "İplik rengi", kind: "color", default: "tonal" },
  ] },
  { id: "mainLabel", label: "Ana etiket", applies: always, fields: [
    { id: "type", label: "Tip", kind: "choice", default: "woven", choices: [{ id: "woven", label: "Dokuma (ense)" }, { id: "printed", label: "Baskı (etiketsiz)" }, { id: "none", label: "Yok" }] },
  ] },
];
export const trimOf = (id: string) => TRIMS.find((t) => t.id === id);

export function defaultTrims(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const t of TRIMS) { out[t.id] = {}; for (const f of t.fields) out[t.id][f.id] = f.default; }
  return out;
}

/** Is `value` allowed in this field? */
export function validTrimValue(f: TrimField, value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (f.kind === "color") return value === "tonal" || /^#[0-9a-f]{6}$/.test(value);
  return !!f.choices?.some((c) => c.id === value);
}
