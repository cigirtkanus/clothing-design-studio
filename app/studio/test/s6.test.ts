import { describe, expect, it } from "vitest";
import { addColorway, addGraphic, newDocument, pomTable, setPom, setRegionColor, setStyle, switchColorway, switchTemplate } from "../src/model.ts";
import { loadStudio, saveStudio } from "../src/io.ts";
import { buildScene, sceneToSvg } from "../src/scene.ts";
import { techpackHtml } from "../src/techpack.ts";
import { packageFiles } from "../src/package.ts";
import { defaultTrims } from "../src/trims.ts";
import { TEMPLATE_IDS, getTemplate, viewsOf } from "../src/templates/index.ts";
import type { Graphic } from "../src/graphics.ts";

const text = (id: string, region: string, view: "front" | "back" = "front") =>
  ({ id, kind: "text", name: id, view, region, x: 0, y: 260, width: 240, aspect: 0.2, rotation: 0, hidden: false, locked: false, technique: "screen", repeat: null, text: "X", font: "sans", color: "#141414" }) as Graphic;

describe.each(TEMPLATE_IDS.filter((id) => id !== "hoodie"))("template %s", (id) => {
  const t = getTemplate(id), ids = new Set(t.regions.map((r) => r.id));
  const combos: Record<string, string>[] = [{}];
  for (const o of t.options) combos.splice(0, combos.length, ...combos.flatMap((c) => o.choices.map((ch) => ({ ...c, [o.id]: ch.id }))));
  it("every style: regions known + probed, presets on drawn pieces, no NaN; every region drawn in some style", () => {
    for (const r of t.regions) if (r.pair) expect(t.regions.find((x) => x.id === r.pair)?.pair).toBe(r.id);
    const drawn = new Set<string>();
    for (const style of combos) {
      const b = viewsOf(id, { style, trims: defaultTrims() });
      for (const v of [b.front, b.back]) {
        for (const s of v.shapes) { expect(ids.has(s.region)).toBe(true); drawn.add(s.region); expect(v.probes[s.region], `${JSON.stringify(style)} ${s.region}`).toBeDefined(); }
        for (const s of [...v.shapes, ...v.details]) expect(s.d).not.toMatch(/NaN|undefined|Infinity/);
        for (const p of v.presets) expect(v.shapes.some((s) => s.region === p.region && !(s.kind === "fill" && s.inside))).toBe(true);
      }
      const codes = b.poms.map((p) => p.code);
      expect(new Set(codes).size).toBe(codes.length);
      for (const p of b.poms) { expect(p.base).toBeGreaterThan(0); expect(Number.isFinite(p.base)).toBe(true); }
    }
    expect([...drawn].sort()).toEqual([...ids].sort());
  });
  it("saves and opens byte-equal; tech pack + package have no broken values", () => {
    const d = addGraphic(newDocument(id), text("g-1", "body"));
    const s = saveStudio(d), r = loadStudio(s);
    expect(r.ok && saveStudio(r.document)).toBe(s);
    expect(techpackHtml(d, { date: "x" })).not.toMatch(/undefined|NaN/);
    for (const [k, v] of Object.entries(packageFiles(d, "x"))) expect(v, k).not.toMatch(/undefined|NaN/);
  });
});

describe("product-specific geometry", () => {
  it("measurements follow the product and style", () => {
    const val = (d: ReturnType<typeof newDocument>, pid: string) => pomTable(d).find((p) => p.id === pid)?.base;
    expect(val(newDocument("tshirt"), "chest")).toBe(524);
    expect(val(setStyle(newDocument("tshirt"), "fit", "oversized"), "chest")).toBe(600);
    expect(val(setStyle(newDocument("tshirt"), "neck", "vneck"), "frontDrop")).toBe(190);
    expect(val(newDocument("tank"), "strap")).toBe(72);
    expect(val(newDocument("tank"), "sleeve")).toBeUndefined();
    expect(val(newDocument("longsleeve"), "cuffHeight")).toBe(65);
    expect(val(setStyle(newDocument("longsleeve"), "cuff", "hemmed"), "cuffHeight")).toBeUndefined();
    expect(val(newDocument("sweatshirt"), "ribHeight")).toBe(65);
  });
  it("a chest print never lands on the inside of the back seen through the neckline", () => {
    const d = addGraphic(newDocument("tshirt"), text("g-1", "body"));
    const svg = sceneToSvg(buildScene(d, "front"), "t");
    expect(svg).toContain('clip-path="url(#pclip-front-body)"');
    const clip = /<clipPath id="pclip-front-body">([\s\S]*?)<\/clipPath>/.exec(svg)![1];
    expect(clip.match(/<path/g)).toHaveLength(1);
  });
});

describe("switching product keeps the design", () => {
  let d = setStyle(newDocument("hoodie"), "fit", "oversized");
  d = setRegionColor(d, ["body", "hood", "sleeveLeft", "sleeveRight"], "#1c2541");
  d = addGraphic(addGraphic(d, text("g-1", "body")), text("g-2", "hood", "back"));
  d = setPom(d, "chest", "base", 700);
  d = setRegionColor(addColorway(d, "Zeytin"), ["body"], "#556b2f");
  const tee = switchTemplate(d, "tshirt");
  it("same pieces keep colour + fabric, new pieces take the body colour, prints on missing pieces go", () => {
    expect(tee.design.template).toBe("tshirt");
    expect(tee.design.regions.body.color).toBe("#556b2f");
    expect(tee.design.regions.body.fabric).toBe("frenchTerry");
    expect(tee.design.regions.collar.color).toBe("#556b2f");
    expect(tee.design.regions.sleeveLeft.color).toBe("#1c2541");
    expect(tee.design.style.fit).toBe("oversized");
    expect(tee.design.graphics.map((g) => g.id)).toEqual(["g-1"]);
    expect(tee.design.pom).toEqual({ base: {}, grade: {} });
  });
  it("colorways are mapped too, and the result saves/opens", () => {
    const back = switchColorway(tee, "c-1");
    expect(back.design.regions.body.color).toBe("#1c2541");
    expect(back.design.regions.collar.color).toBe("#1c2541");
    const s = saveStudio(tee), r = loadStudio(s);
    expect(r.ok && saveStudio(r.document)).toBe(s);
    expect(switchTemplate(tee, "tshirt")).toBe(tee);
    const again = switchTemplate(tee, "hoodie");
    expect(again.design.regions.hood.color).toBe("#556b2f");
    expect(again.design.regions.drawcord.color).toBe("#f3f1ec");
  });
});
