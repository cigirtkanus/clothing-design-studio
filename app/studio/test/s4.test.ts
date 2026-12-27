import { describe, expect, it } from "vitest";
import {
  addColorway, addGraphic, addNote, colorwaysOut, newDocument, noteNumber, paletteOf, removeColorway, removeGraphic, removeNote, renameColorway,
  replaceColor, setRegionColor, setTrim, switchColorway, updateNote, usedColors,
} from "../src/model.ts";
import { designKey, loadStudio, saveStudio } from "../src/io.ts";
import { buildScene, sceneToSvg } from "../src/scene.ts";
import { push, start, undo } from "../src/history.ts";
import type { Graphic } from "../src/graphics.ts";

const txt = { id: "g-1", kind: "text", name: "T", view: "front", region: "body", x: 0, y: 240, width: 200, aspect: 0.2, rotation: 0, hidden: false, locked: false, technique: "screen", repeat: null, text: "X", font: "sans", color: "#141414" } as Graphic;

describe("colorways", () => {
  it("a new design has one colorway made of its colours", () => {
    const d = newDocument();
    expect(d.design.colorways).toHaveLength(1);
    expect(d.design.activeColorway).toBe("c-1");
    expect(d.design.colorways[0].colors["region:body"]).toBe("#c9c7c1");
    expect(d.design.colorways[0].colors.thread).toBe("tonal");
  });
  it("switching restores each colorway's colours (regions, thread, text) and is one undo step", () => {
    let d = addGraphic(newDocument(), txt);
    d = addColorway(d, "Lacivert");
    expect(d.design.activeColorway).toBe("c-2");
    d = setRegionColor(d, ["body", "hood"], "#1c2541");
    d = setTrim(d, "stitch", "thread", "#f3f1ec");
    d = { ...d, design: { ...d.design, graphics: d.design.graphics.map((g) => (g.kind === "text" ? { ...g, color: "#ffffff" } : g)) } };
    const navy = d;
    const grey = switchColorway(navy, "c-1");
    expect(grey.design.regions.body.color).toBe("#c9c7c1");
    expect(grey.design.trims.stitch.thread).toBe("tonal");
    expect((grey.design.graphics[0] as { color: string }).color).toBe("#141414");
    const back = switchColorway(grey, "c-2");
    expect(designKey(back)).toBe(designKey(navy));
    expect(switchColorway(back, "c-2")).toBe(back);                      // already active: no step
    const h = push(start(navy), grey, designKey);
    expect(undo(h).present).toBe(navy);
  });
  it("a part added later takes the current colour in other colorways; deleted graphics drop out", () => {
    let d = addColorway(newDocument());
    d = addGraphic(d, txt);
    const out = colorwaysOut(d);
    expect(out[0].colors["text:g-1"]).toBe("#141414");
    expect(Object.keys(colorwaysOut(removeGraphic(d, "g-1"))[0].colors)).not.toContain("text:g-1");
  });
  it("rename / remove (never the last; removing the active one switches to its neighbour)", () => {
    let d = addColorway(newDocument(), "B");
    d = setRegionColor(d, ["body"], "#000000");
    expect(renameColorway(d, "c-2", "  Siyah ").design.colorways[1].name).toBe("Siyah");
    expect(() => renameColorway(d, "c-2", "  ")).toThrow();
    const r = removeColorway(d, "c-2");
    expect(r.design.colorways.map((c) => c.id)).toEqual(["c-1"]);
    expect(r.design.activeColorway).toBe("c-1");
    expect(r.design.regions.body.color).toBe("#c9c7c1");
    expect(() => removeColorway(r, "c-1")).toThrow();
  });
  it("bulk replace changes a colour everywhere it is used and nothing else", () => {
    const d = setRegionColor(newDocument(), ["hood"], "#1c2541");
    expect(usedColors(d)[0]).toEqual({ hex: "#c9c7c1", count: 8 });
    const r = replaceColor(d, "#c9c7c1", "#2f5bea");
    expect(r.design.regions.body.color).toBe("#2f5bea");
    expect(r.design.regions.cuffLeft.color).toBe("#2f5bea");
    expect(r.design.regions.hood.color).toBe("#1c2541");
    expect(r.design.regions.drawcord.color).toBe("#f3f1ec");
    expect(Object.values(paletteOf(r)).filter((v) => v === "#c9c7c1")).toHaveLength(0);
  });
});

describe("notes", () => {
  it("add / update / remove; numbers count within a view", () => {
    let d = addNote(newDocument(), { id: "n-1", view: "front", x: 10.123, y: 20, text: "Kapüşon çift iğne" });
    d = addNote(d, { id: "n-2", view: "back", x: 0, y: 0, text: "" });
    d = addNote(d, { id: "n-3", view: "front", x: 5, y: 5, text: "x".repeat(400) });
    expect(d.design.notes[0].x).toBe(10.12);
    expect(d.design.notes[2].text).toHaveLength(300);
    expect(noteNumber(d, "n-3")).toBe(2);
    expect(noteNumber(d, "n-2")).toBe(1);
    expect(updateNote(d, "n-1", { x: 50, y: 60 }).design.notes[0]).toMatchObject({ x: 50, y: 60, text: "Kapüşon çift iğne" });
    expect(removeNote(d, "n-1").design.notes.map((n) => n.id)).toEqual(["n-2", "n-3"]);
    expect(() => addNote(d, { id: "n-1", view: "front", x: 0, y: 0, text: "" })).toThrow();
  });
  it("markers are drawn on top with their number and travel into the SVG", () => {
    const d = addNote(addNote(newDocument(), { id: "n-1", view: "front", x: 100, y: 200, text: "A" }), { id: "n-2", view: "front", x: 0, y: 0, text: "B" });
    const s = buildScene(d, "front");
    const last = s.items[s.items.length - 1];
    expect(last.note).toBe("n-2");
    const svg = sceneToSvg(s, "t");
    expect(svg).toMatch(/<g data-note="n-1" transform="translate\(100 200\)">[\s\S]*?>1<\/text>/);
    expect(buildScene(d, "back").items.some((n) => n.note)).toBe(false);
  });
});

describe("file format draft.4", () => {
  let full = addGraphic(newDocument(), txt);
  full = addColorway(full, "Lacivert");
  full = setRegionColor(full, ["body"], "#1c2541");
  full = addNote(full, { id: "n-1", view: "front", x: 120, y: 300, text: "Cep ağzı 2 cm biye" });
  it("round-trips byte-equal with colorways and notes", () => {
    const s = saveStudio(full);
    const r = loadStudio(s);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(saveStudio(r.document)).toBe(s);
      expect(r.document.design.colorways.map((c) => c.name)).toEqual(["Renk 1", "Lacivert"]);
      expect(saveStudio(switchColorway(r.document, "c-1"))).toContain('"region:body": "#1c2541"');
    }
  });
  it("opens draft.3 files with one colorway and no notes", () => {
    const d3 = JSON.parse(saveStudio(setRegionColor(newDocument(), ["body"], "#7a2e3a")));
    d3.schemaVersion = "0.2.0-draft.3";
    delete d3.design.colorways; delete d3.design.activeColorway; delete d3.design.notes;
    const r = loadStudio(JSON.stringify(d3));
    expect(r.ok && r.migratedFrom).toBe("0.2.0-draft.3");
    if (r.ok) { expect(r.document.design.colorways).toHaveLength(1); expect(r.document.design.colorways[0].colors["region:body"]).toBe("#7a2e3a"); }
  });
  it("rejects broken colorways and notes with a readable reason", () => {
    const good = JSON.parse(saveStudio(full));
    const mutate = (f: (d: any) => void) => { const d = structuredClone(good); f(d); return JSON.stringify(d); };
    const cases: [string, string][] = [
      ["Etkin renk seçeneği", mutate((d) => { d.design.activeColorway = "c-9"; })],
      ["yinelenen renk seçeneği", mutate((d) => { d.design.colorways[1].id = "c-1"; })],
      ["geçersiz renk", mutate((d) => { d.design.colorways[0].colors["region:body"] = "navy"; })],
      ["bilinmeyen parça", mutate((d) => { d.design.colorways[0].colors["region:tail"] = "#000000"; })],
      ["Renk seçenekleri listesi", mutate((d) => { d.design.colorways = []; })],
      ["Not n-1 bozuk", mutate((d) => { d.design.notes[0].view = "side"; })],
      ["not kimliği", mutate((d) => { d.design.notes.push({ ...d.design.notes[0] }); })],
    ];
    for (const [msg, text] of cases) {
      const r = loadStudio(text);
      expect(r.ok, msg).toBe(false);
      if (!r.ok) expect(r.error).toContain(msg);
    }
  });
});
