// One scene description drives both the on-screen canvas (React) and the exported SVG string, so what you
// see is exactly what you export.
import type { StudioDocument } from "./model.ts";
import { fontOf, type Graphic } from "./graphics.ts";
import { viewsOf, type ViewDef, type ViewId } from "./templates/index.ts";
import { fabricOf, texturePattern, textureId } from "./fabrics.ts";
import { finishHex } from "./trims.ts";
import { WASH_LOOK, abrasionMask, washMask } from "./finish.ts";

export type Attrs = Record<string, string | number>;
export interface SceneNode {
  key: string;
  tag: "path" | "g" | "image" | "text" | "clipPath" | "pattern" | "defs" | "mask" | "rect" | "filter" | "feGaussianBlur";
  attrs: Attrs;
  /** clickable garment region */
  region?: string;
  /** clickable graphic (id) */
  graphic?: string;
  /** clickable note marker (id) */
  note?: string;
  /** drawn beneath this region's item (a cord outline), so a selection halo goes right before it */
  under?: string;
  text?: string;
  children?: SceneNode[];
}
export interface Scene { viewBox: string; defs: string; items: SceneNode[] }

export const INK = "#1d1d1f";
/** note markers: a red that stands out on any garment colour */
export const NOTE_INK = "#d0342c";
const OUTLINE = { stroke: INK, strokeWidth: 1.6, strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" };
/** text box height -> font size (cap height fills the box comfortably) */
const TEXT_EM = 0.82;

export const DEFS =
  `<linearGradient id="shadow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0.42"/><stop offset="1" stop-color="#000" stop-opacity="0.14"/></linearGradient>`;

/** Thread shown for "tonal" stitching: ink at partial opacity reads as a darker tone of any fabric colour. */
const TONAL = { stroke: INK, strokeOpacity: 0.6 };
const n2 = (n: number) => Math.round(n * 100) / 100;

/** The artwork itself, in a box whose top-left is (ox, oy). */
function artwork(doc: StudioDocument, g: Graphic, ox: number, oy: number, key: string): SceneNode {
  const w = g.width, h = n2(g.width * g.aspect);
  if (g.kind === "image") {
    const a = doc.design.assets[g.asset];
    return { key, tag: "image", attrs: { x: n2(ox), y: n2(oy), width: w, height: h, href: a.data, preserveAspectRatio: "none" } };
  }
  const f = fontOf(g.font);
  return {
    key, tag: "text", text: g.text,
    attrs: {
      x: n2(ox + w / 2), y: n2(oy + h / 2), fontSize: n2(h * TEXT_EM), fontFamily: f.family, fontWeight: f.weight, fill: g.color,
      textAnchor: "middle", dominantBaseline: "central", textLength: w, lengthAdjust: "spacingAndGlyphs",
    },
  };
}

export const viewOf = (doc: StudioDocument, view: ViewId): ViewDef => viewsOf(doc.design.template, doc.design)[view];

export function buildScene(doc: StudioDocument, view: ViewId, opts: { notes?: boolean } = {}): Scene {
  const v = viewOf(doc, view);
  const { trims, finish } = doc.design;
  const color = (r: string) => doc.design.regions[r].color;
  const textures = new Map<string, string>();
  const fillsOf = (r: string) => v.shapes.filter((s) => s.kind === "fill" && s.region === r);
  /** where prints of a region may land (not on parts only seen through an opening) */
  const printable = (r: string) => fillsOf(r).filter((s) => !(s.kind === "fill" && s.inside));
  const graphics = doc.design.graphics.filter((g) => g.view === view && !g.hidden && printable(g.region).length > 0);
  const defs: SceneNode[] = [];
  const clips = new Set<string>();

  /** clip to every fill of a region (shared by prints and finishes) */
  const clipFor = (region: string) => {
    const cid = `clip-${view}-${region}`;
    if (!clips.has(cid)) {
      clips.add(cid);
      defs.push({ key: cid, tag: "clipPath", attrs: { id: cid }, children: fillsOf(region).map((s, i) => ({ key: `${cid}${i}`, tag: "path", attrs: { d: s.d } })) });
    }
    return `url(#${cid})`;
  };
  const printClipFor = (region: string) => {
    if (printable(region).length === fillsOf(region).length) return clipFor(region);
    const cid = `pclip-${view}-${region}`;
    if (!clips.has(cid)) {
      clips.add(cid);
      defs.push({ key: cid, tag: "clipPath", attrs: { id: cid }, children: printable(region).map((s, i) => ({ key: `${cid}${i}`, tag: "path", attrs: { d: s.d } })) });
    }
    return `url(#${cid})`;
  };

  const graphicNode = (g: Graphic): SceneNode => {
    const w = g.width, h = n2(g.width * g.aspect);
    const pe: Attrs = g.locked ? { pointerEvents: "none" } : {};
    if (g.repeat) {
      const pid = `rep-${view}-${g.id}`;
      defs.push({
        key: pid, tag: "pattern",
        attrs: { id: pid, patternUnits: "userSpaceOnUse", x: n2(g.x - w / 2), y: n2(g.y - h / 2), width: n2(w + g.repeat.gap), height: n2(h + g.repeat.gap), patternTransform: `rotate(${g.rotation} ${g.x} ${g.y})` },
        children: [artwork(doc, g, 0, 0, pid + "a")],
      });
      return { key: g.id, tag: "g", graphic: g.id, attrs: { ...pe }, children: printable(g.region).map((s, i) => ({ key: `${g.id}t${i}`, tag: "path", attrs: { d: s.d, fill: `url(#${pid})` } })) };
    }
    return {
      key: g.id, tag: "g", graphic: g.id, attrs: { clipPath: printClipFor(g.region), ...pe },
      children: [{ key: g.id + "t", tag: "g", attrs: { transform: `translate(${g.x} ${g.y}) rotate(${g.rotation})` }, children: [artwork(doc, g, -w / 2, -h / 2, g.id + "a")] }],
    };
  };

  // ---- wash and edge abrasion: one mask per view, laid over each fabric piece right after its prints, so paint
  // order holds (a hood covers a washed body) and trims (labels, zip tape, cords) keep their colour ----
  const maskDef = (id: string, m: { href: string; x: number; y: number; width: number; height: number; px: number }) => {
    // a light blur hides the mask's pixel grid at any zoom (and in exported files)
    const box = { x: m.x, y: m.y, width: m.width, height: m.height };
    defs.push(
      { key: id + "f", tag: "filter", attrs: { id: id + "-soft", filterUnits: "userSpaceOnUse", ...box }, children: [{ key: id + "fb", tag: "feGaussianBlur", attrs: { stdDeviation: n2(m.px * 0.7) } }] },
      { key: id, tag: "mask", attrs: { id, maskUnits: "userSpaceOnUse", ...box },
        children: [{ key: id + "i", tag: "image", attrs: { ...box, href: m.href, preserveAspectRatio: "none", filter: `url(#${id}-soft)` } }] },
    );
  };
  const wash = finish.wash !== "none" ? { look: WASH_LOOK[finish.wash], m: washMask(finish.wash, finish.seed, v.viewBox), id: `wash-${view}` } : null;
  const abr = finish.abrasion > 0 ? { m: abrasionMask(finish.seed, v.viewBox), id: `abr-${view}` } : null;
  if (wash) maskDef(wash.id, wash.m);
  if (abr) maskDef(abr.id, abr.m);
  const finishNodes = (region: string): SceneNode[] => {
    const out: SceneNode[] = [];
    if (wash) out.push({ key: `w-${region}`, tag: "g", attrs: { clipPath: clipFor(region), pointerEvents: "none" }, children: [
      { key: `wr-${region}`, tag: "rect", attrs: { x: wash.m.x, y: wash.m.y, width: wash.m.width, height: wash.m.height, fill: wash.look.tone, fillOpacity: n2(wash.look.opacity * finish.intensity), mask: `url(#${wash.id})` } },
    ] });
    if (abr) out.push({ key: `a-${region}`, tag: "g", attrs: { clipPath: clipFor(region), pointerEvents: "none" }, children: [
      { key: `ag-${region}`, tag: "g", attrs: { mask: `url(#${abr.id})` }, children: fillsOf(region).map((s, i) => ({
        key: `ap-${region}${i}`, tag: "path", attrs: { d: s.d, fill: "none", stroke: "#ffffff", strokeOpacity: n2(0.75 * finish.abrasion), strokeWidth: n2(6 + 16 * finish.abrasion), strokeLinejoin: "round" },
      })) },
    ] });
    return out;
  };

  const items: SceneNode[] = [];
  v.shapes.forEach((s, i) => {
    if (s.kind === "fill") {
      items.push({ key: `s${i}`, tag: "path", region: s.region, attrs: { d: s.d, fill: color(s.region), ...OUTLINE } });
      const fab = doc.design.regions[s.region].fabric, f = fab ? fabricOf(fab) : undefined;
      if (f) {
        const grain = s.grain ?? 0, id = textureId(f.id, grain);
        if (!textures.has(id)) textures.set(id, texturePattern(f, grain));
        items.push({ key: `t${i}`, tag: "path", attrs: { d: s.d, fill: `url(#${id})`, stroke: "none", pointerEvents: "none" } });
      }
      if (s.overlay) items.push({ key: `o${i}`, tag: "path", attrs: { d: s.d, fill: `url(#${s.overlay})`, stroke: "none", pointerEvents: "none" } });
      const fills = fillsOf(s.region);
      if (fills[fills.length - 1] === s) {
        for (const g of graphics) if (g.region === s.region) items.push(graphicNode(g));
        if (f) items.push(...finishNodes(s.region));
      }
    } else {
      // cord: dark outline under a coloured core; the core is the clickable region
      items.push({ key: `c${i}a`, tag: "path", under: s.region, attrs: { d: s.d, fill: "none", stroke: INK, strokeWidth: s.width + 2.4, strokeLinecap: "round", pointerEvents: "none" } });
      items.push({ key: `c${i}`, tag: "path", region: s.region, attrs: { d: s.d, fill: "none", stroke: color(s.region), strokeWidth: s.width, strokeLinecap: "round" } });
    }
  });

  // ---- details: stitching (type + thread from the stitch trim), seams, hardware ----
  const st = trims.stitch, thread = st.thread === "tonal" ? TONAL : { stroke: st.thread, strokeOpacity: 1 };
  const metal = finishHex(trims.hardware.finish);
  v.details.forEach((d, i) => {
    const base: Attrs = { d: d.d, pointerEvents: "none", vectorEffect: "non-scaling-stroke" };
    if (d.transform) base.transform = d.transform;
    if (d.style === "stitch") {
      if (st.type === "flatlock") {
        // flatlock: a wide ladder of short bars across the seam (real mm widths, so no non-scaling stroke)
        delete base.vectorEffect;
        Object.assign(base, { fill: "none", ...thread, strokeWidth: 5, strokeDasharray: "1 1.8" });
      } else Object.assign(base, { fill: "none", ...thread, strokeWidth: 1, strokeDasharray: "4 3" });
      items.push({ key: `d${i}`, tag: "path", attrs: base });
      if (st.type === "double" && d.twin) {
        const { transform: _t, ...rest } = base;
        items.push({ key: `d${i}w`, tag: "g", attrs: d.transform ? { transform: d.transform, pointerEvents: "none" } : { pointerEvents: "none" },
          children: [{ key: `d${i}wp`, tag: "path", attrs: { ...rest, transform: d.twin } }] });
      }
      return;
    }
    if (d.style === "seam") Object.assign(base, { fill: "none", stroke: INK, strokeWidth: 1.2 });
    else if (d.style === "metal") Object.assign(base, { fill: metal, stroke: INK, strokeWidth: 1.2 });
    else if (d.style === "tip") Object.assign(base, { fill: INK, fillOpacity: 0.55, stroke: INK, strokeWidth: 1.2 });
    else if (d.style === "thread") Object.assign(base, { fill: "none", ...(st.thread === "tonal" ? { stroke: INK } : { stroke: st.thread }), strokeWidth: 2.4 });
    else {
      // zipper teeth along the centre line: real-width dashed stroke (coil fine and tonal, metal/moulded in blocks)
      delete base.vectorEffect;
      const z = trims.zipper, w = z.size === "8" ? 8 : z.size === "3" ? 5 : 6.5;
      if (z.type === "coil") Object.assign(base, { fill: "none", stroke: INK, strokeOpacity: 0.45, strokeWidth: w, strokeDasharray: "1 1.2" });
      else if (z.type === "metal") Object.assign(base, { fill: "none", stroke: metal, strokeWidth: w, strokeDasharray: "2.2 1.6" });
      else Object.assign(base, { fill: "none", stroke: color("zipTape"), strokeWidth: w + 1, strokeDasharray: "3 2" });
      items.push({ key: `d${i}`, tag: "path", attrs: base });
      items.push({ key: `d${i}c`, tag: "path", attrs: { d: d.d, fill: "none", stroke: INK, strokeOpacity: 0.5, strokeWidth: 0.8, vectorEffect: "non-scaling-stroke", pointerEvents: "none" } });
      return;
    }
    items.push({ key: `d${i}`, tag: "path", attrs: base });
  });
  // ---- notes: numbered markers on top of everything (real mm size, so they read the same in files) ----
  if (opts.notes !== false) doc.design.notes.filter((n) => n.view === view).forEach((n, i) => {
    items.push({
      key: `note-${n.id}`, tag: "g", note: n.id, attrs: { transform: `translate(${n.x} ${n.y})` },
      children: [
        { key: `note-${n.id}c`, tag: "path", attrs: { d: "M-22 0a22 22 0 1 0 44 0a22 22 0 1 0 -44 0Z", fill: NOTE_INK, stroke: "#ffffff", strokeWidth: 4 } },
        { key: `note-${n.id}t`, tag: "text", text: String(i + 1), attrs: { x: 0, y: 1.5, fontSize: 25, fontFamily: "'Helvetica Neue', Helvetica, Arial, sans-serif", fontWeight: 700, fill: "#ffffff", textAnchor: "middle", dominantBaseline: "central" } },
      ],
    });
  });
  if (defs.length) items.unshift({ key: "defs", tag: "defs", attrs: {}, children: defs });
  const [x, y, w, h] = v.viewBox;
  return { viewBox: `${x} ${y} ${w} ${h}`, defs: DEFS + [...textures.values()].join(""), items };
}

// ---- SVG file output ----
const PRESENTATION = new Set([
  "strokeWidth", "strokeLinejoin", "strokeLinecap", "strokeDasharray", "strokeOpacity", "fillOpacity", "vectorEffect", "pointerEvents",
  "clipPath", "fontFamily", "fontSize", "fontWeight", "textAnchor", "dominantBaseline", "fillRule",
]);
const attrName = (k: string) => (PRESENTATION.has(k) ? k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()) : k);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** On screen strokes are hairlines in px (non-scaling); in a file they become real widths: 1 px -> EXPORT_MM_PER_PX mm. */
export const EXPORT_MM_PER_PX = 1.4;
function exportAttrs(a: Attrs): Attrs {
  const { pointerEvents: _pe, ...b } = a;
  if (b.vectorEffect !== "non-scaling-stroke") return b;
  const { vectorEffect: _drop, ...rest } = b;
  return { ...rest, strokeWidth: n2(Number(a.strokeWidth ?? 1) * EXPORT_MM_PER_PX) };
}

function nodeSvg(n: SceneNode, indent: string): string {
  const attrs = exportAttrs(n.attrs);
  let a = Object.entries(attrs).map(([k, v]) => `${attrName(k)}="${esc(String(v))}"`).join(" ");
  if (n.tag === "image") a += ` xlink:href="${esc(String(attrs.href))}"`;   // older editors (e.g. Illustrator) read xlink:href
  const data = (n.region ? ` data-region="${n.region}"` : "") + (n.graphic ? ` data-graphic="${n.graphic}"` : "") + (n.note ? ` data-note="${n.note}"` : "");
  const open = `<${n.tag}${data}${a ? " " + a : ""}`;
  if (n.text !== undefined) return `${indent}${open}>${esc(n.text)}</${n.tag}>`;
  if (!n.children?.length) return `${indent}${open}/>`;
  return `${indent}${open}>\n${n.children.map((c) => nodeSvg(c, indent + "  ")).join("\n")}\n${indent}</${n.tag}>`;
}

/** Standalone SVG document; width/height in mm so print tools keep real size. */
export function sceneToSvg(scene: Scene, title: string): string {
  const [, , w, h] = scene.viewBox.split(" ").map(Number);
  const body = scene.items.map((it) => nodeSvg(it, "  ")).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${scene.viewBox}" width="${w}mm" height="${h}mm">\n  <title>${esc(title)}</title>\n  <defs>${scene.defs}</defs>\n${body}\n</svg>\n`;
}

/**
 * One graphic alone on a 1:1 artboard (width/height in mm): the print file for production. A repeat graphic gives one
 * tile including its gap. Text stays live text in the file's font stack (outlining needs the font file; see RUN.md).
 */
export function artworkSvg(doc: StudioDocument, g: Graphic): string {
  const w = g.width, h = n2(g.width * g.aspect), gap = g.repeat?.gap ?? 0;
  const W = n2(w + gap), H = n2(h + gap);
  const art = nodeSvg(artwork(doc, g, gap / 2, gap / 2, "a"), "  ");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm">\n  <title>${esc(g.name)}</title>\n${art}\n</svg>\n`;
}
