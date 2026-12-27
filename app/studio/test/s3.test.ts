import { describe, expect, it } from "vitest";
import { inflateSync } from "node:zlib";
import { SCHEMA_VERSION, copyFabric, fabricGroup, newDocument, setFinish, setRegionColor, setRegionFabric, setRegionSpec, setStyle, setTrim } from "../src/model.ts";
import { designKey, loadStudio, saveStudio } from "../src/io.ts";
import { buildScene, sceneToSvg } from "../src/scene.ts";
import { push, start, undo } from "../src/history.ts";
import { encodeGrayPng } from "../src/png.ts";
import { abrasionMask, washMask } from "../src/finish.ts";
import { FABRICS } from "../src/fabrics.ts";

const svgOf = (d = newDocument(), view: "front" | "back" = "front") => sceneToSvg(buildScene(d, view), "t");

describe("fabric commands", () => {
  it("a new document carries library fabric specs on garment pieces only", () => {
    const r = newDocument().design.regions;
    expect(r.body).toEqual({ color: "#c9c7c1", fabric: "frenchTerry", gsm: 330, composition: "%100 pamuk" });
    expect(r.cuffLeft.fabric).toBe("rib");
    expect(r.drawcord).toEqual({ color: "#f3f1ec" });
  });
  it("changing fabric resets weight and content; spec edits are clamped; trims refuse fabric", () => {
    const a = setRegionFabric(newDocument(), ["sleeveLeft", "sleeveRight"], "fleece");
    expect(a.design.regions.sleeveLeft).toEqual({ color: "#c9c7c1", fabric: "fleece", gsm: 320, composition: "%80 pamuk %20 polyester" });
    const b = setRegionSpec(a, ["sleeveLeft"], { gsm: 5, composition: "  %100 organik pamuk  " });
    expect(b.design.regions.sleeveLeft.gsm).toBe(20);
    expect(b.design.regions.sleeveLeft.composition).toBe("%100 organik pamuk");
    expect(setRegionSpec(a, ["body"], { gsm: 99999 }).design.regions.body.gsm).toBe(1000);
    expect(() => setRegionFabric(a, ["drawcord"], "jersey")).toThrow();
    expect(() => setRegionFabric(a, ["body"], "silk")).toThrow();
    // colour keeps the fabric
    expect(setRegionColor(a, ["sleeveLeft"], "#000000").design.regions.sleeveLeft.fabric).toBe("fleece");
  });
  it("copying a fabric carries weight and content, keeps colours", () => {
    const a = setRegionSpec(setRegionFabric(setRegionColor(newDocument(), ["hood"], "#000000"), ["body"], "fleece"), ["body"], { gsm: 360 });
    const b = copyFabric(a, "body", ["hood"]);
    expect(b.design.regions.hood).toEqual({ color: "#000000", fabric: "fleece", gsm: 360, composition: "%80 pamuk %20 polyester" });
    expect(() => copyFabric(a, "body", ["zipTape"])).toThrow();
  });
  it("fabric groups follow the template defaults", () => {
    expect(fabricGroup("hoodie", "body").sort()).toEqual(["body", "hood", "pocket", "sleeveLeft", "sleeveRight"]);
    expect(fabricGroup("hoodie", "hemRib").sort()).toEqual(["cuffLeft", "cuffRight", "hemRib"]);
    expect(fabricGroup("hoodie", "zipTape")).toEqual([]);
  });
  it("every command is one undo step", () => {
    const d = newDocument();
    const steps = [
      setRegionFabric(d, ["body"], "pique"), setRegionSpec(d, ["body"], { gsm: 400 }), setStyle(d, "closure", "fullZip"),
      setTrim(d, "stitch", "type", "double"), setFinish(d, { wash: "acid" }), setFinish(d, { intensity: 0.3 }),
    ];
    for (const next of steps) {
      const h = push(start(d), next, designKey);
      expect(h.past).toHaveLength(1);
      expect(undo(h).present).toBe(d);
    }
  });
});

describe("style, trims, finish commands", () => {
  it("validate their input", () => {
    const d = newDocument();
    expect(setStyle(d, "pocket", "kangaroo")).toBe(d);                       // same choice: no new document
    expect(() => setStyle(d, "pocket", "patch")).toThrow();
    expect(() => setStyle(d, "collar", "x")).toThrow();
    expect(setTrim(d, "stitch", "thread", "#ff0000").design.trims.stitch.thread).toBe("#ff0000");
    expect(() => setTrim(d, "stitch", "thread", "red")).toThrow();
    expect(() => setTrim(d, "zipper", "type", "velcro")).toThrow();
    const f = setFinish(d, { intensity: 1.7, abrasion: -1, seed: 123.6 }).design.finish;
    expect(f).toEqual({ wash: "none", intensity: 1, seed: 124, abrasion: 0 });
    expect(() => setFinish(d, { wash: "bleach" as never })).toThrow();
  });
});

describe("file format: S3 fields", () => {
  let full = newDocument();
  full = setRegionFabric(full, ["body"], "fleece");
  full = setRegionSpec(full, ["body"], { gsm: 350, composition: "%70 pamuk %30 polyester" });
  full = setStyle(setStyle(full, "closure", "fullZip"), "fit", "oversized");
  full = setTrim(setTrim(full, "zipper", "type", "metal"), "stitch", "thread", "#e0662a");
  full = setFinish(full, { wash: "stone", intensity: 0.45, seed: 77, abrasion: 0.3 });
  it("round-trips byte-equal", () => {
    const s = saveStudio(full);
    const r = loadStudio(s);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(saveStudio(r.document)).toBe(s); expect(r.migratedFrom).toBeUndefined(); }
    expect(JSON.parse(s).schemaVersion).toBe(SCHEMA_VERSION);
  });
  it("opens draft.2 files with default fabrics, style, trims and finish", () => {
    const old = { format: "fds-studio", schemaVersion: "0.2.0-draft.2", design: { template: "hoodie", regions: { body: { color: "#141414" } }, graphics: [], assets: {} } };
    const r = loadStudio(JSON.stringify(old));
    expect(r.ok && r.migratedFrom).toBe("0.2.0-draft.2");
    if (r.ok) {
      expect(r.document.design.regions.body).toEqual({ color: "#141414", fabric: "frenchTerry", gsm: 330, composition: "%100 pamuk" });
      expect(saveStudio(r.document)).toBe(saveStudio(setRegionColor(newDocument(), ["body"], "#141414")));
    }
  });
  it("rejects broken S3 fields with a readable reason", () => {
    const good = JSON.parse(saveStudio(full));
    const mutate = (f: (d: any) => void) => { const d = structuredClone(good); f(d); return JSON.stringify(d); };
    const cases: [string, string][] = [
      ["Bilinmeyen kumaş", mutate((d) => { d.design.regions.body.fabric = "silk"; })],
      ["ağırlığı", mutate((d) => { d.design.regions.body.gsm = 5000; })],
      ["Geçersiz stil", mutate((d) => { d.design.style.pocket = "patch"; })],
      ["Bilinmeyen stil", mutate((d) => { d.design.style.collar = "polo"; })],
      ["Geçersiz aksesuar", mutate((d) => { d.design.trims.stitch.thread = "red"; })],
      ["Bilinmeyen aksesuar", mutate((d) => { d.design.trims.rivet = {}; })],
      ["Yıkama", mutate((d) => { d.design.finish.intensity = 2; })],
      ["Yıkama", mutate((d) => { d.design.finish.wash = "bleach"; })],
    ];
    for (const [msg, text] of cases) {
      const r = loadStudio(text);
      expect(r.ok, msg).toBe(false);
      if (!r.ok) expect(r.error).toContain(msg);
    }
  });
});

describe("scene: fabrics, style, trims, finish", () => {
  it("each fabric piece gets its texture pattern, rotated along the sleeve grain", () => {
    const s = buildScene(newDocument(), "front");
    expect(s.defs).toContain('<pattern id="tex-frenchTerry-0"');
    expect(s.defs).toContain('<pattern id="tex-rib-m28"');
    expect(s.defs).toContain('patternTransform="rotate(-28)"');
    expect(svgOf()).toContain('fill="url(#tex-rib-0)"');                       // hem rib
    const all = new Set(FABRICS.map((f) => f.id));
    expect(all.size).toBe(FABRICS.length);
  });
  it("style options change the drawing", () => {
    const d = newDocument();
    expect(svgOf(d)).not.toContain('data-region="zipTape"');
    expect(svgOf(setStyle(d, "closure", "fullZip"))).toContain('data-region="zipTape"');
    expect(svgOf(setStyle(d, "pocket", "none"))).not.toContain('data-region="pocket"');
    expect(svgOf(setStyle(d, "hood", "single"))).not.toContain('data-region="hoodLining"');
    expect(svgOf(setStyle(d, "drawcord", "no"))).not.toContain('data-region="drawcord"');
    expect(svgOf(setStyle(d, "flagLabel", "hem"), "back")).toContain('data-region="flagLabel"');
    const wide = (x: string) => Number(/data-region="body" d="M0 95[^"]*?L(\d+(\.\d+)?) /.exec(x)?.[1] ?? 0);
    expect(svgOf(setStyle(d, "fit", "oversized"))).not.toBe(svgOf(d));
    expect(wide(svgOf(d))).toBeGreaterThan(0);
  });
  it("a graphic on a piece the style removes is kept but not drawn", async () => {
    const { addGraphic } = await import("../src/model.ts");
    const t = { id: "g-1", kind: "text", name: "T", view: "front", region: "pocket", x: 0, y: 515, width: 100, aspect: 0.2, rotation: 0, hidden: false, locked: false, technique: "screen", repeat: null, text: "X", font: "sans", color: "#000000" } as const;
    const d = setStyle(addGraphic(newDocument(), t), "pocket", "none");
    expect(d.design.graphics).toHaveLength(1);
    expect(buildScene(d, "front").items.some((n) => n.graphic)).toBe(false);
  });
  it("stitch type and thread colour drive the topstitching; hardware finish colours metal parts", () => {
    const tonal = svgOf();
    expect(tonal).toMatch(/stroke="#1d1d1f" stroke-opacity="0.6" stroke-width="1.4" stroke-dasharray="4 3"/);
    const n = (x: string) => (x.match(/stroke-dasharray="4 3"/g) ?? []).length;
    const dbl = svgOf(setTrim(newDocument(), "stitch", "type", "double"));
    expect(n(dbl)).toBe(2 * n(tonal));
    expect(svgOf(setTrim(newDocument(), "stitch", "type", "flatlock"))).toContain('stroke-width="5" stroke-dasharray="1 1.8"');
    expect(svgOf(setTrim(newDocument(), "stitch", "thread", "#e0662a"))).toContain('stroke="#e0662a" stroke-opacity="1"');
    expect(svgOf(setTrim(newDocument(), "hardware", "finish", "brass"))).toContain('fill="#c4a55c"');
    const zip = setStyle(newDocument(), "closure", "fullZip");
    expect(svgOf(setTrim(zip, "zipper", "type", "metal"))).toMatch(/stroke="#c3c6ca" stroke-width="6.5" stroke-dasharray="2.2 1.6"/);
  });
  it("washes and abrasion are masked overlays, deterministic per seed, and travel into the SVG file", () => {
    expect(svgOf()).not.toContain("<mask");
    const d = setFinish(newDocument(), { wash: "acid", intensity: 0.5, abrasion: 0.4, seed: 3 });
    const svg = svgOf(d);
    expect(svg).toMatch(/<mask id="wash-front" maskUnits="userSpaceOnUse"[^>]*>\s*<image [^>]*href="data:image\/png;base64,/);
    expect(svg).toContain('fill="#ffffff" fill-opacity="0.4" mask="url(#wash-front)"');
    expect(svg).toContain('mask="url(#abr-front)"');
    expect(svg).toMatch(/<g clip-path="url\(#clip-front-body\)">\s*<rect /);
    expect(svg).not.toContain('clip-path="url(#clip-front-zipTape)"');
    const box = [-700, -390, 1400, 1150] as const;
    expect(washMask("acid", 3, box).href).toBe(washMask("acid", 3, [...box] as never).href);
    expect(washMask("acid", 4, box).href).not.toBe(washMask("acid", 3, box).href);
    expect(abrasionMask(3, box).width).toBeGreaterThanOrEqual(1400);
  });
});

describe("png encoder", () => {
  it("writes a valid grayscale PNG whose pixels inflate back", () => {
    const w = 300, h = 250, px = new Uint8Array(w * h).map((_, i) => (i * 7) % 256);
    const png = encodeGrayPng(w, h, px);
    expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const dv = new DataView(png.buffer);
    expect(dv.getUint32(16)).toBe(w); expect(dv.getUint32(20)).toBe(h);
    const idatLen = dv.getUint32(33);
    const raw = inflateSync(png.slice(41, 41 + idatLen));
    expect(raw.length).toBe((w + 1) * h);
    expect(raw[1 + 5]).toBe(px[5]);
    expect(raw[(w + 1) * 100 + 1 + 17]).toBe(px[w * 100 + 17]);
  });
});
