// Production package: everything a factory, a print shop or an AI tool needs, as plain files. Pure (no DOM): the UI
// only adds the 300 dpi PNG renders of the prints, which need a browser canvas.
import { BASE_SIZE, SIZES, applyPalette, colorwaysOut, noteNumber, pomTable, type StudioDocument } from "./model.ts";
import { saveStudio } from "./io.ts";
import { artworkSvg, buildScene, sceneToSvg } from "./scene.ts";
import { techpackHtml } from "./techpack.ts";
import { getTemplate, visibleRegions, VIEW_LABEL } from "./templates/index.ts";
import { fabricOf } from "./fabrics.ts";
import { TRIMS, finishHex } from "./trims.ts";
import { WASHES } from "./finish.ts";
import { TECHNIQUES } from "./graphics.ts";
import { PALETTE } from "./palette.ts";

const TR: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", İ: "i", Ö: "o", Ş: "s", Ü: "u" };
/** ASCII file-name part: "Sırt yazısı" -> "sirt-yazisi". */
export const slug = (s: string, fallback = "x") =>
  s.replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => TR[c]).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || fallback;

export const packageBase = (doc: StudioDocument) => slug(doc.design.meta.styleNo || doc.design.meta.name, "tasarim");

/** 300 dpi raster size of a print file (px), capped so a huge repeat tile stays practical. */
export const PRINT_DPI = 300, MAX_PRINT_PX = 8000;
export function printPx(widthMm: number, heightMm: number): [number, number] {
  const k = Math.min(PRINT_DPI / 25.4, MAX_PRINT_PX / Math.max(widthMm, heightMm));
  return [Math.max(1, Math.round(widthMm * k)), Math.max(1, Math.round(heightMm * k))];
}

export const printName = (doc: StudioDocument, i: number) => `B${i + 1}-${slug(doc.design.graphics[i].name, "baski")}`;
const colorName = (hex: string) => (hex === "tonal" ? "ton sür ton" : PALETTE.find((p) => p.hex === hex)?.name ?? hex);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Machine-readable specification (mm, kg-free; colors as hex). */
export function specJson(doc: StudioDocument, date: string) {
  const d = doc.design, t = getTemplate(d.template), inStyle = visibleRegions(d.template, d);
  const regions = t.regions.filter((r) => inStyle.has(r.id));
  return {
    format: "fds-studio-spec", version: 1, date,
    meta: d.meta,
    product: { template: d.template, name: t.name, style: Object.fromEntries(t.options.map((o) => [o.id, { value: d.style[o.id], label: o.choices.find((c) => c.id === d.style[o.id])?.label }])) },
    parts: regions.map((r) => {
      const s = d.regions[r.id];
      return { id: r.id, label: r.label, color: s.color, ...(s.fabric ? { fabric: s.fabric, fabricLabel: fabricOf(s.fabric)?.label, gsm: s.gsm, composition: s.composition } : { trim: true }) };
    }),
    trims: TRIMS.filter((x) => x.applies(d.style)).map((x) => ({ id: x.id, label: x.label, ...d.trims[x.id], ...(x.id === "hardware" ? { hex: finishHex(d.trims.hardware.finish) } : {}) })),
    finish: { ...d.finish, label: WASHES.find((w) => w.id === d.finish.wash)?.label },
    colorways: colorwaysOut(doc).map((c) => ({ id: c.id, name: c.name, active: c.id === d.activeColorway, colors: c.colors })),
    prints: d.graphics.map((g, i) => ({
      code: `B${i + 1}`, file: `baskilar/${printName(doc, i)}.svg`, name: g.name, kind: g.kind, view: g.view, part: g.region,
      technique: g.technique, widthMm: r1(g.width), heightMm: r1(g.width * g.aspect),
      xFromCenterMm: r1(g.x), yFromHpsMm: r1(g.y), rotationDeg: g.rotation, repeatGapMm: g.repeat?.gap ?? null, hidden: g.hidden,
      ...(g.kind === "text" ? { text: g.text, font: g.font, color: g.color } : {}),
    })),
    notes: d.notes.map((n) => ({ number: noteNumber(doc, n.id), view: n.view, xMm: r1(n.x), yMm: r1(n.y), text: n.text })),
    measurements: { unit: "mm", baseSize: SIZES[BASE_SIZE], sizes: SIZES, points: pomTable(doc).map((r) => ({ code: r.code, id: r.id, label: r.label, how: r.how, tolerance: r.tol, grade: r.grade, edited: r.edited, values: Object.fromEntries(SIZES.map((s, i) => [s, r.sizes[i]])) })) },
  };
}

/** A plain-language brief an AI tool (or a person) can act on: product shot prompt + the facts behind it. */
export function promptMd(doc: StudioDocument): string {
  const d = doc.design, t = getTemplate(d.template), inStyle = visibleRegions(d.template, d);
  const opt = (id: string) => t.options.find((o) => o.id === id)?.choices.find((c) => c.id === d.style[id])?.label.toLowerCase() ?? "";
  const body = d.regions.body, fab = body.fabric ? fabricOf(body.fabric) : undefined;
  const wash = d.finish.wash === "none" ? "" : `, ${WASHES.find((w) => w.id === d.finish.wash)!.label.toLowerCase()} finish`;
  const details = t.regions.filter((r) => inStyle.has(r.id) && r.id !== "body" && d.regions[r.id].color !== body.color)
    .map((r) => `${r.label.toLowerCase()} ${colorName(d.regions[r.id].color)}`);
  const prints = d.graphics.filter((g) => !g.hidden).map((g) => `${TECHNIQUES.find((x) => x.id === g.technique)?.label.toLowerCase()} "${g.kind === "text" ? g.text : g.name}" on the ${VIEW_LABEL[g.view] === "Ön" ? "front" : "back"}, ${r1(g.width / 10)} cm wide, ${r1(g.y / 10)} cm below the shoulder${g.repeat ? " (all-over repeat)" : ""}`);
  const title = d.meta.name || t.name;
  const lines = [
    `# ${title}${d.meta.styleNo ? ` · ${d.meta.styleNo}` : ""}`,
    "",
    "## Ürün fotoğrafı istemi",
    "",
    "```",
    `Studio product photo of a ${opt("fit")} ${t.name.toLowerCase()} in ${colorName(body.color)} (${body.color})${fab ? `, ${fab.label} ${body.gsm} gsm, ${body.composition}` : ""}${wash}.`,
    `Style: ${t.options.map((o) => `${o.label.toLowerCase()}: ${opt(o.id)}`).join("; ")}.`,
    ...(details.length ? [`Details: ${details.join(", ")}.`] : []),
    ...(prints.length ? [`Artwork: ${prints.join("; ")}.`] : []),
    "Flat lay and on-model front view, soft even light, plain light-grey background, true-to-spec colors, no extra logos.",
    "```",
    "",
    "## Kaynak dosyalar",
    "",
    "- `spec.json`: makinece okunur tam tanım (parçalar, kumaş, aksesuar, renk seçenekleri, baskı yerleri mm, ölçü tablosu).",
    "- `techpack.html`: üretim dosyası; tarayıcıda açıp Yazdır → PDF.",
    "- `cizimler/`: her renk seçeneği için ön/arka teknik çizim (SVG, mm ölçekli).",
    "- `baskilar/`: her baskı/nakış gerçek boyutta (SVG 1:1 mm, PNG 300 dpi şeffaf).",
    `- \`${packageBase(doc)}.studio.json\`: Studio'da yeniden açılabilir tasarım.`,
    "",
  ];
  return lines.join("\n");
}

/** Every text/vector file of the package, keyed by path inside the archive. */
export function packageFiles(doc: StudioDocument, date: string): Record<string, string> {
  const base = packageBase(doc), files: Record<string, string> = {};
  files[`${base}.studio.json`] = saveStudio(doc);
  files["techpack.html"] = techpackHtml(doc, { date });
  files["spec.json"] = JSON.stringify(specJson(doc, date), null, 2) + "\n";
  files["prompt.md"] = promptMd(doc);
  const used = new Set<string>();
  for (const c of colorwaysOut(doc)) {
    let s = slug(c.name, "renk");
    while (used.has(s)) s += "-2";
    used.add(s);
    const cd = applyPalette(doc, c.colors);
    for (const v of ["front", "back"] as const) files[`cizimler/${s}-${v === "front" ? "on" : "arka"}.svg`] = sceneToSvg(buildScene(cd, v, { notes: false }), `${c.name} · ${VIEW_LABEL[v]}`);
  }
  doc.design.graphics.forEach((g, i) => { files[`baskilar/${printName(doc, i)}.svg`] = artworkSvg(doc, g); });
  return files;
}
