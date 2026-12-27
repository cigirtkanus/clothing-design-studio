// Deterministic save (fixed key order, 2-space JSON, trailing newline) and strict load (never half-applies).
import { FORMAT, MAX_META, MAX_NAME, MAX_NOTE, MAX_POM_MM, META_FIELDS, SCHEMA_VERSION, colorwaysOut, defaultRegion, isHex, paletteOf, type Colorway, type Meta, type Note, type PomEdits, type RegionStyle, type StudioDocument } from "./model.ts";
import { MAX_COMPOSITION, MAX_GSM, MIN_GSM, fabricOf } from "./fabrics.ts";
import { TRIMS, validTrimValue } from "./trims.ts";
import { DEFAULT_FINISH, MAX_SEED, WASHES, type Finish } from "./finish.ts";
import { FONTS, MAX_GAP_MM, MAX_MM, MAX_TEXT, MIN_MM, TECHNIQUES, type Asset, type Graphic } from "./graphics.ts";
import { TEMPLATE_IDS, getTemplate, type TemplateId } from "./templates/index.ts";

const VIEWS = ["front", "back"];
const MIMES = ["image/png", "image/jpeg", "image/svg+xml"];
/** Older drafts this build opens (migrated on load). */
export const READS = ["0.2.0-draft.1", "0.2.0-draft.2", "0.2.0-draft.3", "0.2.0-draft.4", SCHEMA_VERSION];

function graphicOut(g: Graphic) {
  const base = {
    id: g.id, kind: g.kind, name: g.name, view: g.view, region: g.region,
    x: g.x, y: g.y, width: g.width, aspect: g.aspect, rotation: g.rotation,
    hidden: g.hidden, locked: g.locked, technique: g.technique, repeat: g.repeat ? { gap: g.repeat.gap } : null,
  };
  return g.kind === "image" ? { ...base, asset: g.asset } : { ...base, text: g.text, font: g.font, color: g.color };
}
const assetOut = (a: Asset) => ({ id: a.id, name: a.name, mime: a.mime, px: [a.px[0], a.px[1]], data: a.data });

function plain(doc: StudioDocument, withAssetData: boolean) {
  const t = getTemplate(doc.design.template);
  const d = doc.design;
  const style: Record<string, string> = {};
  for (const o of t.options) style[o.id] = d.style[o.id];
  const regions: Record<string, RegionStyle> = {};
  for (const r of t.regions) {
    const v = d.regions[r.id];
    regions[r.id] = v.fabric === undefined ? { color: v.color } : { color: v.color, fabric: v.fabric, gsm: v.gsm, composition: v.composition };
  }
  const trims: Record<string, Record<string, string>> = {};
  for (const tr of TRIMS) { trims[tr.id] = {}; for (const f of tr.fields) trims[tr.id][f.id] = d.trims[tr.id][f.id]; }
  const finish = { wash: d.finish.wash, intensity: d.finish.intensity, seed: d.finish.seed, abrasion: d.finish.abrasion };
  const assets: Record<string, unknown> = {};
  for (const k of Object.keys(d.assets).sort()) assets[k] = withAssetData ? assetOut(d.assets[k]) : k;
  const colorways = colorwaysOut(doc).map((c) => ({ id: c.id, name: c.name, colors: c.colors }));
  const notes = d.notes.map((n) => ({ id: n.id, view: n.view, x: n.x, y: n.y, text: n.text }));
  return {
    format: FORMAT, schemaVersion: SCHEMA_VERSION,
    design: {
      template: t.id, style, regions, trims, finish, graphics: d.graphics.map(graphicOut), assets, colorways, activeColorway: d.activeColorway, notes,
      meta: { name: d.meta.name, styleNo: d.meta.styleNo, season: d.meta.season, brand: d.meta.brand },
      pom: { base: sortedNums(d.pom.base), grade: sortedNums(d.pom.grade) },
    },
  };
}

export const saveStudio = (doc: StudioDocument): string => JSON.stringify(plain(doc, true), null, 2) + "\n";
/** Cheap identity for undo no-op checks: assets are content-addressed, so their ids stand for their bytes. */
export const designKey = (doc: StudioDocument): string => JSON.stringify(plain(doc, false));

export type LoadResult = { ok: true; document: StudioDocument; migratedFrom?: string } | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const str = (v: unknown, max = 200) => typeof v === "string" && v.length <= max;

function readAsset(k: string, v: unknown): Asset | string {
  if (!isObj(v) || v.id !== k || !str(v.name) || !MIMES.includes(v.mime as string)) return `Geçersiz görsel: ${k}.`;
  if (typeof v.data !== "string" || !v.data.startsWith(`data:${v.mime as string};base64,`)) return `Görsel verisi bozuk: ${k}.`;
  if (!Array.isArray(v.px) || v.px.length !== 2 || !v.px.every((n) => num(n, 1, 100000))) return `Görsel boyutu bozuk: ${k}.`;
  return { id: k, name: v.name as string, mime: v.mime as Asset["mime"], data: v.data, px: [v.px[0], v.px[1]] };
}

function readGraphic(v: unknown, regions: Set<string>, assets: Record<string, Asset>, seen: Set<string>): Graphic | string {
  if (!isObj(v) || typeof v.id !== "string" || !/^g-\d+$/.test(v.id) || seen.has(v.id)) return "Geçersiz ya da yinelenen grafik kimliği.";
  const id = v.id;
  const bad = (what: string) => `Grafik ${id}: ${what}.`;
  if (!str(v.name)) return bad("ad");
  if (!VIEWS.includes(v.view as string)) return bad("görünüm");
  if (typeof v.region !== "string" || !regions.has(v.region)) return bad("bölge");
  if (!num(v.x, -5000, 5000) || !num(v.y, -5000, 5000)) return bad("konum");
  if (!num(v.width, MIN_MM, MAX_MM) || !num(v.aspect, 0.001, 1000) || !num(v.rotation, -180, 180)) return bad("boyut ya da açı");
  if (typeof v.hidden !== "boolean" || typeof v.locked !== "boolean") return bad("gizli/kilitli");
  if (!TECHNIQUES.some((t) => t.id === v.technique)) return bad("baskı tekniği");
  if (v.repeat !== null && !(isObj(v.repeat) && num(v.repeat.gap, 0, MAX_GAP_MM))) return bad("tekrar");
  const base = {
    id, name: v.name as string, view: v.view as Graphic["view"], region: v.region, x: v.x as number, y: v.y as number,
    width: v.width as number, aspect: v.aspect as number, rotation: v.rotation as number, hidden: v.hidden, locked: v.locked,
    technique: v.technique as Graphic["technique"], repeat: v.repeat === null ? null : { gap: (v.repeat as { gap: number }).gap },
  };
  if (v.kind === "image") {
    if (typeof v.asset !== "string" || !(v.asset in assets)) return bad("görsel bulunamadı");
    return { ...base, kind: "image", asset: v.asset };
  }
  if (v.kind === "text") {
    if (!str(v.text, MAX_TEXT) || !FONTS.some((f) => f.id === v.font) || !isHex(v.color)) return bad("metin, yazı tipi ya da renk");
    return { ...base, kind: "text", text: v.text as string, font: v.font as (typeof FONTS)[number]["id"], color: v.color };
  }
  return bad("tür");
}

export function loadStudio(text: string): LoadResult {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: "Dosya JSON değil." }; }
  if (!isObj(raw) || raw.format !== FORMAT) return { ok: false, error: "Bu bir Studio tasarım dosyası değil." };
  const version = raw.schemaVersion as string;
  if (!READS.includes(version)) return { ok: false, error: `Desteklenmeyen sürüm: ${String(raw.schemaVersion)}.` };
  const d = raw.design;
  if (!isObj(d) || !TEMPLATE_IDS.includes(d.template as TemplateId)) return { ok: false, error: "Bilinmeyen ürün şablonu." };
  const t = getTemplate(d.template as TemplateId);
  if (!isObj(d.regions)) return { ok: false, error: "Bölge listesi yok." };
  const known = new Set(t.regions.map((r) => r.id));
  for (const k of Object.keys(d.regions)) if (!known.has(k)) return { ok: false, error: `Bilinmeyen bölge: ${k}.` };
  const regions: Record<string, RegionStyle> = {};
  for (const r of t.regions) {
    const v = d.regions[r.id], def = defaultRegion(t.id as TemplateId, r.id);
    if (v === undefined) { regions[r.id] = def; continue; }   // a template region newer than the file
    if (!isObj(v) || !isHex(v.color)) return { ok: false, error: `Geçersiz renk: ${r.label}.` };
    if (def.fabric === undefined) { regions[r.id] = { color: v.color }; continue; }
    if (v.fabric === undefined) { regions[r.id] = { ...def, color: v.color }; continue; }   // draft.1/2: no fabric yet
    if (typeof v.fabric !== "string" || !fabricOf(v.fabric)) return { ok: false, error: `Bilinmeyen kumaş: ${r.label}.` };
    if (!num(v.gsm, MIN_GSM, MAX_GSM) || !str(v.composition, MAX_COMPOSITION)) return { ok: false, error: `Kumaş ağırlığı ya da içeriği geçersiz: ${r.label}.` };
    regions[r.id] = { color: v.color, fabric: v.fabric, gsm: v.gsm as number, composition: v.composition as string };
  }
  const old = version === "0.2.0-draft.1" || version === "0.2.0-draft.2";   // no style, trims or finish: defaults
  const style: Record<string, string> = {};
  const rawStyle = old ? {} : d.style;
  if (!isObj(rawStyle)) return { ok: false, error: "Stil seçenekleri bozuk." };
  for (const k of Object.keys(rawStyle)) if (!t.options.some((o) => o.id === k)) return { ok: false, error: `Bilinmeyen stil seçeneği: ${k}.` };
  for (const o of t.options) {
    const v = rawStyle[o.id];
    if (v === undefined) { style[o.id] = o.default; continue; }
    if (!o.choices.some((c) => c.id === v)) return { ok: false, error: `Geçersiz stil: ${o.label}.` };
    style[o.id] = v as string;
  }
  const trims: Record<string, Record<string, string>> = {};
  const rawTrims = old ? {} : d.trims;
  if (!isObj(rawTrims)) return { ok: false, error: "Aksesuar listesi bozuk." };
  for (const k of Object.keys(rawTrims)) if (!TRIMS.some((x) => x.id === k)) return { ok: false, error: `Bilinmeyen aksesuar: ${k}.` };
  for (const tr of TRIMS) {
    const v = rawTrims[tr.id] ?? {};
    if (!isObj(v)) return { ok: false, error: `Aksesuar bozuk: ${tr.label}.` };
    trims[tr.id] = {};
    for (const f of tr.fields) {
      const x = v[f.id];
      if (x === undefined) { trims[tr.id][f.id] = f.default; continue; }
      if (!validTrimValue(f, x)) return { ok: false, error: `Geçersiz aksesuar değeri: ${tr.label} · ${f.label}.` };
      trims[tr.id][f.id] = x;
    }
  }
  let finish: Finish = DEFAULT_FINISH;
  if (!old) {
    const f = d.finish;
    if (!isObj(f) || !WASHES.some((w) => w.id === f.wash) || !num(f.intensity, 0, 1) || !num(f.seed, 0, MAX_SEED) || !Number.isInteger(f.seed) || !num(f.abrasion, 0, 1))
      return { ok: false, error: "Yıkama ayarları geçersiz." };
    finish = { wash: f.wash as Finish["wash"], intensity: f.intensity as number, seed: f.seed as number, abrasion: f.abrasion as number };
  }
  // draft.1 -> draft.2: no graphics, no assets
  const rawAssets = version === "0.2.0-draft.1" ? {} : d.assets;
  const rawGraphics = version === "0.2.0-draft.1" ? [] : d.graphics;
  if (!isObj(rawAssets) || !Array.isArray(rawGraphics)) return { ok: false, error: "Grafik listesi bozuk." };
  const assets: Record<string, Asset> = {};
  for (const [k, v] of Object.entries(rawAssets)) { const a = readAsset(k, v); if (typeof a === "string") return { ok: false, error: a }; assets[k] = a; }
  const graphics: Graphic[] = [];
  const seen = new Set<string>();
  for (const v of rawGraphics) {
    const g = readGraphic(v, known, assets, seen);
    if (typeof g === "string") return { ok: false, error: g };
    seen.add(g.id); graphics.push(g);
  }
  const used = new Set(graphics.flatMap((g) => (g.kind === "image" ? [g.asset] : [])));
  for (const k of Object.keys(assets)) if (!used.has(k)) delete assets[k];
  const base: StudioDocument = {
    format: FORMAT, schemaVersion: SCHEMA_VERSION,
    design: {
      template: d.template as TemplateId, style, regions, trims, finish, graphics, assets, colorways: [], activeColorway: "c-1", notes: [],
      meta: { name: "", styleNo: "", season: "", brand: "" }, pom: { base: {}, grade: {} },
    },
  };
  let document: StudioDocument;
  if (version === "0.2.0-draft.4" || version === SCHEMA_VERSION) {
    const r = readColorwaysAndNotes(d, base);
    if (typeof r === "string") return { ok: false, error: r };
    document = { ...base, design: { ...base.design, ...r } };
    if (version === SCHEMA_VERSION) {
      const m = readMetaAndPom(d);
      if (typeof m === "string") return { ok: false, error: m };
      document = { ...document, design: { ...document.design, ...m } };
    }
  } else {
    // draft.1–3: one colorway made of the file's colours, no notes
    document = { ...base, design: { ...base.design, colorways: [{ id: "c-1", name: "Renk 1", colors: paletteOf(base) }] } };
  }
  return version === SCHEMA_VERSION ? { ok: true, document } : { ok: true, document, migratedFrom: version };
}

function readColorwaysAndNotes(d: Record<string, unknown>, base: StudioDocument): { colorways: Colorway[]; activeColorway: string; notes: Note[] } | string {
  const live = paletteOf(base);
  if (!Array.isArray(d.colorways) || d.colorways.length < 1 || d.colorways.length > 50) return "Renk seçenekleri listesi bozuk.";
  const colorways: Colorway[] = [], ids = new Set<string>();
  for (const c of d.colorways) {
    if (!isObj(c) || typeof c.id !== "string" || !/^c-\d+$/.test(c.id) || ids.has(c.id)) return "Geçersiz ya da yinelenen renk seçeneği kimliği.";
    if (!str(c.name, MAX_NAME) || !(c.name as string).trim()) return `Renk seçeneği adı geçersiz: ${c.id}.`;
    if (!isObj(c.colors)) return `Renk seçeneği renkleri bozuk: ${c.name as string}.`;
    const colors: Record<string, string> = {};
    for (const [k, v] of Object.entries(c.colors)) {
      const ok = k === "thread" ? v === "tonal" || isHex(v) : isHex(v);
      if (!ok) return `Renk seçeneğinde geçersiz renk: ${c.name as string} · ${k}.`;
      if (k.startsWith("text:")) { if (`${k}` in live) colors[k] = v as string; continue; }   // a deleted text graphic: dropped
      if (!(k in live)) return `Renk seçeneğinde bilinmeyen parça: ${c.name as string} · ${k}.`;
      colors[k] = v as string;
    }
    ids.add(c.id);
    colorways.push({ id: c.id, name: c.name as string, colors });
  }
  if (typeof d.activeColorway !== "string" || !ids.has(d.activeColorway)) return "Etkin renk seçeneği bulunamadı.";
  if (!Array.isArray(d.notes) || d.notes.length > 500) return "Not listesi bozuk.";
  const notes: Note[] = [], nids = new Set<string>();
  for (const n of d.notes) {
    if (!isObj(n) || typeof n.id !== "string" || !/^n-\d+$/.test(n.id) || nids.has(n.id)) return "Geçersiz ya da yinelenen not kimliği.";
    if (!VIEWS.includes(n.view as string) || !num(n.x, -5000, 5000) || !num(n.y, -5000, 5000) || !str(n.text, MAX_NOTE)) return `Not ${n.id} bozuk.`;
    nids.add(n.id);
    notes.push({ id: n.id, view: n.view as Note["view"], x: n.x as number, y: n.y as number, text: n.text as string });
  }
  return { colorways, activeColorway: d.activeColorway, notes };
}

const sortedNums = (o: Readonly<Record<string, number>>) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

function readMetaAndPom(d: Record<string, unknown>): { meta: Meta; pom: PomEdits } | string {
  const m = d.meta;
  if (!isObj(m)) return "Model bilgileri bozuk.";
  const meta = { name: "", styleNo: "", season: "", brand: "" } as Record<keyof Meta, string>;
  for (const f of META_FIELDS) {
    if (!str(m[f.id], MAX_META)) return `Model bilgisi geçersiz: ${f.label}.`;
    meta[f.id] = m[f.id] as string;
  }
  const p = d.pom;
  if (!isObj(p) || !isObj(p.base) || !isObj(p.grade)) return "Ölçü tablosu bozuk.";
  const nums = (o: Record<string, unknown>, lo: number) => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(o)) { if (!/^[A-Za-z]{1,30}$/.test(k) || !num(v, lo, MAX_POM_MM)) return null; out[k] = v as number; }
    return out;
  };
  const b = nums(p.base, 0), g = nums(p.grade, -500);
  if (!b || !g) return "Ölçü tablosunda geçersiz değer.";
  return { meta, pom: { base: b, grade: g } };
}
