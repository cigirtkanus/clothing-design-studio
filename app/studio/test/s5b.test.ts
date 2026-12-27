import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addColorway, addGraphic, newDocument, setMeta, setRegionColor } from "../src/model.ts";
import { loadStudio } from "../src/io.ts";
import { zip } from "../src/zip.ts";
import { packageFiles, printPx, promptMd, slug, specJson } from "../src/package.ts";
import type { Graphic } from "../src/graphics.ts";

const txt = { id: "g-1", kind: "text", name: "Sırt yazısı", view: "back", region: "body", x: 0, y: 160, width: 300, aspect: 0.2, rotation: 0, hidden: false, locked: false, technique: "screen", repeat: null, text: "STUDIO", font: "sans", color: "#141414" } as Graphic;
let d = addGraphic(setMeta(newDocument(), { name: "Basic Hoodie", styleNo: "HD-001" }), txt);
d = setRegionColor(addColorway(d, "Lacivert Şık"), ["body"], "#1c2541");

describe("zip writer", () => {
  it("is read back by the system unzip with identical bytes", () => {
    const dir = mkdtempSync(join(tmpdir(), "fds-zip-"));
    writeFileSync(join(dir, "a.zip"), zip({ "cizim/on.txt": "Merhaba ğüş", "b/bin.dat": new Uint8Array([0, 1, 2, 255]) }));
    expect(execFileSync("unzip", ["-tq", join(dir, "a.zip")]).toString()).toMatch(/No errors/);
    execFileSync("unzip", ["-q", join(dir, "a.zip"), "-d", join(dir, "x")]);
    expect(readFileSync(join(dir, "x", "cizim/on.txt"), "utf8")).toBe("Merhaba ğüş");
    expect([...readFileSync(join(dir, "x", "b/bin.dat"))]).toEqual([0, 1, 2, 255]);
  });
  it("flags UTF-8 names (read correctly by Python's zipfile)", () => {
    const dir = mkdtempSync(join(tmpdir(), "fds-zip-"));
    writeFileSync(join(dir, "u.zip"), zip({ "çizim/ön.txt": "x" }));
    expect(execFileSync("python3", ["-I", "-c", "import sys,zipfile;print(zipfile.ZipFile(sys.argv[1]).namelist()[0])", join(dir, "u.zip")]).toString().trim()).toBe("çizim/ön.txt");
  });
  it("is byte-reproducible for a fixed date", () => {
    expect(zip({ a: "x" })).toEqual(zip({ a: "x" }));
  });
});

describe("production package", () => {
  const files = packageFiles(d, "7 Aralık 2026");
  it("has design, tech pack, spec, prompt, flats per colorway and prints", () => {
    expect(Object.keys(files).sort()).toEqual([
      "baskilar/B1-sirt-yazisi.svg", "cizimler/lacivert-sik-arka.svg", "cizimler/lacivert-sik-on.svg", "cizimler/renk-1-arka.svg", "cizimler/renk-1-on.svg",
      "hd-001.studio.json", "prompt.md", "spec.json", "techpack.html",
    ]);
    const r = loadStudio(files["hd-001.studio.json"]);
    expect(r.ok).toBe(true);
    expect(files["cizimler/renk-1-on.svg"]).toContain('fill="#c9c7c1"');
    expect(files["cizimler/lacivert-sik-on.svg"]).toContain('fill="#1c2541"');
  });
  it("spec.json carries placement and graded measurements", () => {
    const s = specJson(d, "x");
    expect(s.prints[0]).toMatchObject({ code: "B1", file: "baskilar/B1-sirt-yazisi.svg", widthMm: 300, heightMm: 60, yFromHpsMm: 160, text: "STUDIO" });
    expect(s.measurements.points.find((p) => p.id === "chest")!.values).toMatchObject({ XS: 540, M: 590, XXL: 665 });
    expect(s.colorways.map((c) => c.name)).toEqual(["Renk 1", "Lacivert Şık"]);
    expect(JSON.stringify(s)).not.toMatch(/undefined|NaN|null,"label"/);
  });
  it("prompt names color, fabric and artwork", () => {
    const p = promptMd(d);
    expect(p).toContain("Lacivert (#1c2541)");
    expect(p).toContain("French terry");
    expect(p).toContain('"STUDIO" on the back, 30 cm wide, 16 cm below the shoulder');
  });
  it("slug + print raster size", () => {
    expect(slug("Sırt Yazısı · Ön!")).toBe("sirt-yazisi-on");
    expect(slug("···", "baski")).toBe("baski");
    expect(printPx(90, 45)).toEqual([1063, 531]);
    expect(Math.max(...printPx(1500, 400))).toBe(8000);
  });
});
