// Tech pack: one standalone, print-ready HTML document (A4 landscape pages) built purely from the design. The same
// string drives the in-app preview, "HTML indir" and print / save-as-PDF, so what you check is what the factory gets.
import {
  BASE_SIZE, SIZES, applyPalette, colorwaysOut, noteNumber, pomTable, type StudioDocument,
} from "./model.ts";
import { artworkSvg, buildScene, sceneToSvg, type SceneNode } from "./scene.ts";
import { getTemplate, visibleRegions, VIEW_LABEL } from "./templates/index.ts";
import { fabricOf } from "./fabrics.ts";
import { TRIMS, finishHex } from "./trims.ts";
import { WASHES } from "./finish.ts";
import { TECHNIQUES, fontOf } from "./graphics.ts";
import { PALETTE } from "./palette.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const svgImg = (svg: string, cls = "") => `<img class="${cls}" alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}">`;
const cm = (mm: number) => (Math.round(mm) / 10).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const colorName = (hex: string) => PALETTE.find((p) => p.hex === hex)?.name;
const chip = (hex: string) => hex === "tonal"
  ? `<span class="sw tonal"></span>Ton sür ton`
  : `<span class="sw" style="background:${hex}"></span><code>${hex}</code>${colorName(hex) ? ` · ${esc(colorName(hex)!)}` : ""}`;

export interface TechPackOptions { readonly date: string }

export const TECHPACK_PAGES = ["Özet", "Teknik çizim ve notlar", "Malzeme listesi (BOM)", "Renk seçenekleri", "Baskı ve nakış yerleşimi", "Ölçü tablosu"] as const;

export function techpackHtml(doc: StudioDocument, opt: TechPackOptions): string {
  const d = doc.design, t = getTemplate(d.template), m = d.meta;
  const inStyle = visibleRegions(d.template, d);
  const regions = t.regions.filter((r) => inStyle.has(r.id));
  const label = (id: string) => t.regions.find((r) => r.id === id)?.label ?? id;
  const active = d.colorways.find((c) => c.id === d.activeColorway)!;
  const title = m.name || `${t.name} (adsız model)`;
  const flat = (view: "front" | "back", notes = false) => svgImg(sceneToSvg(buildScene(doc, view, { notes }), `${title} · ${VIEW_LABEL[view]}`), "flat");
  const total = TECHPACK_PAGES.length;

  const page = (n: number, body: string) => `
<section class="page">
  <header><div class="hl"><b>${esc(m.brand || "Marka")}</b> · ${esc(title)}${m.styleNo ? ` · <code>${esc(m.styleNo)}</code>` : ""}${m.season ? ` · ${esc(m.season)}` : ""}</div>
  <div class="hr">${esc(TECHPACK_PAGES[n - 1])}</div></header>
  <main>${body}</main>
  <footer><span>Renk seçeneği: ${esc(active.name)} · ${t.name} · beden ${SIZES[BASE_SIZE]} referans</span><span>${esc(opt.date)} · Sayfa ${n} / ${total}</span></footer>
</section>`;

  // 1. summary
  const styleRows = t.options.map((o) => `<tr><th>${esc(o.label)}</th><td>${esc(o.choices.find((c) => c.id === d.style[o.id])?.label ?? "")}</td></tr>`).join("");
  const main = fabricOf(d.regions.body?.fabric ?? "");
  const wash = WASHES.find((w) => w.id === d.finish.wash)!;
  const summary = `
<div class="summary">
  <div class="flats hero">${flat("front")}${flat("back")}</div>
  <h1>${esc(title)}</h1>
  <div class="kvcols">
    <table class="kv">
      <tr><th>Ürün</th><td>${t.name}</td></tr>
      ${m.styleNo ? `<tr><th>Model no</th><td>${esc(m.styleNo)}</td></tr>` : ""}
      ${m.season ? `<tr><th>Sezon</th><td>${esc(m.season)}</td></tr>` : ""}
      ${styleRows}
    </table>
    <table class="kv">
      ${main ? `<tr><th>Ana kumaş</th><td>${esc(main.label)} · ${d.regions.body.gsm} g/m² · ${esc(d.regions.body.composition ?? "")}</td></tr>` : ""}
      <tr><th>Yıkama</th><td>${d.finish.wash === "none" ? "Yok" : `${esc(wash.label)} (%${Math.round(d.finish.intensity * 100)})`}${d.finish.abrasion > 0 ? ` · kenar aşınması %${Math.round(d.finish.abrasion * 100)}` : ""}</td></tr>
      <tr><th>Renk seçenekleri</th><td>${d.colorways.map((c) => esc(c.name)).join(", ")}</td></tr>
      <tr><th>Baskı / nakış</th><td>${d.graphics.length} adet</td></tr>
      <tr><th>Notlar</th><td>${d.notes.length} adet</td></tr>
    </table>
  </div>
</div>`;

  // 2. flats + notes
  const notesFor = (view: "front" | "back") => d.notes.filter((n) => n.view === view);
  const noteList = (view: "front" | "back") => notesFor(view).length === 0 ? "" : `<h3>${VIEW_LABEL[view]}</h3><ol class="notes">${notesFor(view).map((n) =>
    `<li value="${noteNumber(doc, n.id)}">${esc(n.text || "—")}</li>`).join("")}</ol>`;
  const st = d.trims.stitch;
  const stitchLabel = TRIMS.find((x) => x.id === "stitch")!.fields[0].choices!.find((c) => c.id === st.type)!.label;
  const flatsPage = `
<div class="cols2 wide-left">
  <div class="flats big">${flat("front", true)}${flat("back", true)}</div>
  <div>
    <h2>Dikiş ve yapım notları</h2>
    ${d.notes.length ? noteList("front") + noteList("back") : `<p class="muted">Tuvalde not yok. Notlar “+ Not” ile eklenir ve burada numaralı listelenir.</p>`}
    <h3>Görünür dikiş</h3>
    <p>${esc(stitchLabel)} · iplik: ${chip(st.thread)}</p>
  </div>
</div>`;

  // 3. BOM
  const groups = new Map<string, { label: string; composition: string; gsm: number; parts: string[] }>();
  for (const r of regions) {
    const s = d.regions[r.id];
    if (!s.fabric) continue;
    const k = `${s.fabric}|${s.gsm}|${s.composition}`;
    const g = groups.get(k) ?? { label: fabricOf(s.fabric)?.label ?? s.fabric, composition: s.composition ?? "", gsm: s.gsm ?? 0, parts: [] };
    g.parts.push(r.label);
    groups.set(k, g);
  }
  const fabricRows = [...groups.values()].map((g, i) =>
    `<tr><td>K${i + 1}</td><td>${esc(g.label)}</td><td>${esc(g.composition)}</td><td class="n">${g.gsm}</td><td>${esc(g.parts.join(", "))}</td></tr>`).join("");
  const trimColor: Record<string, string> = { drawcord: "drawcord", zipper: "zipTape" };
  const qty: Record<string, string> = { hardware: "—", zipper: "1", drawcord: "1 (2 uç)", eyelet: "2", stitch: "—", mainLabel: "1" };
  const trimRows = TRIMS.filter((x) => x.applies(d.style)).map((x, i) => {
    const spec = x.fields.map((f) => f.kind === "color" ? `${esc(f.label)}: ${chip(d.trims[x.id][f.id])}` : `${esc(f.label)}: ${esc(f.choices!.find((c) => c.id === d.trims[x.id][f.id])?.label ?? "")}`).join("<br>");
    const col = x.id === "hardware" ? chip(finishHex(d.trims.hardware.finish)) : trimColor[x.id] && inStyle.has(trimColor[x.id]) ? chip(d.regions[trimColor[x.id]].color) : "—";
    return `<tr><td>A${i + 1}</td><td>${esc(x.label)}</td><td>${spec}</td><td>${col}</td><td class="n">${qty[x.id] ?? "—"}</td></tr>`;
  }).join("");
  const flag = inStyle.has("flagLabel") ? `<tr><td>A${TRIMS.filter((x) => x.applies(d.style)).length + 1}</td><td>Sancak etiket</td><td>Etek, sol yan dikişi</td><td>${chip(d.regions.flagLabel.color)}</td><td class="n">1</td></tr>` : "";
  const bom = `
<h2>Kumaşlar</h2>
<table class="grid"><thead><tr><th>Kod</th><th>Kumaş</th><th>İçerik</th><th class="n">g/m²</th><th>Kullanıldığı parçalar</th></tr></thead><tbody>${fabricRows}</tbody></table>
<h2>Aksesuarlar</h2>
<table class="grid"><thead><tr><th>Kod</th><th>Aksesuar</th><th>Özellik</th><th>Renk / kaplama (${esc(active.name)})</th><th class="n">Adet</th></tr></thead><tbody>${trimRows}${flag}</tbody></table>
<h2>Yıkama ve bitiş</h2>
<p>${d.finish.wash === "none" ? "Yıkama yok." : `${esc(wash.label)}, yoğunluk %${Math.round(d.finish.intensity * 100)} (desen tohumu ${d.finish.seed}).`} ${d.finish.abrasion > 0 ? `Kenar aşınması %${Math.round(d.finish.abrasion * 100)}.` : ""} Onay için yıkanmış numune istenir.</p>`;

  // 4. colorways
  const cws = colorwaysOut(doc);
  const parts: [string, string][] = [
    ...regions.map((r): [string, string] => [`region:${r.id}`, r.label]),
    ["thread", "Dikiş ipliği"],
    ...d.graphics.filter((g) => g.kind === "text").map((g): [string, string] => [`text:${g.id}`, `Yazı: ${g.name}`]),
  ];
  const cwPage = `
<div class="cwthumbs">${cws.map((c) => `<figure>${svgImg(sceneToSvg(buildScene(applyPalette(doc, c.colors), "front", { notes: false }), c.name), "thumb")}<figcaption>${esc(c.name)}${c.id === d.activeColorway ? " (bu belge)" : ""}</figcaption></figure>`).join("")}</div>
<table class="grid small"><thead><tr><th>Parça</th>${cws.map((c) => `<th>${esc(c.name)}</th>`).join("")}</tr></thead>
<tbody>${parts.map(([k, l]) => `<tr><th>${esc(l)}</th>${cws.map((c) => `<td>${chip(c.colors[k])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

  // 5. artwork placement
  const tech = (id: string) => TECHNIQUES.find((x) => x.id === id)?.label ?? id;
  const art = d.graphics.length === 0 ? `<p class="muted">Bu modelde baskı ya da nakış yok.</p>` : `
<table class="grid art"><thead><tr><th>#</th><th>Görsel</th><th>Ad</th><th>Görünüm · parça</th><th>Teknik</th><th class="n">Genişlik × yükseklik</th><th class="n">Orta hattan X</th><th class="n">Omuzdan Y</th><th class="n">Açı</th><th>Not</th></tr></thead><tbody>
${d.graphics.map((g, i) => `<tr><td>B${i + 1}</td><td class="artcell">${svgImg(artworkSvg(doc, g), "art")}</td><td>${esc(g.name)}${g.kind === "text" ? `<br><small>“${esc(g.text)}” · ${esc(fontOf(g.font).label)} · ${chip(g.color)}</small>` : ""}</td>
<td>${VIEW_LABEL[g.view]} · ${esc(label(g.region))}${inStyle.has(g.region) ? "" : " <em>(bu stilde yok)</em>"}</td><td>${esc(tech(g.technique))}</td>
<td class="n">${cm(g.width)} × ${cm(g.width * g.aspect)} cm</td><td class="n">${cm(g.x)} cm</td><td class="n">${cm(g.y)} cm</td><td class="n">${g.rotation}°</td>
<td>${g.repeat ? `Tekrarlı desen, aralık ${cm(g.repeat.gap)} cm` : ""}${g.hidden ? " Gizli" : ""}</td></tr>`).join("")}
</tbody></table>
<p class="muted">X: ön/arka orta hattan, izleyicinin sağı +. Y: omuz-boyun noktasından (HPS) aşağı. Ölçüler ${SIZES[BASE_SIZE]} beden referans, düz serim.</p>`;

  // 6. measurements
  const rows = pomTable(doc);
  const pomPage = `
<div class="cols2 pom">
  <table class="grid"><thead><tr><th>Kod</th><th>Ölçü noktası</th><th>Nasıl ölçülür</th><th class="n">Tol. ±</th>${SIZES.map((s, i) => `<th class="n${i === BASE_SIZE ? " base" : ""}">${s}</th>`).join("")}</tr></thead>
  <tbody>${rows.map((r) => `<tr><td>${r.code}</td><td>${esc(r.label)}${r.edited ? " *" : ""}</td><td class="how">${esc(r.how)}</td><td class="n">${cm(r.tol)}</td>${r.sizes.map((v, i) => `<td class="n${i === BASE_SIZE ? " base" : ""}">${cm(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>
  <div class="flats">${svgImg(sceneToSvg(measured(doc, rows), `${title} · ölçü noktaları`), "flat")}</div>
</div>
<p class="muted">Ölçüler cm, düz serim. ${SIZES[BASE_SIZE]} değerleri teknik çizimin kendi geometrisinden okunur; * işaretli satırlar elle düzenlendi. Beden farkı satırın derece kuralıdır.</p>`;

  const pages = [summary, flatsPage, bom, cwPage, art, pomPage].map((b, i) => page(i + 1, b)).join("");
  return `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><title>${esc(title)} · Tech pack</title>
<style>${CSS}</style></head><body>${pages}
</body></html>
`;
}

/** Front flat with each measurement drawn as a dimension line + its code letter. */
function measured(doc: StudioDocument, rows: readonly { code: string; at?: number; line?: readonly [readonly [number, number], readonly [number, number]] }[]) {
  const s = buildScene(doc, "front", { notes: false });
  const BLUE = "#2f5bea";
  for (const r of rows) {
    if (!r.line) continue;
    const [a, b] = r.line, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, nx = (-dy / len) * 14, ny = (dx / len) * 14;
    const tick = (p: readonly [number, number]) => `M${p[0] - nx} ${p[1] - ny}L${p[0] + nx} ${p[1] + ny}`;
    const f = r.at ?? 0.5, mx = a[0] + dx * f, my = a[1] + dy * f;
    const items: SceneNode[] = [
      { key: `m${r.code}l`, tag: "path", attrs: { d: `M${a[0]} ${a[1]}L${b[0]} ${b[1]}${tick(a)}${tick(b)}`, fill: "none", stroke: BLUE, strokeWidth: 5, strokeLinecap: "round" } },
      { key: `m${r.code}c`, tag: "path", attrs: { d: `M${mx - 30} ${my}a30 30 0 1 0 60 0a30 30 0 1 0 -60 0Z`, fill: "#ffffff", stroke: BLUE, strokeWidth: 5 } },
      { key: `m${r.code}t`, tag: "text", text: r.code, attrs: { x: mx, y: my + 2, fontSize: 38, fontWeight: 700, fontFamily: "Helvetica, Arial, sans-serif", fill: BLUE, textAnchor: "middle", dominantBaseline: "central" } },
    ];
    s.items.push(...items);
  }
  return s;
}

const CSS = `
@page { size: A4 landscape; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font: 9.5pt/1.4 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #1d1d1f; background: #e9e8e4; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 297mm; height: 210mm; padding: 10mm 12mm 8mm; margin: 6mm auto; background: #fff; display: flex; flex-direction: column; overflow: hidden; break-after: page; box-shadow: 0 2px 10px rgba(0,0,0,.12); }
.page:last-child { break-after: auto; }
@media print { body { background: #fff; } .page { margin: 0; box-shadow: none; } }
header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #1d1d1f; padding-bottom: 2.5mm; margin-bottom: 4mm; }
header .hr { font-weight: 700; font-size: 12pt; }
main { flex: 1; min-height: 0; overflow: hidden; }
footer { display: flex; justify-content: space-between; border-top: 1px solid #ccc; padding-top: 2mm; color: #76746f; font-size: 8pt; }
h1 { font-size: 18pt; margin: 0 0 4mm; } h2 { font-size: 11pt; margin: 3mm 0 2mm; } h3 { font-size: 9.5pt; margin: 3mm 0 1mm; }
.summary h1 { margin: 3mm 0 2mm; }
.flats.hero { grid-template-columns: 1fr 1fr; gap: 6mm; padding: 0 10mm; }
.flats.hero .flat { max-height: 86mm; object-fit: contain; }
.kvcols { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; align-items: start; }
.summary .kv th, .summary .kv td { padding-top: 1mm; padding-bottom: 1mm; }
.cols2 { display: grid; grid-template-columns: 1.15fr 1fr; gap: 8mm; height: 100%; }
.cols2.wide-left { grid-template-columns: 1.6fr 1fr; }
.cols2.pom { grid-template-columns: 1.55fr 1fr; gap: 5mm; height: auto; }
.pom .grid { font-size: 8.5pt; }
.pom .grid th, .pom .grid td { padding: 0.9mm 1.4mm; }
.flats { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; align-content: start; }
.flats.big { grid-template-columns: 1fr 1fr; }
.pom .flats { grid-template-columns: 1fr; }
.flat { width: 100%; display: block; }
table { border-collapse: collapse; width: 100%; }
.kv th { text-align: left; color: #76746f; font-weight: 500; width: 38%; padding: 1.4mm 2mm 1.4mm 0; vertical-align: top; }
.kv td { padding: 1.4mm 0; border-bottom: 1px solid #eee; }
.grid th, .grid td { border: 1px solid #d6d4cf; padding: 1.2mm 1.8mm; text-align: left; vertical-align: top; }
.grid thead th { background: #f1f0ec; font-weight: 650; }
.grid.small { font-size: 8.5pt; }
.grid .n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.grid .base { background: #eef2fd; font-weight: 650; }
.grid .how { color: #555; font-size: 8pt; }
code { font: 8.5pt ui-monospace, "SF Mono", Menlo, monospace; }
.sw { display: inline-block; width: 3.2mm; height: 3.2mm; border: 1px solid rgba(0,0,0,.25); border-radius: 0.8mm; vertical-align: -0.5mm; margin-right: 1.2mm; }
.sw.tonal { background: linear-gradient(135deg, #fff 50%, #888 50%); }
.notes { margin: 0; padding-left: 6mm; } .notes li { margin: 0.8mm 0; }
.muted { color: #76746f; }
.cwthumbs { display: flex; gap: 4mm; margin-bottom: 4mm; }
.cwthumbs figure { margin: 0; width: 46mm; text-align: center; font-weight: 600; }
.thumb { width: 100%; display: block; }
.art .artcell { width: 26mm; background: repeating-conic-gradient(#f2f2f2 0% 25%, #fff 0% 50%) 0 0 / 3mm 3mm; }
.art img.art { max-width: 24mm; max-height: 18mm; display: block; margin: auto; }
`;
