import { describe, expect, it } from "vitest";
import { linkedRegions, newDocument, normalizeHex, setRegionColor } from "../src/model.ts";
import { LIMIT, push, redo, start, undo } from "../src/history.ts";
import { loadStudio, saveStudio } from "../src/io.ts";
import { buildScene, sceneToSvg } from "../src/scene.ts";
import { getTemplate, viewsOf } from "../src/templates/index.ts";
import { defaultTrims } from "../src/trims.ts";

const key = saveStudio;

describe("colour input", () => {
  it("normalizes hex forms and rejects junk", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex(" 1a2B3c ")).toBe("#1a2b3c");
    for (const bad of ["", "#12345", "red", "#ggg000", "#1234567"]) expect(normalizeHex(bad)).toBeNull();
  });
});

describe("document commands", () => {
  it("new hoodie has every template region with its default colour", () => {
    const d = newDocument();
    const t = getTemplate("hoodie");
    expect(Object.keys(d.design.regions)).toEqual(t.regions.map((r) => r.id));
    for (const r of t.regions) expect(d.design.regions[r.id].color).toBe(r.defaultColor);
  });
  it("setRegionColor is pure and touches only the given regions", () => {
    const a = newDocument();
    const b = setRegionColor(a, ["sleeveLeft", "sleeveRight"], "#B3261E");
    expect(a.design.regions.sleeveLeft.color).toBe("#c9c7c1");
    expect(b.design.regions.sleeveLeft.color).toBe("#b3261e");
    expect(b.design.regions.sleeveRight.color).toBe("#b3261e");
    expect(b.design.regions.body).toBe(a.design.regions.body);
    expect(() => setRegionColor(a, ["nope"], "#000000")).toThrow();
    expect(() => setRegionColor(a, ["body"], "blue")).toThrow();
  });
  it("symmetric link follows template pairs", () => {
    expect(linkedRegions("hoodie", "cuffLeft", true)).toEqual(["cuffLeft", "cuffRight"]);
    expect(linkedRegions("hoodie", "cuffLeft", false)).toEqual(["cuffLeft"]);
    expect(linkedRegions("hoodie", "body", true)).toEqual(["body"]);
  });
});

describe("history", () => {
  it("undo returns the exact earlier object; redo the later; new edit clears redo", () => {
    const a = newDocument();
    let h = start(a);
    const b = setRegionColor(a, ["body"], "#141414");
    h = push(h, b, key);
    h = undo(h);
    expect(h.present).toBe(a);
    h = redo(h);
    expect(h.present).toBe(b);
    h = undo(h);
    h = push(h, setRegionColor(a, ["hood"], "#141414"), key);
    expect(h.future.length).toBe(0);
  });
  it("a byte-equal change is not a step", () => {
    const a = newDocument();
    const h = push(start(a), setRegionColor(a, ["body"], a.design.regions.body.color), key);
    expect(h.past.length).toBe(0);
    expect(h.present).toBe(a);
  });
  it("history is bounded", () => {
    let h = start(newDocument());
    for (let i = 0; i < LIMIT + 20; i++) h = push(h, setRegionColor(h.present, ["body"], "#" + i.toString(16).padStart(6, "0")), key);
    expect(h.past.length).toBe(LIMIT);
  });
});

describe("save / open", () => {
  it("round-trips byte-equal and is deterministic", () => {
    const d = setRegionColor(newDocument(), ["hood", "pocket"], "#1c2541");
    const s = saveStudio(d);
    const r = loadStudio(s);
    expect(r.ok).toBe(true);
    if (r.ok) expect(saveStudio(r.document)).toBe(s);
    expect(saveStudio(JSON.parse(JSON.stringify(d)))).toBe(s);
  });
  it("rejects broken files with a readable reason", () => {
    const good = JSON.parse(saveStudio(newDocument()));
    const cases: [string, unknown][] = [
      ["JSON", "{"],
      ["Studio", { ...good, format: "x" }],
      ["sürüm", { ...good, schemaVersion: "9" }],
      ["şablon", { ...good, design: { ...good.design, template: "kimono" } }],
      ["Bilinmeyen bölge", { ...good, design: { ...good.design, regions: { ...good.design.regions, tail: { color: "#000000" } } } }],
      ["Geçersiz renk", { ...good, design: { ...good.design, regions: { ...good.design.regions, body: { color: "black" } } } }],
    ];
    for (const [msg, v] of cases) {
      const r = loadStudio(typeof v === "string" ? v : JSON.stringify(v));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain(msg);
    }
  });
  it("fills a region missing from an older file with its default", () => {
    const raw = JSON.parse(saveStudio(newDocument()));
    delete raw.design.regions.drawcord;
    const r = loadStudio(JSON.stringify(raw));
    expect(r.ok && r.document.design.regions.drawcord.color).toBe("#f3f1ec");
  });
});

describe("hoodie template and scene", () => {
  const t = getTemplate("hoodie");
  const ids = new Set(t.regions.map((r) => r.id));
  // every combination of style options (2^6) with both cord shapes / tips
  const combos: Record<string, string>[] = [{}];
  for (const o of t.options) combos.splice(0, combos.length, ...combos.flatMap((c) => o.choices.map((ch) => ({ ...c, [o.id]: ch.id }))));
  it("pairs are mutual; in every style each drawn region is known and probed; every region is drawn in some style", () => {
    for (const r of t.regions) if (r.pair) expect(t.regions.find((x) => x.id === r.pair)?.pair).toBe(r.id);
    expect(combos).toHaveLength(64);
    const drawn = new Set<string>();
    for (const style of combos) for (const tip of ["metal", "plastic", "knot"]) {
      const trims = { ...defaultTrims(), drawcord: { shape: "flat", tip } };
      { const b = viewsOf("hoodie", { style, trims }); for (const v of [b.front, b.back]) {
        for (const s of v.shapes) { expect(ids.has(s.region)).toBe(true); drawn.add(s.region); }
        for (const s of v.shapes) expect(v.probes[s.region], `${JSON.stringify(style)} ${s.region}`).toBeDefined();
        for (const s of [...v.shapes, ...v.details]) expect(s.d).not.toMatch(/NaN|undefined/);
        for (const p of v.presets) expect(v.shapes.some((s) => s.region === p.region)).toBe(true);
      } }
    }
    expect([...drawn].sort()).toEqual([...ids].sort());
  });
  it("front view puts the wearer's left sleeve on the viewer's right, back view on the left", () => {
    const v = viewsOf("hoodie", newDocument().design);
    expect(v.front.probes.sleeveLeft[0]).toBeGreaterThan(0);
    expect(v.back.probes.sleeveLeft[0]).toBeLessThan(0);
  });
  it("exported SVG carries the chosen colours and real-size mm dimensions", () => {
    const d = setRegionColor(newDocument(), ["hood"], "#e0662a");
    const svg = sceneToSvg(buildScene(d, "front"), "test");
    expect(svg).toContain('width="1400mm" height="1150mm"');
    expect(svg).toMatch(/data-region="hood"[^>]*fill="#e0662a"/);
    expect(svg).not.toMatch(/NaN|undefined|vector-effect/);
    expect(svg).toMatch(/data-region="body"[^>]*stroke-width="2.24"/);
    const back = sceneToSvg(buildScene(d, "back"), "test");
    expect(back).not.toContain('data-region="pocket"');
  });
});
