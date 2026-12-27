// Studio design document (draft of schema v0.2 `design` section, D-026).
// S1 keeps it inside app/studio; it moves into app/core schema + migration once S2/S3 settle the layer model.
import { defaultStyle, getTemplate, viewsOf, type PomDef, type TemplateId, type ViewId } from "./templates/index.ts";
import { MAX_GAP_MM, MAX_TEXT, clampMm, normAngle, type Asset, type Graphic, type GraphicPatch } from "./graphics.ts";
import { MAX_COMPOSITION, MAX_GSM, MIN_GSM, fabricOf } from "./fabrics.ts";
import { defaultTrims, trimOf, validTrimValue, type Style, type Trims } from "./trims.ts";
import { DEFAULT_FINISH, MAX_SEED, WASHES, type Finish } from "./finish.ts";

export const FORMAT = "fds-studio";
export const SCHEMA_VERSION = "0.2.0-draft.5";

/** Trim regions carry only a colour; garment pieces also carry their fabric spec. */
export interface RegionStyle {
  readonly color: string;
  readonly fabric?: string;
  /** g/m² */
  readonly gsm?: number;
  readonly composition?: string;
}
/** A named colour set. Keys: `region:<id>`, `thread`, `text:<graphic id>`; values "#rrggbb" ("tonal" for thread). */
export interface Colorway { readonly id: string; readonly name: string; readonly colors: Readonly<Record<string, string>> }
/** Numbered callout on a view (mm in the view frame). */
export interface Note { readonly id: string; readonly view: ViewId; readonly x: number; readonly y: number; readonly text: string }
export const MAX_NOTE = 300, MAX_NAME = 40, MAX_META = 60;

/** Tech pack header fields. */
export interface Meta { readonly name: string; readonly styleNo: string; readonly season: string; readonly brand: string }
export const META_FIELDS: readonly { id: keyof Meta; label: string; placeholder: string }[] = [
  { id: "name", label: "Model adı", placeholder: "Ör. Basic Hoodie" },
  { id: "styleNo", label: "Model no", placeholder: "Ör. HD-001" },
  { id: "season", label: "Sezon", placeholder: "Ör. SS27" },
  { id: "brand", label: "Marka", placeholder: "Marka adı" },
];
/** User edits to the measurement table: base (size M) value and grade per size step, mm. Absent = from the drawing. */
export interface PomEdits { readonly base: Readonly<Record<string, number>>; readonly grade: Readonly<Record<string, number>> }
export const SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export const BASE_SIZE = 2;
export const MAX_POM_MM = 3000;

export interface StudioDesign {
  readonly template: TemplateId;
  /** template style options (closure, pocket, fit…) */
  readonly style: Style;
  readonly regions: Readonly<Record<string, RegionStyle>>;
  readonly trims: Trims;
  readonly finish: Finish;
  /** Paint order: later entries are drawn on top (within their host region). */
  readonly graphics: readonly Graphic[];
  readonly assets: Readonly<Record<string, Asset>>;
  /** The active colorway's colours are the document itself; its stored `colors` may be stale (see `colorwaysOut`). */
  readonly colorways: readonly Colorway[];
  readonly activeColorway: string;
  readonly notes: readonly Note[];
  readonly meta: Meta;
  readonly pom: PomEdits;
}
export interface StudioDocument {
  readonly format: typeof FORMAT;
  readonly schemaVersion: typeof SCHEMA_VERSION;
  readonly design: StudioDesign;
}

const HEX6 = /^#[0-9a-f]{6}$/;
/** Accepts "#abc", "abc", "#AABBCC", "aabbcc"; returns lowercase "#aabbcc" or null. */
export function normalizeHex(input: string): string | null {
  let s = input.trim().toLowerCase();
  if (!s.startsWith("#")) s = "#" + s;
  if (/^#[0-9a-f]{3}$/.test(s)) s = "#" + [...s.slice(1)].map((c) => c + c).join("");
  return HEX6.test(s) ? s : null;
}
export const isHex = (s: unknown): s is string => typeof s === "string" && HEX6.test(s);

/** Default style of a region of the template (fabric spec from the library). */
export function defaultRegion(template: TemplateId, id: string): RegionStyle {
  const r = getTemplate(template).regions.find((x) => x.id === id);
  if (!r) throw new Error(`unknown region ${id}`);
  const f = r.defaultFabric ? fabricOf(r.defaultFabric) : undefined;
  return f ? { color: r.defaultColor, fabric: f.id, gsm: f.gsm, composition: f.composition } : { color: r.defaultColor };
}

export function newDocument(template: TemplateId = "hoodie"): StudioDocument {
  const t = getTemplate(template);
  const regions: Record<string, RegionStyle> = {};
  for (const r of t.regions) regions[r.id] = defaultRegion(template, r.id);
  const doc: StudioDocument = {
    format: FORMAT, schemaVersion: SCHEMA_VERSION,
    design: {
      template, style: defaultStyle(t), regions, trims: defaultTrims(), finish: DEFAULT_FINISH, graphics: [], assets: {}, colorways: [], activeColorway: "c-1", notes: [],
      meta: { name: "", styleNo: "", season: "", brand: "" }, pom: { base: {}, grade: {} },
    },
  };
  return { ...doc, design: { ...doc.design, colorways: [{ id: "c-1", name: "Renk 1", colors: paletteOf(doc) }] } };
}

/**
 * Same design on another product: pieces with the same id keep colour + fabric, new pieces take the body colour,
 * shared style options (fit, flag label…) carry over, prints stay on pieces that exist, colorways are mapped the same
 * way. Measurement edits belong to the old product and are dropped. One undo step.
 */
export function switchTemplate(doc: StudioDocument, id: TemplateId): StudioDocument {
  const d = doc.design;
  if (id === d.template) return doc;
  const fresh = newDocument(id), t = getTemplate(id), ids = new Set(t.regions.map((r) => r.id));
  const style: Record<string, string> = { ...fresh.design.style };
  for (const o of t.options) { const v = d.style[o.id]; if (v && o.choices.some((c) => c.id === v)) style[o.id] = v; }
  const bodyColor = (colors: Readonly<Record<string, string>>) => colors["region:body"];
  const mapColors = (colors: Readonly<Record<string, string>>, graphics: readonly Graphic[]) => {
    const out: Record<string, string> = {};
    for (const r of t.regions) out[`region:${r.id}`] = colors[`region:${r.id}`] ?? (r.trim ? r.defaultColor : bodyColor(colors) ?? r.defaultColor);
    out.thread = colors.thread ?? d.trims.stitch.thread;
    for (const g of graphics) if (g.kind === "text") out[`text:${g.id}`] = colors[`text:${g.id}`] ?? g.color;
    return out;
  };
  const regions: Record<string, RegionStyle> = {};
  for (const r of t.regions) {
    const old = d.regions[r.id];
    regions[r.id] = old && (!!old.fabric === !!r.defaultFabric) ? old : fresh.design.regions[r.id];
  }
  const graphics = d.graphics.filter((g) => ids.has(g.region));
  const used = new Set(graphics.flatMap((g) => (g.kind === "image" ? [g.asset] : [])));
  const assets = Object.fromEntries(Object.entries(d.assets).filter(([k]) => used.has(k)));
  const colorways = colorwaysOut(doc).map((c) => ({ ...c, colors: mapColors(c.colors, graphics) }));
  const next: StudioDocument = { ...doc, design: { ...d, template: id, style, regions, graphics, assets, colorways, pom: { base: {}, grade: {} } } };
  return applyPalette(next, colorways.find((c) => c.id === d.activeColorway)!.colors);
}

const withRegions = (doc: StudioDocument, ids: readonly string[], f: (r: RegionStyle) => RegionStyle): StudioDocument => {
  const regions = { ...doc.design.regions };
  for (const id of ids) {
    if (!(id in regions)) throw new Error(`unknown region ${id}`);
    regions[id] = f(regions[id]);
  }
  return { ...doc, design: { ...doc.design, regions } };
};

/** Pure command: set the colour of the given regions. Unknown region ids or a bad colour throw (programming error). */
export function setRegionColor(doc: StudioDocument, ids: readonly string[], color: string): StudioDocument {
  const c = normalizeHex(color);
  if (!c) throw new Error(`bad colour ${color}`);
  return withRegions(doc, ids, (r) => ({ ...r, color: c }));
}

/** Change the fabric of garment pieces; weight and content reset to the library defaults of the new fabric. */
export function setRegionFabric(doc: StudioDocument, ids: readonly string[], fabric: string): StudioDocument {
  const f = fabricOf(fabric);
  if (!f) throw new Error(`unknown fabric ${fabric}`);
  return withRegions(doc, ids, (r) => {
    if (r.fabric === undefined) throw new Error("trim regions have no fabric");
    return { color: r.color, fabric: f.id, gsm: f.gsm, composition: f.composition };
  });
}

/** Give other pieces the full fabric spec (fabric, weight, content) of `from`. */
export function copyFabric(doc: StudioDocument, from: string, ids: readonly string[]): StudioDocument {
  const src = doc.design.regions[from];
  if (!src?.fabric) throw new Error(`no fabric on ${from}`);
  return withRegions(doc, ids, (r) => {
    if (r.fabric === undefined) throw new Error("trim regions have no fabric");
    return { color: r.color, fabric: src.fabric, gsm: src.gsm, composition: src.composition };
  });
}

/** Edit weight / content of garment pieces (user input: weight clamped, content trimmed). */
export function setRegionSpec(doc: StudioDocument, ids: readonly string[], spec: { gsm?: number; composition?: string }): StudioDocument {
  return withRegions(doc, ids, (r) => {
    if (r.fabric === undefined) throw new Error("trim regions have no fabric");
    return {
      ...r,
      ...(spec.gsm !== undefined ? { gsm: Math.round(Math.min(MAX_GSM, Math.max(MIN_GSM, spec.gsm))) } : {}),
      ...(spec.composition !== undefined ? { composition: spec.composition.trim().slice(0, MAX_COMPOSITION) } : {}),
    };
  });
}

/** Pieces that share the region's default fabric (e.g. body, hood, sleeves, pocket), for "apply to the group". */
export function fabricGroup(template: TemplateId, id: string): string[] {
  const t = getTemplate(template), r = t.regions.find((x) => x.id === id);
  if (!r?.defaultFabric) return [];
  return t.regions.filter((x) => x.defaultFabric === r.defaultFabric).map((x) => x.id);
}

export function setStyle(doc: StudioDocument, option: string, choice: string): StudioDocument {
  const o = getTemplate(doc.design.template).options.find((x) => x.id === option);
  if (!o || !o.choices.some((c) => c.id === choice)) throw new Error(`bad style ${option}=${choice}`);
  if (doc.design.style[option] === choice) return doc;
  return { ...doc, design: { ...doc.design, style: { ...doc.design.style, [option]: choice } } };
}

export function setTrim(doc: StudioDocument, trim: string, field: string, value: string): StudioDocument {
  const f = trimOf(trim)?.fields.find((x) => x.id === field);
  if (!f || !validTrimValue(f, value)) throw new Error(`bad trim ${trim}.${field}=${value}`);
  return { ...doc, design: { ...doc.design, trims: { ...doc.design.trims, [trim]: { ...doc.design.trims[trim], [field]: value } } } };
}

const clamp01 = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
export function setFinish(doc: StudioDocument, patch: Partial<Finish>): StudioDocument {
  if (patch.wash !== undefined && !WASHES.some((w) => w.id === patch.wash)) throw new Error(`bad wash ${patch.wash}`);
  const cur = doc.design.finish;
  const next: Finish = {
    wash: patch.wash ?? cur.wash,
    intensity: patch.intensity !== undefined ? clamp01(patch.intensity) : cur.intensity,
    seed: patch.seed !== undefined ? Math.round(Math.min(MAX_SEED, Math.max(0, patch.seed))) : cur.seed,
    abrasion: patch.abrasion !== undefined ? clamp01(patch.abrasion) : cur.abrasion,
  };
  return { ...doc, design: { ...doc.design, finish: next } };
}

/** The ids a colour change touches: the region itself, plus its mirror twin when `symmetric` is on. */
export function linkedRegions(template: TemplateId, id: string, symmetric: boolean): string[] {
  const r = getTemplate(template).regions.find((x) => x.id === id);
  if (!r) throw new Error(`unknown region ${id}`);
  return symmetric && r.pair ? [id, r.pair] : [id];
}

// ---- graphics commands (pure; programming errors throw, user input is clamped) ----
const withGraphics = (doc: StudioDocument, graphics: readonly Graphic[], assets = doc.design.assets): StudioDocument => {
  // drop assets no graphic references any more (keeps saved files small; undo still has them in history)
  const used = new Set(graphics.flatMap((g) => (g.kind === "image" ? [g.asset] : [])));
  const kept: Record<string, Asset> = {};
  for (const [k, v] of Object.entries(assets)) if (used.has(k)) kept[k] = v;
  return { ...doc, design: { ...doc.design, graphics, assets: kept } };
};
const indexOf = (doc: StudioDocument, id: string) => {
  const i = doc.design.graphics.findIndex((g) => g.id === id);
  if (i < 0) throw new Error(`unknown graphic ${id}`);
  return i;
};
function sanitize(g: Graphic): Graphic {
  return {
    ...g,
    width: clampMm(g.width),
    rotation: normAngle(g.rotation),
    x: Math.round(g.x * 100) / 100,
    y: Math.round(g.y * 100) / 100,
    repeat: g.repeat ? { gap: Math.min(MAX_GAP_MM, Math.max(0, Math.round(g.repeat.gap * 100) / 100)) } : null,
  };
}

export function addGraphic(doc: StudioDocument, g: Graphic, asset?: Asset): StudioDocument {
  if (doc.design.graphics.some((x) => x.id === g.id)) throw new Error(`duplicate graphic ${g.id}`);
  if (!(g.region in doc.design.regions)) throw new Error(`unknown region ${g.region}`);
  const assets = asset ? { ...doc.design.assets, [asset.id]: asset } : doc.design.assets;
  if (g.kind === "image" && !(g.asset in assets)) throw new Error(`missing asset ${g.asset}`);
  return withGraphics(doc, [...doc.design.graphics, sanitize(g)], assets);
}

export function updateGraphic(doc: StudioDocument, id: string, patch: GraphicPatch): StudioDocument {
  const i = indexOf(doc, id);
  const cur = doc.design.graphics[i];
  if (patch.region !== undefined && !(patch.region in doc.design.regions)) throw new Error(`unknown region ${patch.region}`);
  if (cur.kind === "image" && (patch.text !== undefined || patch.font !== undefined || patch.color !== undefined)) throw new Error("text fields on an image");
  if (patch.color !== undefined && !isHex(patch.color)) throw new Error(`bad colour ${patch.color}`);
  if (patch.text !== undefined) patch = { ...patch, text: patch.text.slice(0, MAX_TEXT) };
  const next = sanitize({ ...cur, ...patch } as Graphic);
  const graphics = doc.design.graphics.slice();
  graphics[i] = next;
  return withGraphics(doc, graphics);
}

export function removeGraphic(doc: StudioDocument, id: string): StudioDocument {
  const i = indexOf(doc, id);
  return withGraphics(doc, doc.design.graphics.filter((_, k) => k !== i));
}

/** Move one step up (+1, drawn later) or down (-1) among graphics of the same view. */
export function reorderGraphic(doc: StudioDocument, id: string, dir: 1 | -1): StudioDocument {
  const i = indexOf(doc, id);
  const gs = doc.design.graphics;
  let j = i + dir;
  while (j >= 0 && j < gs.length && gs[j].view !== gs[i].view) j += dir;
  if (j < 0 || j >= gs.length) return doc;
  const graphics = gs.slice();
  [graphics[i], graphics[j]] = [graphics[j], graphics[i]];
  return withGraphics(doc, graphics);
}

// ---- colorways ----
/** The colours of the document as a flat map (what a colorway stores). */
export function paletteOf(doc: StudioDocument): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of getTemplate(doc.design.template).regions) out[`region:${r.id}`] = doc.design.regions[r.id].color;
  out.thread = doc.design.trims.stitch.thread;
  for (const g of doc.design.graphics) if (g.kind === "text") out[`text:${g.id}`] = g.color;
  return out;
}

/** Apply a colour map; keys for things that no longer exist are ignored. */
export function applyPalette(doc: StudioDocument, colors: Readonly<Record<string, string>>): StudioDocument {
  const d = doc.design;
  const regions = { ...d.regions };
  for (const id of Object.keys(regions)) { const c = colors[`region:${id}`]; if (c && c !== regions[id].color) regions[id] = { ...regions[id], color: c }; }
  const thread = colors.thread ?? d.trims.stitch.thread;
  const trims = thread === d.trims.stitch.thread ? d.trims : { ...d.trims, stitch: { ...d.trims.stitch, thread } };
  const graphics = d.graphics.map((g) => (g.kind === "text" && colors[`text:${g.id}`] && colors[`text:${g.id}`] !== g.color ? { ...g, color: colors[`text:${g.id}`] } : g));
  return { ...doc, design: { ...d, regions, trims, graphics } };
}

/** Colorways with the active one synced to the document and keys of deleted graphics dropped (deterministic for saving). */
export function colorwaysOut(doc: StudioDocument): Colorway[] {
  const live = paletteOf(doc), keys = Object.keys(live);
  return doc.design.colorways.map((c) => {
    if (c.id === doc.design.activeColorway) return { ...c, colors: live };
    const colors: Record<string, string> = {};
    for (const k of keys) colors[k] = c.colors[k] ?? live[k];   // a part added later takes the current colour
    return { ...c, colors };
  });
}

const cwIndex = (doc: StudioDocument, id: string) => {
  const i = doc.design.colorways.findIndex((c) => c.id === id);
  if (i < 0) throw new Error(`unknown colorway ${id}`);
  return i;
};

export function switchColorway(doc: StudioDocument, id: string): StudioDocument {
  const target = doc.design.colorways[cwIndex(doc, id)];
  if (id === doc.design.activeColorway) return doc;
  const synced = colorwaysOut(doc);
  const next = applyPalette(doc, target.colors);
  return { ...next, design: { ...next.design, colorways: synced, activeColorway: id } };
}

/** New colorway from the current colours; it becomes active. */
export function addColorway(doc: StudioDocument, name?: string): StudioDocument {
  let n = 0;
  for (const c of doc.design.colorways) { const m = /^c-(\d+)$/.exec(c.id); if (m) n = Math.max(n, Number(m[1])); }
  const id = `c-${n + 1}`;
  const cw: Colorway = { id, name: (name ?? `Renk ${doc.design.colorways.length + 1}`).slice(0, MAX_NAME), colors: paletteOf(doc) };
  return { ...doc, design: { ...doc.design, colorways: [...colorwaysOut(doc), cw], activeColorway: id } };
}

export function renameColorway(doc: StudioDocument, id: string, name: string): StudioDocument {
  const i = cwIndex(doc, id), clean = name.trim().slice(0, MAX_NAME);
  if (!clean) throw new Error("empty colorway name");
  const colorways = doc.design.colorways.slice();
  colorways[i] = { ...colorways[i], name: clean };
  return { ...doc, design: { ...doc.design, colorways } };
}

/** Remove a colorway (never the last one); removing the active one switches to its neighbour first. */
export function removeColorway(doc: StudioDocument, id: string): StudioDocument {
  const i = cwIndex(doc, id), all = doc.design.colorways;
  if (all.length < 2) throw new Error("last colorway");
  const base = id === doc.design.activeColorway ? switchColorway(doc, all[i === 0 ? 1 : i - 1].id) : doc;
  return { ...base, design: { ...base.design, colorways: base.design.colorways.filter((c) => c.id !== id) } };
}

/** Replace a colour everywhere it is used in the current colours (regions, thread, text). */
export function replaceColor(doc: StudioDocument, from: string, to: string): StudioDocument {
  const c = normalizeHex(to);
  if (!c) throw new Error(`bad colour ${to}`);
  const p = paletteOf(doc), patch: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) if (v === from) patch[k] = c;
  return applyPalette(doc, patch);
}

/** Distinct colours in use, most used first (for bulk recolouring). */
export function usedColors(doc: StudioDocument): { hex: string; count: number }[] {
  const n = new Map<string, number>();
  for (const v of Object.values(paletteOf(doc))) if (v !== "tonal") n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].map(([hex, count]) => ({ hex, count })).sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex));
}

// ---- notes ----
const noteIndex = (doc: StudioDocument, id: string) => {
  const i = doc.design.notes.findIndex((n) => n.id === id);
  if (i < 0) throw new Error(`unknown note ${id}`);
  return i;
};
const cleanNote = (n: Note): Note => ({ ...n, x: Math.round(n.x * 100) / 100, y: Math.round(n.y * 100) / 100, text: n.text.slice(0, MAX_NOTE) });
export function nextNoteId(doc: StudioDocument): string {
  let n = 0;
  for (const x of doc.design.notes) { const m = /^n-(\d+)$/.exec(x.id); if (m) n = Math.max(n, Number(m[1])); }
  return `n-${n + 1}`;
}
export function addNote(doc: StudioDocument, note: Note): StudioDocument {
  if (doc.design.notes.some((n) => n.id === note.id)) throw new Error(`duplicate note ${note.id}`);
  return { ...doc, design: { ...doc.design, notes: [...doc.design.notes, cleanNote(note)] } };
}
export function updateNote(doc: StudioDocument, id: string, patch: Partial<Omit<Note, "id" | "view">>): StudioDocument {
  const i = noteIndex(doc, id), notes = doc.design.notes.slice();
  notes[i] = cleanNote({ ...notes[i], ...patch });
  return { ...doc, design: { ...doc.design, notes } };
}
export function removeNote(doc: StudioDocument, id: string): StudioDocument {
  const i = noteIndex(doc, id);
  return { ...doc, design: { ...doc.design, notes: doc.design.notes.filter((_, k) => k !== i) } };
}
/** 1-based number shown on a note's marker (order within its view). */
export const noteNumber = (doc: StudioDocument, id: string) => {
  const n = doc.design.notes.find((x) => x.id === id);
  return n ? doc.design.notes.filter((x) => x.view === n.view).findIndex((x) => x.id === id) + 1 : 0;
};

// ---- tech pack: header + measurement table ----
export function setMeta(doc: StudioDocument, patch: Partial<Meta>): StudioDocument {
  const meta = { ...doc.design.meta };
  for (const [k, v] of Object.entries(patch) as [keyof Meta, string][]) {
    if (!META_FIELDS.some((f) => f.id === k)) throw new Error(`unknown meta ${k}`);
    meta[k] = v.trim().slice(0, MAX_META);
  }
  return { ...doc, design: { ...doc.design, meta } };
}

export const posOf = (doc: StudioDocument): readonly PomDef[] => viewsOf(doc.design.template, doc.design).poms;

/** Edit a measurement (base at M or grade per size step, mm). Setting it back to the drawing's value drops the edit. */
export function setPom(doc: StudioDocument, id: string, field: "base" | "grade", mm: number | null): StudioDocument {
  const def = posOf(doc).find((p) => p.id === id);
  if (!def) throw new Error(`unknown measurement ${id}`);
  const cur = { ...doc.design.pom[field] };
  const v = mm === null ? null : Math.round(Math.min(MAX_POM_MM, Math.max(field === "base" ? 0 : -500, mm)) * 10) / 10;
  if (v === null || v === def[field]) delete cur[id]; else cur[id] = v;
  return { ...doc, design: { ...doc.design, pom: { ...doc.design.pom, [field]: cur } } };
}

export interface PomRow extends PomDef { readonly edited: boolean; readonly sizes: readonly number[] }
/** The measurement table: one row per point of measure, values for every size (mm). */
export function pomTable(doc: StudioDocument): PomRow[] {
  const e = doc.design.pom;
  return posOf(doc).map((p) => {
    const base = e.base[p.id] ?? p.base, grade = e.grade[p.id] ?? p.grade;
    return { ...p, base, grade, edited: p.id in e.base || p.id in e.grade, sizes: SIZES.map((_, i) => Math.round((base + (i - BASE_SIZE) * grade) * 10) / 10) };
  });
}
