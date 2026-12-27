import { describe, expect, it } from "vitest";
import { addColorway, addGraphic, addNote, newDocument, pomTable, setMeta, setPom, setRegionColor, setStyle, SCHEMA_VERSION } from "../src/model.ts";
import { loadStudio, saveStudio } from "../src/io.ts";
import { artworkSvg } from "../src/scene.ts";
import { TECHPACK_PAGES, techpackHtml } from "../src/techpack.ts";
import type { Asset, Graphic } from "../src/graphics.ts";

const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const asset: Asset = { id: "a-0011223344556677", name: "logo.png", mime: "image/png", data: PNG_1PX, px: [200, 100] };
const logo = { id: "g-1", kind: "image", name: "Logo", view: "front", region: "body", x: 110, y: 190, width: 90, aspect: 0.5, rotation: 0, hidden: false, locked: false, technique: "embroidery", repeat: null, asset: asset.id } as Graphic;
const txt = { id: "g-2", kind: "text", name: "Sırt yazısı", view: "back", region: "body", x: 0, y: 160, width: 300, aspect: 0.2, rotation: 0, hidden: false, locked: false, technique: "screen", repeat: { gap: 20 }, text: "STUDIO", font: "sans", color: "#141414" } as Graphic;

describe("measurement table (POM)", () => {
  it("base values come from the flat geometry and change with the fit", () => {
    const reg = pomTable(newDocument()), ovr = pomTable(setStyle(newDocument(), "fit", "oversized"));
    const chest = (rows: typeof reg) => rows.find((r) => r.id === "chest")!;
    expect(chest(reg).base).toBe(590);
    expect(chest(reg).sizes).toEqual([540, 565, 590, 615, 640, 665]);
    expect(chest(ovr).base).toBe(678);
    expect(reg.find((r) => r.id === "length")!.base).toBe(722);
    expect(reg.some((r) => r.id === "zip")).toBe(false);
    expect(pomTable(setStyle(newDocument(), "closure", "fullZip")).some((r) => r.id === "zip")).toBe(true);
    expect(pomTable(setStyle(newDocument(), "pocket", "none")).some((r) => r.id === "pocketWidth")).toBe(false);
  });
  it("edits override base / grade; setting the drawing's value back drops the edit", () => {
    let d = setPom(newDocument(), "chest", "base", 600);
    d = setPom(d, "chest", "grade", 30);
    const r = pomTable(d).find((x) => x.id === "chest")!;
    expect(r.sizes).toEqual([540, 570, 600, 630, 660, 690]);
    expect(r.edited).toBe(true);
    expect(setPom(setPom(d, "chest", "base", 590), "chest", "grade", 25).design.pom).toEqual({ base: {}, grade: {} });
    expect(() => setPom(d, "inseam", "base", 1)).toThrow();
  });
});

describe("meta + file format draft.5", () => {
  const full = setPom(setMeta(addGraphic(newDocument(), logo, asset), { name: " Basic Hoodie ", styleNo: "HD-001", season: "SS27", brand: "Studio" }), "length", "base", 700);
  it("meta is trimmed; round-trip is byte-equal", () => {
    expect(full.design.meta.name).toBe("Basic Hoodie");
    const s = saveStudio(full);
    expect(JSON.parse(s).schemaVersion).toBe(SCHEMA_VERSION);
    const r = loadStudio(s);
    expect(r.ok && saveStudio(r.document)).toBe(s);
  });
  it("opens draft.4 files with empty meta and no edits", () => {
    const d4 = JSON.parse(saveStudio(newDocument())); d4.schemaVersion = "0.2.0-draft.4"; delete d4.design.meta; delete d4.design.pom;
    const r = loadStudio(JSON.stringify(d4));
    expect(r.ok && r.migratedFrom).toBe("0.2.0-draft.4");
    if (r.ok) expect(r.document.design.meta.name).toBe("");
  });
  it("rejects broken meta / measurements", () => {
    const good = JSON.parse(saveStudio(full));
    const bad = (f: (d: any) => void) => { const d = structuredClone(good); f(d); const r = loadStudio(JSON.stringify(d)); return r.ok ? "" : r.error; };
    expect(bad((d) => { d.design.meta.name = "x".repeat(99); })).toContain("Model bilgisi");
    expect(bad((d) => { d.design.pom.base.chest = -5; })).toContain("Ölçü tablosunda");
    expect(bad((d) => { delete d.design.pom; })).toContain("Ölçü tablosu bozuk");
  });
});

describe("tech pack", () => {
  let d = addGraphic(addGraphic(newDocument(), logo, asset), txt);
  d = setMeta(d, { name: "Basic <Hoodie>", styleNo: "HD-001", season: "SS27", brand: "Studio" });
  d = addNote(d, { id: "n-1", view: "front", x: 200, y: 300, text: "Yan dikiş flatlock" });
  d = addColorway(d, "Lacivert");
  d = setRegionColor(d, ["body", "hood"], "#1c2541");
  const html = techpackHtml(d, { date: "7 Aralık 2026" });
  it("has every page, the header on each, escaped text and no broken values", () => {
    expect(html.match(/<section class="page">/g)).toHaveLength(TECHPACK_PAGES.length);
    for (const p of TECHPACK_PAGES) expect(html).toContain(`<div class="hr">${p}</div>`);
    expect(html).toContain("Basic &lt;Hoodie&gt;");
    expect(html).not.toContain("<Hoodie>");
    expect(html).toContain("Sayfa 6 / 6");
    expect(html).not.toMatch(/undefined|NaN/);
  });
  it("lists fabrics, trims, colorways, artwork and measurements", () => {
    expect(html).toMatch(/French terry \(3 iplik\)<\/td><td>%100 pamuk<\/td><td class="n">330<\/td><td>Gövde, Kapüşon, Sol kol, Sağ kol, Kanguru cep/);
    expect(html).toContain("Ribana 2x1");
    expect(html).toContain("Kapüşon ipi");
    expect(html).toContain("<th>Renk 1</th><th>Lacivert</th>");
    expect(html).toContain("<code>#1c2541</code> · Lacivert");
    expect(html).toMatch(/B1<\/td>.*Logo.*Nakış.*9,0 × 4,5 cm.*11,0 cm.*19,0 cm/s);
    expect(html).toContain("Tekrarlı desen, aralık 2,0 cm");
    expect(html).toMatch(/Göğüs genişliği \(1\/2\)<\/td>.*<td class="n base">59,0<\/td>/s);
    expect(html).toContain('<li value="1">Yan dikiş flatlock</li>');
  });
  it("print file of a graphic is its real size in mm (a repeat tile includes the gap)", () => {
    expect(artworkSvg(d, d.design.graphics[0])).toMatch(/viewBox="0 0 90 45" width="90mm" height="45mm"/);
    expect(artworkSvg(d, d.design.graphics[1])).toMatch(/viewBox="0 0 320 80" width="320mm" height="80mm"/);
  });
});
