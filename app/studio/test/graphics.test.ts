import { describe, expect, it } from "vitest";
import { addGraphic, newDocument, removeGraphic, reorderGraphic, updateGraphic } from "../src/model.ts";
import { designKey, loadStudio, saveStudio } from "../src/io.ts";
import { buildScene, sceneToSvg } from "../src/scene.ts";
import { corners, nextGraphicId, normAngle, type Asset, type Graphic } from "../src/graphics.ts";
import { viewsOf } from "../src/templates/index.ts";

const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const asset: Asset = { id: "a-0011223344556677", name: "logo.png", mime: "image/png", data: PNG_1PX, px: [200, 100] };
const logo = (over: Partial<Graphic> = {}): Graphic => ({
  id: "g-1", kind: "image", name: "Logo", view: "front", region: "body", x: 110, y: 190, width: 90, aspect: 0.5, rotation: 0,
  hidden: false, locked: false, technique: "screen", repeat: null, asset: asset.id, ...over,
} as Graphic);
const text = (over: Partial<Graphic> = {}): Graphic => ({
  id: "g-2", kind: "text", name: "Yazı", view: "back", region: "body", x: 0, y: 160, width: 300, aspect: 0.2, rotation: 0,
  hidden: false, locked: false, technique: "dtg", repeat: null, text: "STUDIO & <CO>", font: "sans", color: "#141414", ...over,
} as Graphic);

describe("graphics commands", () => {
  it("add / update / remove are pure; the asset goes with its last graphic", () => {
    const a = newDocument();
    const b = addGraphic(a, logo(), asset);
    expect(a.design.graphics).toHaveLength(0);
    expect(b.design.assets[asset.id]).toBe(asset);
    const c = updateGraphic(b, "g-1", { width: 120.456, rotation: 370 });
    expect(c.design.graphics[0].width).toBe(120.46);
    expect(c.design.graphics[0].rotation).toBe(10);
    expect(b.design.graphics[0].width).toBe(90);
    const d = removeGraphic(c, "g-1");
    expect(d.design.graphics).toHaveLength(0);
    expect(Object.keys(d.design.assets)).toEqual([]);
  });
  it("clamps sizes, rejects programming errors", () => {
    const b = addGraphic(newDocument(), logo(), asset);
    expect(updateGraphic(b, "g-1", { width: 1 }).design.graphics[0].width).toBe(5);
    expect(updateGraphic(b, "g-1", { width: 99999 }).design.graphics[0].width).toBe(1500);
    expect(() => updateGraphic(b, "g-1", { region: "tail" })).toThrow();
    expect(() => updateGraphic(b, "g-1", { text: "x" })).toThrow();
    expect(() => updateGraphic(b, "g-9", { x: 1 })).toThrow();
    expect(() => addGraphic(b, logo())).toThrow();                       // duplicate id
    expect(() => addGraphic(newDocument(), logo())).toThrow();           // asset missing
  });
  it("reorder swaps only within the same view", () => {
    let d = addGraphic(newDocument(), logo(), asset);
    d = addGraphic(d, text());                                           // back view
    d = addGraphic(d, logo({ id: "g-3", x: 0 }));
    const up = reorderGraphic(d, "g-1", 1);
    expect(up.design.graphics.map((g) => g.id)).toEqual(["g-3", "g-2", "g-1"]);
    expect(reorderGraphic(up, "g-1", 1)).toBe(up);                      // already on top
  });
  it("ids and geometry helpers", () => {
    expect(nextGraphicId([{ id: "g-2" }, { id: "g-10" }])).toBe("g-11");
    expect(normAngle(-190)).toBe(170);
    expect(normAngle(180)).toBe(180);
    expect(corners({ x: 10, y: 20, width: 90, aspect: 0.5, rotation: 0 })).toEqual([[-35, -2.5], [55, -2.5], [55, 42.5], [-35, 42.5]]);
    const r = corners({ x: 0, y: 0, width: 100, aspect: 0.2, rotation: 90 });
    expect(r[0][0]).toBeCloseTo(10); expect(r[0][1]).toBeCloseTo(-50);
  });
});

describe("file format draft.2", () => {
  const full = addGraphic(addGraphic(newDocument(), logo({ repeat: { gap: 12 } }), asset), text());
  it("round-trips byte-equal with graphics and embedded assets", () => {
    const s = saveStudio(full);
    const r = loadStudio(s);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(saveStudio(r.document)).toBe(s); expect(r.migratedFrom).toBeUndefined(); }
    expect(designKey(full)).not.toContain("base64");                     // undo key stays cheap
  });
  it("opens draft.1 files (no graphics) and reports the migration", () => {
    const old = { format: "fds-studio", schemaVersion: "0.2.0-draft.1", design: { template: "hoodie", regions: { body: { color: "#141414" } } } };
    const r = loadStudio(JSON.stringify(old));
    expect(r.ok && r.migratedFrom).toBe("0.2.0-draft.1");
    if (r.ok) { expect(r.document.design.graphics).toEqual([]); expect(r.document.design.regions.body.color).toBe("#141414"); }
  });
  it("rejects broken graphics with a readable reason", () => {
    const good = JSON.parse(saveStudio(full));
    const mutate = (f: (d: any) => void) => { const d = structuredClone(good); f(d); return JSON.stringify(d); };
    const cases: [string, string][] = [
      ["bölge", mutate((d) => { d.design.graphics[0].region = "tail"; })],
      ["boyut", mutate((d) => { d.design.graphics[0].width = 0; })],
      ["görsel bulunamadı", mutate((d) => { d.design.graphics[0].asset = "a-missing"; })],
      ["verisi bozuk", mutate((d) => { d.design.assets[asset.id].data = "javascript:alert(1)"; })],
      ["yazı tipi", mutate((d) => { d.design.graphics[1].font = "comic"; })],
      ["yinelenen", mutate((d) => { d.design.graphics[1].id = "g-1"; })],
      ["baskı tekniği", mutate((d) => { d.design.graphics[0].technique = "laser"; })],
    ];
    for (const [msg, text] of cases) {
      const r = loadStudio(text);
      expect(r.ok, msg).toBe(false);
      if (!r.ok) expect(r.error).toContain(msg);
    }
  });
});

describe("scene with graphics", () => {
  it("draws a graphic right after its host region, clipped to it, with exact mm size", () => {
    const d = addGraphic(newDocument(), logo(), asset);
    const s = buildScene(d, "front");
    const i = s.items.findIndex((n) => n.graphic === "g-1");
    const body = s.items.findIndex((n) => n.region === "body");
    expect(i).toBeGreaterThan(body);
    expect(i).toBeLessThan(s.items.findIndex((n) => n.region === "hood"));   // hood (and cords) cover chest prints
    const svg = sceneToSvg(s, "t");
    expect(svg).toContain('clip-path="url(#clip-front-body)"');
    expect(svg).toMatch(/<image x="-45" y="-22.5" width="90" height="45" href="data:image\/png;base64,[^"]+" preserveAspectRatio="none" xlink:href=/);
    expect(svg).toContain('transform="translate(110 190) rotate(0)"');
    expect(buildScene(d, "back").items.some((n) => n.graphic)).toBe(false);
  });
  it("hidden graphics are not drawn; locked ones are not clickable on screen", () => {
    const d = addGraphic(newDocument(), logo({ hidden: true }), asset);
    expect(buildScene(d, "front").items.some((n) => n.graphic)).toBe(false);
    const l = buildScene(addGraphic(newDocument(), logo({ locked: true }), asset), "front").items.find((n) => n.graphic);
    expect(l?.attrs.pointerEvents).toBe("none");
  });
  it("text is escaped and stretched to its exact width; repeat tiles the region", () => {
    const d = addGraphic(addGraphic(newDocument(), text()), logo({ view: "back", repeat: { gap: 10 } }), asset);
    const svg = sceneToSvg(buildScene(d, "back"), "t");
    expect(svg).toContain(">STUDIO &amp; &lt;CO></text>");
    expect(svg).toMatch(/textLength="300" lengthAdjust="spacingAndGlyphs"/);
    expect(svg).toMatch(/<pattern id="rep-back-g-1" patternUnits="userSpaceOnUse" x="65" y="167.5" width="100" height="55"/);
    const body = viewsOf("hoodie", newDocument().design).back.shapes.find((s) => s.region === "body")!;
    expect(svg).toContain(`d="${body.d}" fill="url(#rep-back-g-1)"`);
    expect(svg).not.toMatch(/NaN|undefined|pointer-events/);
  });
});
