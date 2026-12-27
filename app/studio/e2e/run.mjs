// S1 browser evidence: serves dist/ with `vite preview`, drives headless Chromium with REAL mouse and keyboard.
// Run `npm run e2e` (builds first). Writes result/e2e.json and result/*.png. Exit 0 only if every check passes.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { chromium } from "playwright";
import { scan } from "./a11y.mjs";

/** Minimal RGB PNG: orange field with a white bar (a stand-in logo). */
function makePng(w, h) {
  const row = Buffer.alloc(1 + w * 3), raw = [];
  for (let y = 0; y < h; y++) {
    row[0] = 0;
    for (let x = 0; x < w; x++) {
      const bar = y > h * 0.4 && y < h * 0.6 && x > w * 0.6 && x < w * 0.9;
      row.set(bar ? [255, 255, 255] : [224, 102, 42], 1 + x * 3);
    }
    raw.push(Buffer.from(row));
  }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(raw))), chunk("IEND", Buffer.alloc(0))]);
}

const PORT = 4180, URL_ = `http://localhost:${PORT}/?e2e=1`;
const OUT = new URL("../result/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
const checks = [], log = [];
const check = (name, ok, observed = {}) => { checks.push({ name, ok: !!ok, observed }); console.log(`${ok ? "PASS" : "FAIL"} ${name} :: ${JSON.stringify(observed)}`); };
let browser;
const finish = async (code) => {
  try { await browser?.close(); } finally { server.kill(); }
  writeFileSync(OUT + "e2e.json", JSON.stringify({ checks, log }, null, 2) + "\n");
  process.exit(code);
};

try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL_)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => log.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") log.push("console.error: " + m.text()); });
  await page.goto(URL_);
  await page.waitForFunction(() => window.__studio && window.__studio.clientPoint("body"));
  await page.screenshot({ path: OUT + "01-start.png" });

  const saved = () => page.evaluate(() => window.__studio.saved());
  const fill = (region) => page.evaluate((r) => document.querySelector(`.drawing [data-region="${r}"]`)?.getAttribute(r === "drawcord" ? "stroke" : "fill"), region);
  const point = (region) => page.evaluate((r) => window.__studio.clientPoint(r), region);
  const click = async (region) => { const p = await point(region); await page.mouse.click(p.x, p.y); };
  const regionAt = (p) => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-region]")?.getAttribute("data-region") ?? null, p);
  const initial = await saved();
  const DEFAULT = JSON.parse(initial).design.regions;

  // 1. every region's probe hits that region on screen (front and back): geometry and paint order are right
  for (const view of ["Ön", "Arka"]) {
    await page.getByRole("tab", { name: view }).click();
    const regions = await page.evaluate(() => [...new Set([...document.querySelectorAll(".drawing [data-region]")].map((e) => e.getAttribute("data-region")))]);
    const misses = [];
    for (const r of regions) { const got = await regionAt(await point(r)); if (got !== r) misses.push([r, got]); }
    check(`${view}: each region is hit at its probe point (${regions.length} regions)`, misses.length === 0 && regions.length >= 6, { regions, misses });
  }
  await page.getByRole("tab", { name: "Ön" }).click();

  // 2. real click selects the sleeve; palette colours both sleeves (symmetric default)
  await click("sleeveLeft");
  const title = await page.locator(".inspector .title").textContent();
  check("click on drawing selects the region (inspector + list)", title === "Sol kol" && (await page.locator('[data-region-button="sleeveLeft"][aria-pressed="true"]').count()) === 1, { title });
  await page.getByRole("button", { name: "Renk: Kırmızı" }).click();
  check("palette colours both sleeves (symmetric)", (await fill("sleeveLeft")) === "#b3261e" && (await fill("sleeveRight")) === "#b3261e", { l: await fill("sleeveLeft"), r: await fill("sleeveRight") });

  // 3. hood via typed HEX + Enter; cord via list button + palette
  await click("hood");
  const hex = page.getByRole("textbox", { name: "HEX renk kodu" });
  await hex.click(); await hex.press("ControlOrMeta+a"); await page.keyboard.type("1C2541"); await page.keyboard.press("Enter");
  check("typed HEX colours the hood", (await fill("hood")) === "#1c2541", { hood: await fill("hood") });
  await hex.click(); await hex.press("ControlOrMeta+a"); await page.keyboard.type("zz"); await page.keyboard.press("Enter");
  check("invalid HEX shows an error and changes nothing", (await page.getByText("Geçerli bir HEX değil").count()) === 1 && (await fill("hood")) === "#1c2541");
  await page.locator('[data-region-button="drawcord"]').click();
  await page.getByRole("button", { name: "Renk: Turuncu" }).click();
  check("list selection + palette colours the drawcord", (await fill("drawcord")) === "#e0662a", { cord: await fill("drawcord") });
  check("HEX field shows the new colour at once (no sync lag)", (await hex.inputValue()) === "#e0662a", { hex: await hex.inputValue() });
  // a typed but uncommitted HEX must not leak into the next region clicked on the drawing
  await hex.click(); await hex.press("ControlOrMeta+a"); await page.keyboard.type("00ff00");
  const before = await saved();
  await click("pocket");
  check("uncommitted HEX is dropped when another region is clicked", (await saved()) === before && (await fill("pocket")) === DEFAULT.pocket.color && (await hex.inputValue()) === DEFAULT.pocket.color, { pocket: await fill("pocket"), hex: await hex.inputValue() });
  await page.locator('[data-region-button="drawcord"]').click();
  await page.screenshot({ path: OUT + "02-coloured-front.png" });

  // 4. undo / redo with the keyboard and the toolbar
  await page.locator(".paper").click({ position: { x: 8, y: 8 } });   // focus leaves the HEX field
  await page.keyboard.press("ControlOrMeta+z");
  check("Ctrl/Cmd+Z undoes the last change (cord back to default)", (await fill("drawcord")) === DEFAULT.drawcord.color && (await fill("hood")) === "#1c2541", { cord: await fill("drawcord") });
  await page.keyboard.press("ControlOrMeta+Shift+z");
  check("Ctrl/Cmd+Shift+Z redoes it", (await fill("drawcord")) === "#e0662a");
  await page.getByRole("button", { name: /Geri al/ }).click();
  await page.getByRole("button", { name: /Geri al/ }).click();
  check("two toolbar undos: hood back to default, sleeves still red", (await fill("hood")) === DEFAULT.hood.color && (await fill("sleeveLeft")) === "#b3261e", { hood: await fill("hood") });
  await page.getByRole("button", { name: /Yinele/ }).click();
  await page.getByRole("button", { name: /Yinele/ }).click();
  const designed = await saved();
  check("redo restores the full design", JSON.parse(designed).design.regions.drawcord.color === "#e0662a" && JSON.parse(designed).design.regions.hood.color === "#1c2541");

  // 5. save (Ctrl/Cmd+S) -> new -> open (file chooser) gives the same design
  const [dl] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("ControlOrMeta+s")]);
  const file = OUT + "saved.studio.json";
  await dl.saveAs(file);
  check("Ctrl/Cmd+S downloads the document bytes", readFileSync(file, "utf8") === designed, { name: dl.suggestedFilename() });
  await page.getByRole("button", { name: "Yeni", exact: true }).click();
  check("Yeni resets to defaults", (await saved()) === initial);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Aç", exact: true }).click()]);
  await chooser.setFiles(file);
  await page.waitForFunction((s) => window.__studio.saved() === s, designed);
  check("Aç restores the same design (bytes and drawing)", (await saved()) === designed && (await fill("hood")) === "#1c2541" && (await fill("sleeveRight")) === "#b3261e");

  // 6. a broken file is refused with a visible error and the design is unchanged
  const bad = OUT + "broken.studio.json";
  writeFileSync(bad, JSON.stringify({ format: "fds-studio", schemaVersion: "0.2.0-draft.1", design: { template: "hoodie", regions: { body: { color: "black" } } } }));
  const [chooser2] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("ControlOrMeta+o")]);
  await chooser2.setFiles(bad);
  await page.getByRole("alert").waitFor();
  check("broken file: visible error, design unchanged", (await page.getByRole("alert").textContent()).includes("Geçersiz renk") && (await saved()) === designed);
  await page.screenshot({ path: OUT + "03-open-error.png" });

  // 7. autosave survives a reload
  await page.reload();
  await page.waitForFunction(() => window.__studio && window.__studio.clientPoint("body"));
  check("reload restores the autosaved design", (await saved()) === designed);

  // 8. back view + exports
  await page.getByRole("tab", { name: "Arka" }).click();
  await click("hood");
  check("back view: clicking the hood selects it", (await page.locator(".inspector .title").textContent()) === "Kapüşon");
  await page.screenshot({ path: OUT + "04-back.png" });
  const [svgDl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "SVG", exact: true }).click()]);
  await svgDl.saveAs(OUT + "export-back.svg");
  const svgText = readFileSync(OUT + "export-back.svg", "utf8");
  const svgOk = await page.evaluate((t) => { const d = new DOMParser().parseFromString(t, "image/svg+xml"); return !d.querySelector("parsererror") && d.documentElement.getAttribute("width"); }, svgText);
  check("SVG export parses, has real mm size and the design colours", svgOk === "1400mm" && svgText.includes('fill="#1c2541"') && !svgText.includes('data-region="pocket"'), { name: svgDl.suggestedFilename(), svgOk });
  const [pngDl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PNG", exact: true }).click()]);
  await pngDl.saveAs(OUT + "export-back.png");
  const png = readFileSync(OUT + "export-back.png");
  const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
  check("PNG export is a 2400 px wide PNG", png.subarray(1, 4).toString() === "PNG" && w === 2400 && h === Math.round(2400 * 1150 / 1400), { w, h, bytes: png.length });

  // ======================= S2 · graphics & text =======================
  await page.getByRole("tab", { name: "Ön" }).click();
  const G = (id) => page.evaluate((i) => window.__studio.graphic(i), id);
  const scale = () => page.evaluate(() => window.__studio.pxPerMm());
  const toClient = (x, y) => page.evaluate(([a, b]) => window.__studio.toClient(a, b), [x, y]);
  const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
  const blur = async () => { const tpb = page.locator(".tp-bar > div > b"); await ((await tpb.count()) ? tpb : page.locator(".topbar .brand")).click(); };
  const keyUndo = async () => { await blur(); await page.keyboard.press("ControlOrMeta+z"); };
  const logoPng = OUT + "logo.png";
  writeFileSync(logoPng, makePng(400, 200));

  // A/B. import a logo, one click to the left-chest preset: 90 mm wide on screen and in the exported SVG (±1 mm)
  const [imgChooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "+ Görsel" }).click()]);
  await imgChooser.setFiles(logoPng);
  await page.waitForFunction(() => window.__studio.graphic("g-1"));
  check("PNG logo imported, selected, aspect from pixels", (await G("g-1")).aspect === 0.5 && (await page.locator('[data-layer="g-1"][aria-pressed="true"]').count()) === 1, await G("g-1"));
  await page.getByRole("button", { name: "Sol göğüs", exact: true }).click();
  const lc = await G("g-1");
  const k = await scale();
  const box = await page.locator('.drawing [data-graphic="g-1"] image').boundingBox();
  const centre = await toClient(110, 190);
  const onScreen = { widthMm: box.width / k, heightMm: box.height / k, dxMm: (box.x + box.width / 2 - centre[0]) / k, dyMm: (box.y + box.height / 2 - centre[1]) / k };
  check("ACCEPTANCE: left chest logo is 90 mm wide on screen (±1 mm), centred at X 110 / Y 190", lc.region === "body" && lc.width === 90 && near(onScreen.widthMm, 90) && near(onScreen.heightMm, 45) && near(onScreen.dxMm, 0) && near(onScreen.dyMm, 0), onScreen);
  await page.screenshot({ path: OUT + "05-left-chest.png" });
  const [svgF] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "SVG", exact: true }).click()]);
  await svgF.saveAs(OUT + "export-front.svg");
  const frontSvg = readFileSync(OUT + "export-front.svg", "utf8");
  const inSvg = await page.evaluate((t) => {
    const d = new DOMParser().parseFromString(t, "image/svg+xml");
    const g = d.querySelector('[data-graphic="g-1"]'), img = g?.querySelector("image");
    return { parse: !d.querySelector("parsererror"), width: img?.getAttribute("width"), x: img?.getAttribute("x"), transform: g?.querySelector("g")?.getAttribute("transform"), clip: g?.getAttribute("clip-path") };
  }, frontSvg);
  check("ACCEPTANCE: exported SVG has the logo at 90 mm, translate(110 190), clipped to the body", inSvg.parse && inSvg.width === "90" && inSvg.x === "-45" && inSvg.transform === "translate(110 190) rotate(0)" && inSvg.clip === "url(#clip-front-body)", inSvg);

  // D. typed width, one undo
  const wField = page.getByRole("textbox", { name: "Genişlik" });
  await wField.click(); await wField.press("ControlOrMeta+a"); await page.keyboard.type("120"); await page.keyboard.press("Enter");
  check("typed width 120 mm", (await G("g-1")).width === 120);
  await keyUndo();
  check("undo returns to 90 mm", (await G("g-1")).width === 90);

  // E. real mouse move drag (one undo step)
  const c0 = await toClient(110, 190);
  await page.mouse.move(c0[0], c0[1]); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(c0[0] + 5 * i, c0[1] + 4 * i);
  await page.mouse.up();
  const moved = await G("g-1"), k2 = await scale();
  check("drag moves the logo by the mouse distance (±1 mm)", near(moved.x, 110 + 40 / k2) && near(moved.y, 190 + 32 / k2), { x: moved.x, y: moved.y, expect: [110 + 40 / k2, 190 + 32 / k2] });
  await keyUndo();
  check("one undo puts the dragged logo back", (await G("g-1")).x === 110 && (await G("g-1")).y === 190);

  // F. scale from a corner handle
  const h2 = await page.locator('[data-handle="scale-2"]').boundingBox();
  const hc = [h2.x + h2.width / 2, h2.y + h2.height / 2];
  const target = [c0[0] + 1.5 * (hc[0] - c0[0]), c0[1] + 1.5 * (hc[1] - c0[1])];
  await page.mouse.move(hc[0], hc[1]); await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(hc[0] + (target[0] - hc[0]) * i / 6, hc[1] + (target[1] - hc[1]) * i / 6);
  await page.mouse.up();
  check("corner handle scales uniformly (x1.5 -> 135 mm ±1)", near((await G("g-1")).width, 135), { width: (await G("g-1")).width });
  await keyUndo();

  // G. rotate handle: +30° around the centre
  const rh = await page.locator('[data-handle="rotate"]').boundingBox();
  const rc = [rh.x + rh.width / 2, rh.y + rh.height / 2];
  const R = Math.hypot(rc[0] - c0[0], rc[1] - c0[1]), a0 = Math.atan2(rc[1] - c0[1], rc[0] - c0[0]);
  await page.mouse.move(rc[0], rc[1]); await page.mouse.down();
  for (let i = 1; i <= 6; i++) { const a = a0 + (Math.PI / 6) * i / 6; await page.mouse.move(c0[0] + R * Math.cos(a), c0[1] + R * Math.sin(a)); }
  await page.mouse.up();
  check("rotate handle turns the logo 30° (±1°)", near((await G("g-1")).rotation, 30), { rotation: (await G("g-1")).rotation });
  await keyUndo();

  // H. arrow keys nudge 1 mm / 10 mm
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("Shift+ArrowDown");
  check("arrow keys nudge 1 mm and Shift 10 mm", (await G("g-1")).x === 111 && (await G("g-1")).y === 200);
  await page.keyboard.press("ControlOrMeta+z"); await page.keyboard.press("ControlOrMeta+z");

  // I. text
  await page.getByRole("button", { name: "+ Metin" }).click();
  await page.waitForFunction(() => window.__studio.graphic("g-2"));
  const tField = page.getByRole("textbox", { name: "Yazı" });
  await tField.click(); await tField.press("ControlOrMeta+a"); await page.keyboard.type("STUDIO"); await page.keyboard.press("Enter");
  await page.getByRole("combobox", { name: "Yazı tipi" }).selectOption({ label: "Serif" });
  await page.getByRole("button", { name: "Renk: Kırmızı" }).click();
  const t = await G("g-2");
  const tEl = await page.evaluate(() => { const e = document.querySelector('.drawing [data-graphic="g-2"] text'); return { text: e?.textContent, len: e?.getAttribute("textLength"), fill: e?.getAttribute("fill"), family: e?.getAttribute("font-family") }; });
  check("text: typed content, serif font, red, stretched to its mm width", t.text === "STUDIO" && t.font === "serif" && t.color === "#b3261e" && tEl.text === "STUDIO" && tEl.len === String(t.width) && tEl.family.startsWith("Georgia"), { t: { text: t.text, font: t.font, width: t.width }, tEl });

  // J. layers: hide / lock
  await page.getByRole("button", { name: "Gizle: Metin" }).click();
  check("hide: text not drawn", (await page.locator('.drawing [data-graphic="g-2"]').count()) === 0 && (await G("g-2")).hidden);
  await page.getByRole("button", { name: "Göster: Metin" }).click();
  await page.getByRole("button", { name: "Kilitle: logo" }).click();
  const lockedAt = await toClient(110, 190);
  await page.mouse.move(lockedAt[0], lockedAt[1]); await page.mouse.down(); await page.mouse.move(lockedAt[0] + 60, lockedAt[1] + 60, { steps: 5 }); await page.mouse.up();
  check("lock: dragging does not move it (click passes to the body)", (await G("g-1")).x === 110 && (await page.locator(".inspector .title").textContent()) === "Gövde", {});
  await page.getByRole("button", { name: "Kilidi aç: logo" }).click();

  // K. order
  await page.locator('[data-layer="g-1"]').click();
  await page.getByRole("button", { name: "Öne getir" }).click();
  check("bring forward: logo now drawn after the text", JSON.parse(await saved()).design.graphics.map((g) => g.id).join() === "g-2,g-1");

  // L. repeat pattern
  await page.getByRole("checkbox", { name: "Tekrarlı desen (bölgeyi döşe)" }).check();
  const rep = await page.evaluate(() => ({ pattern: !!document.querySelector('.drawing pattern#rep-front-g-1 image'), fill: document.querySelector('.drawing [data-graphic="g-1"] path')?.getAttribute("fill") }));
  check("repeat: logo tiles the body via an SVG pattern", rep.pattern && rep.fill === "url(#rep-front-g-1)", rep);
  await page.screenshot({ path: OUT + "06-repeat.png" });
  await page.getByRole("checkbox", { name: "Tekrarlı desen (bölgeyi döşe)" }).uncheck();

  // M. drag across garment pieces re-hosts the graphic (body -> left sleeve)
  const from = await toClient(110, 190), to = await page.evaluate(() => window.__studio.clientPoint("sleeveLeft"));
  await page.mouse.move(from[0], from[1]); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps: 10 }); await page.mouse.up();
  check("dragging onto the sleeve moves the print to the sleeve region", (await G("g-1")).region === "sleeveLeft", { region: (await G("g-1")).region });
  await keyUndo();

  // N. save -> new -> open: same bytes, assets embedded
  const withGraphics = await saved();
  const [dl2] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("ControlOrMeta+s")]);
  await dl2.saveAs(OUT + "graphics.studio.json");
  await page.getByRole("button", { name: "Yeni", exact: true }).click();
  const [ch3] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Aç", exact: true }).click()]);
  await ch3.setFiles(OUT + "graphics.studio.json");
  await page.waitForFunction((s) => window.__studio.saved() === s, withGraphics);
  check("save/open round-trip with graphics is byte-equal and redraws them", readFileSync(OUT + "graphics.studio.json", "utf8") === withGraphics && (await page.locator('.drawing [data-graphic]').count()) === 2 && withGraphics.includes('"data": "data:image/png;base64,'));

  // O. an S1 (draft.1) file still opens
  writeFileSync(OUT + "s1-draft1.studio.json", JSON.stringify({ format: "fds-studio", schemaVersion: "0.2.0-draft.1", design: { template: "hoodie", regions: { body: { color: "#1f4d3a" } } } }));
  const [ch4] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("ControlOrMeta+o")]);
  await ch4.setFiles(OUT + "s1-draft1.studio.json");
  await page.waitForFunction(() => JSON.parse(window.__studio.saved()).design.regions.body.color === "#1f4d3a");
  check("draft.1 file opens (migrated, user told)", (await page.getByRole("status").textContent()).includes("eski sürüm 0.2.0-draft.1"), { notice: await page.getByRole("status").textContent() });
  await keyUndo();
  check("undo after open returns the graphics design", (await saved()) === withGraphics);

  // P. PNG export contains the print (pixel at the left-chest logo is the logo colour, not the body)
  const [pngF] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PNG", exact: true }).click()]);
  await pngF.saveAs(OUT + "export-front.png");
  const px = await page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext("2d"); g.drawImage(bmp, 0, 0);
    const at = (x, y) => Array.from(g.getImageData(Math.round((x + 700) / 1400 * bmp.width), Math.round((y + 390) / 1150 * bmp.height), 1, 1).data.slice(0, 3));
    return { logo: at(110 - 30, 190), body: at(200, 330) };
  }, readFileSync(OUT + "export-front.png").toString("base64"));
  check("PNG export includes the logo (orange at the left chest)", px.logo[0] > 200 && px.logo[1] < 140 && px.logo[2] < 90 && px.body[0] !== px.logo[0], px);

  // Q. back view print preset
  await page.getByRole("tab", { name: "Arka" }).click();
  await page.getByRole("button", { name: "+ Metin" }).click();
  await page.getByRole("button", { name: "Sırt üst", exact: true }).click();
  const back = await G("g-3");
  check("back view: text placed at the upper-back preset (300 mm, Y 160)", back.view === "back" && back.width === 300 && back.y === 160 && back.x === 0);
  await page.screenshot({ path: OUT + "07-back-print.png" });

  // ===== S3: fabric, style, trims, wash =====
  const past = () => page.evaluate(() => window.__studio.past());
  const design = async () => JSON.parse(await saved()).design;
  /** one user action = exactly one history step, and undo restores the bytes before it */
  const oneStep = async (name, act, verify) => {
    const before = await saved(), n = await past();
    await act();
    const after = await saved(), ok1 = (await past()) === n + 1 && after !== before, okV = await verify();
    await keyUndo();
    const back = (await saved()) === before;
    await keyRedo();
    const again = (await saved()) === after;
    check(`${name} (one undo step, redo restores)`, ok1 && okV && back && again, { steps: (await past()) - n, okV, back, again });
  };
  const keyRedo = async () => { await blur(); await page.keyboard.press("ControlOrMeta+Shift+z"); };
  await page.getByRole("tab", { name: "Ön" }).click();
  await page.getByRole("button", { name: "Yeni", exact: true }).click();

  // R. fabric of the body
  await click("body");
  await oneStep("fabric: Şardonlu polar on the body draws its texture", () => page.getByRole("radio", { name: "Kumaş: Şardonlu polar (3 iplik)" }).click(),
    async () => (await design()).regions.body.fabric === "fleece" && (await page.locator('.drawing path[fill="url(#tex-fleece-0)"]').count()) === 1);
  const gsm = page.getByRole("textbox", { name: "Ağırlık" });
  await oneStep("fabric weight typed in g/m²", async () => { await gsm.click(); await gsm.press("ControlOrMeta+a"); await page.keyboard.type("360"); await page.keyboard.press("Enter"); },
    async () => (await design()).regions.body.gsm === 360);
  await oneStep("fabric applied to the whole group (hood, sleeves, pocket)", () => page.getByRole("button", { name: /Bu kumaşı .* için de kullan/ }).click(),
    async () => { const r = (await design()).regions; return ["hood", "sleeveLeft", "sleeveRight", "pocket"].every((k) => r[k].fabric === "fleece" && r[k].gsm === 360) && r.cuffLeft.fabric === "rib"; });
  await click("cuffLeft");
  await oneStep("cuff fabric (symmetric: both cuffs) to waffle", () => page.getByRole("radio", { name: "Kumaş: Waffle" }).click(),
    async () => { const r = (await design()).regions; return r.cuffLeft.fabric === "waffle" && r.cuffRight.fabric === "waffle"; });
  await page.screenshot({ path: OUT + "08-fabric.png" });

  // S. style options
  await page.getByRole("tab", { name: "Model" }).click();
  const bodyWidth = () => page.evaluate(() => document.querySelector('.drawing [data-region="body"]').getBBox().width);
  const w0 = await bodyWidth();
  await oneStep("style: oversize widens the body", () => page.getByRole("radio", { name: "Oversize" }).click(), async () => (await bodyWidth()) > w0 + 60);
  await oneStep("style: full zip draws the zip tape (clickable at its probe)", () => page.getByRole("radio", { name: "Tam fermuar" }).click(),
    async () => (await regionAt(await point("zipTape"))) === "zipTape");
  await oneStep("style: single-layer hood removes the lining piece", () => page.getByRole("radio", { name: "Tek kat" }).click(),
    async () => (await page.locator('.drawing [data-region="hoodLining"]').count()) === 0 && (await page.locator('[data-region-button="hoodLining"]').count()) === 0);
  await keyUndo();
  await oneStep("style: flag label on the hem", () => page.getByRole("radio", { name: "Etekte (sol yan)" }).click(),
    async () => (await regionAt(await point("flagLabel"))) === "flagLabel");
  const regionsNow = await page.evaluate(() => [...new Set([...document.querySelectorAll(".drawing [data-region]")].map((e) => e.getAttribute("data-region")))]);
  const missesNow = [];
  for (const r of regionsNow) { const got = await regionAt(await point(r)); if (got !== r) missesNow.push([r, got]); }
  check("oversize + full zip + flag label: every region is hit at its probe", missesNow.length === 0, { regionsNow, missesNow });

  // T. trims
  await page.getByRole("tab", { name: "Aksesuar" }).click();
  const dashes = () => page.locator('.drawing path[stroke-dasharray="4 3"]').count();
  const d0 = await dashes();
  await oneStep("trim: double-needle stitching doubles the topstitch lines", () => page.getByRole("combobox", { name: "Dikiş · Görünür dikiş" }).selectOption("double"),
    async () => (await dashes()) === 2 * d0);
  await oneStep("trim: contrast thread colour", async () => { await page.getByRole("radio", { name: "Kontrast" }).click(); },
    async () => (await design()).trims.stitch.thread === "#f3f1ec" && (await page.locator('.drawing path[stroke="#f3f1ec"][stroke-dasharray="4 3"]').count()) > 0);
  await oneStep("trim: metal zipper", () => page.getByRole("combobox", { name: "Fermuar · Tip" }).selectOption("metal"),
    async () => (await page.locator('.drawing path[stroke-dasharray="2.2 1.6"]').count()) === 1);
  await oneStep("trim: brass hardware colours the eyelets and puller", () => page.getByRole("combobox", { name: "Metal aksesuar · Kaplama" }).selectOption("brass"),
    async () => (await page.locator('.drawing path[fill="#c4a55c"]').count()) >= 2);
  await oneStep("trim: knotted cord ends", () => page.getByRole("combobox", { name: "Kapüşon ipi · Uç" }).selectOption("knot"),
    async () => (await page.locator('.drawing path[data-region="drawcord"]').count()) === 4);
  await page.screenshot({ path: OUT + "11-trims.png" });
  await page.getByRole("button", { name: /Fermuar şeridi rengi/ }).click();
  check("trim colour button selects the zip tape for colouring", (await page.locator(".inspector .title").textContent()) === "Fermuar şeridi");
  await page.getByRole("tab", { name: "Aksesuar" }).click();

  // U. wash: pick + drag the intensity slider with the mouse = one step
  await page.getByRole("tab", { name: "Yıkama" }).click();
  await oneStep("wash: acid wash lays a masked overlay", () => page.getByRole("radio", { name: "Asit yıkama" }).click(),
    async () => (await page.locator('.drawing mask#wash-front image').count()) === 1 && (await page.locator('.drawing rect[mask="url(#wash-front)"]').count()) >= 8
      && (await page.locator('.drawing [clip-path="url(#clip-front-flagLabel)"]').count()) === 0);
  const dragSlider = async (label, to) => {
    const box = await page.getByRole("slider", { name: label }).boundingBox();
    const v = Number(await page.getByRole("slider", { name: label }).inputValue()) / 100;
    const x = (t) => box.x + 8 + (box.width - 16) * t, y = box.y + box.height / 2;
    await page.mouse.move(x(v), y); await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(x(v + ((to - v) * i) / 6), y);
    await page.mouse.up();
  };
  await oneStep("wash: dragging the intensity slider is one step", () => dragSlider("Yıkama yoğunluğu", 0.9),
    async () => Math.abs((await design()).finish.intensity - 0.9) < 0.04);
  await oneStep("abrasion: dragging the edge-wear slider", () => dragSlider("Kenar aşınması", 0.5),
    async () => { const a = (await design()).finish.abrasion; return a > 0.42 && a < 0.58 && (await page.locator('.drawing [mask="url(#abr-front)"]').count()) >= 8; });
  const seed0 = (await design()).finish.seed;
  await oneStep("wash: another pattern (new seed)", () => page.getByRole("button", { name: /Başka bir desen/ }).click(),
    async () => (await design()).finish.seed === seed0 + 1);
  await page.locator(".drawing").evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
  await page.screenshot({ path: OUT + "09-s3-front.png" });
  await page.getByRole("tab", { name: "Arka" }).click();
  await page.screenshot({ path: OUT + "10-s3-back.png" });
  await page.getByRole("tab", { name: "Ön" }).click();

  // V. S3 design round-trips byte-equal; SVG export carries the wash mask
  const s3 = await saved();
  const [dl3] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("ControlOrMeta+s")]);
  await dl3.saveAs(OUT + "s3.studio.json");
  await page.getByRole("button", { name: "Yeni", exact: true }).click();
  const [ch5] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Aç", exact: true }).click()]);
  await ch5.setFiles(OUT + "s3.studio.json");
  await page.waitForFunction((s) => window.__studio.saved() === s, s3);
  const s3d = JSON.parse(s3).design;
  check("S3 save/open round-trip is byte-equal (fabric, style, trims, finish)", readFileSync(OUT + "s3.studio.json", "utf8") === s3 && s3d.style.closure === "fullZip" && s3d.finish.wash === "acid" && s3d.regions.body.gsm === 360,
    { style: s3d.style, finish: s3d.finish });
  const [svgS3] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "SVG", exact: true }).click()]);
  await svgS3.saveAs(OUT + "export-s3-front.svg");
  const svg3 = readFileSync(OUT + "export-s3-front.svg", "utf8");
  check("SVG export carries textures, wash and abrasion masks", svg3.includes('<pattern id="tex-fleece-0"') && svg3.includes('mask="url(#wash-front)"') && svg3.includes('mask="url(#abr-front)"') && svg3.includes('data-region="zipTape"'));
  const [pngS3] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PNG", exact: true }).click()]);
  await pngS3.saveAs(OUT + "export-s3-front.png");

  // W. a draft.2 (S2) file opens with default fabrics/style
  writeFileSync(OUT + "s2-draft2.studio.json", JSON.stringify({ format: "fds-studio", schemaVersion: "0.2.0-draft.2", design: { template: "hoodie", regions: { body: { color: "#7a2e3a" } }, graphics: [], assets: {} } }));
  const [ch6] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("ControlOrMeta+o")]);
  await ch6.setFiles(OUT + "s2-draft2.studio.json");
  await page.waitForFunction(() => JSON.parse(window.__studio.saved()).design.regions.body.color === "#7a2e3a");
  const m2 = await design();
  check("draft.2 file opens with default fabric/style (migrated, user told)", (await page.getByRole("status").first().textContent()).includes("0.2.0-draft.2") && m2.regions.body.fabric === "frenchTerry" && m2.style.closure === "pullover", { notice: await page.getByRole("status").first().textContent() });

  // X. look check: dark colourway, contrast thread, garment dye (screenshot only)
  await keyUndo();
  await click("body");
  await page.getByRole("button", { name: "Renk: Lacivert" }).click();
  await page.getByRole("button", { name: "Bu rengi tüm giysiye uygula" }).click();
  await page.getByRole("tab", { name: "Aksesuar" }).click();
  await page.getByRole("radio", { name: "Kontrast" }).click();
  await page.getByRole("tab", { name: "Yıkama" }).click();
  await page.getByRole("radio", { name: "Garment dye" }).click();
  await page.waitForTimeout(5200);
  await page.screenshot({ path: OUT + "12-navy-garment-dye.png" });

  // ===== S4: colorways + notes =====
  await page.getByRole("button", { name: "Yeni", exact: true }).click();
  await page.getByRole("tab", { name: "Ön" }).click();
  await page.getByRole("tab", { name: "Renkler" }).click();
  await oneStep("colorway: new colorway from the current colours", () => page.getByRole("button", { name: /Yeni renk seçeneği/ }).click(),
    async () => { const d = await design(); return d.colorways.length === 2 && d.activeColorway === "c-2"; });
  await click("body");
  await page.getByRole("button", { name: "Renk: Lacivert" }).click();
  await page.getByRole("button", { name: "Bu rengi tüm giysiye uygula" }).click();
  await page.getByRole("tab", { name: "Renkler" }).click();
  await oneStep("colorway: one click back to Renk 1 restores its colours", () => page.getByRole("radio", { name: "Renk seçeneği: Renk 1" }).click(),
    async () => { const d = await design(); return d.activeColorway === "c-1" && d.regions.body.color === "#c9c7c1" && (await fill("body")) === "#c9c7c1"; });
  await oneStep("colorway: the strip over the canvas switches too", () => page.getByRole("radiogroup", { name: "Renk seçeneği (hızlı geçiş)" }).getByRole("radio", { name: "Renk 2" }).click(),
    async () => { const d = await design(); return d.activeColorway === "c-2" && d.regions.body.color === "#1c2541" && d.regions.hood.color === "#1c2541"; });
  const cwName = page.getByRole("textbox", { name: "Seçenek adı" });
  await oneStep("colorway: rename", async () => { await cwName.click(); await cwName.press("ControlOrMeta+a"); await page.keyboard.type("Lacivert"); await page.keyboard.press("Enter"); },
    async () => (await design()).colorways[1].name === "Lacivert");
  await page.getByRole("radio", { name: "Kullanılan renk #1c2541" }).click();
  await oneStep("bulk recolour: navy -> olive everywhere at once", () => page.getByRole("button", { name: "Renk: Zeytin" }).click(),
    async () => { const r = (await design()).regions; const navy = Object.values(r).filter((x) => x.color === "#1c2541").length; return navy === 0 && r.body.color === "#556b2f" && r.cuffRight.color === "#556b2f" && r.drawcord.color === "#f3f1ec"; });
  await page.screenshot({ path: OUT + "13-colorways.png" });

  // notes: place with a real click, type, drag, delete
  const bodyPt = await point("body");
  await page.getByRole("button", { name: "+ Not" }).click();
  await oneStep("note: '+ Not' then a click on the drawing places marker 1", () => page.mouse.click(bodyPt.x, bodyPt.y),
    async () => { const n = (await design()).notes; return n.length === 1 && n[0].view === "front" && Math.abs(n[0].x - 200) < 1.5 && Math.abs(n[0].y - 300) < 1.5 && (await page.locator('.drawing [data-note="n-1"]').count()) === 1; });
  check("placing a note selects it and opens its text", (await page.locator('[data-note-button="n-1"]').count()) === 1);
  await page.locator('[data-note-button="n-1"]').click();
  const area = page.getByRole("textbox", { name: "Not metni" });
  await oneStep("note: text typed, kept on blur", async () => { await area.click(); await page.keyboard.type("Yan dikiş flatlock, 4 mm"); await blur(); },
    async () => (await design()).notes[0].text === "Yan dikiş flatlock, 4 mm" && (await page.locator('[data-note-button="n-1"]').textContent()).includes("flatlock"));
  const pxmm = await scale();
  const m0 = await toClient(200, 300);
  await oneStep("note: dragging the marker moves it 60 mm right, 40 mm down", async () => {
    await page.mouse.move(m0[0], m0[1]); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(m0[0] + (60 * pxmm * i) / 8, m0[1] + (40 * pxmm * i) / 8);
    await page.mouse.up();
  }, async () => { const n = (await design()).notes[0]; return Math.abs(n.x - 260) < 1 && Math.abs(n.y - 340) < 1; });
  await page.screenshot({ path: OUT + "14-note.png" });
  await oneStep("note: Delete removes the selected note", async () => { await page.locator('[data-note-button="n-1"]').click(); await page.keyboard.press("Delete"); },
    async () => (await design()).notes.length === 0);
  await keyUndo();

  const s4 = await saved();
  const [dl4] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("ControlOrMeta+s")]);
  await dl4.saveAs(OUT + "s4.studio.json");
  await page.getByRole("button", { name: "Yeni", exact: true }).click();
  const [ch7] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Aç", exact: true }).click()]);
  await ch7.setFiles(OUT + "s4.studio.json");
  await page.waitForFunction((s) => window.__studio.saved() === s, s4);
  const s4d = JSON.parse(s4).design;
  check("S4 save/open round-trip is byte-equal (2 colorways, 1 note)", readFileSync(OUT + "s4.studio.json", "utf8") === s4 && s4d.colorways.length === 2 && s4d.notes.length === 1 && (await page.locator('.drawing [data-note="n-1"]').count()) === 1,
    { colorways: s4d.colorways.map((c) => c.name), notes: s4d.notes.length });
  const [svgS4] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "SVG", exact: true }).click()]);
  await svgS4.saveAs(OUT + "export-s4-front.svg");
  check("SVG export shows the note marker", readFileSync(OUT + "export-s4-front.svg", "utf8").includes('data-note="n-1"'));

  const d3 = JSON.parse(s4); d3.schemaVersion = "0.2.0-draft.3"; delete d3.design.colorways; delete d3.design.activeColorway; delete d3.design.notes;
  writeFileSync(OUT + "s3-draft3.studio.json", JSON.stringify(d3));
  const [ch8] = await Promise.all([page.waitForEvent("filechooser"), page.keyboard.press("ControlOrMeta+o")]);
  await ch8.setFiles(OUT + "s3-draft3.studio.json");
  await page.waitForFunction(() => JSON.parse(window.__studio.saved()).design.notes.length === 0);
  const m3 = await design();
  check("draft.3 file opens with one colorway of its colours", m3.colorways.length === 1 && m3.colorways[0].colors["region:body"] === m3.regions.body.color, { cw: m3.colorways.length });

  // ===== S5: tech pack =====
  await keyUndo();                                   // back to the S4 design (2 colorways, a note)
  await page.getByRole("button", { name: "+ Metin" }).click();      // a print for the package's PNG/SVG files
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Tech pack" }).click();
  const tp = page.getByRole("dialog", { name: "Tech pack" });
  const frameText = () => page.frameLocator(".tp-preview").locator("body").innerText();
  check("tech pack opens with its 6 pages", (await page.frameLocator(".tp-preview").locator("section.page").count()) === 6);
  const nameF = tp.getByRole("textbox", { name: "Model adı" });
  await oneStep("tech pack: model name typed into the header", async () => { await nameF.click(); await page.keyboard.type("Basic Hoodie"); await page.keyboard.press("Enter"); },
    async () => (await design()).meta.name === "Basic Hoodie" && (await frameText()).includes("Basic Hoodie"));
  const styleF = tp.getByRole("textbox", { name: "Model no" });
  await styleF.click(); await page.keyboard.type("HD-001"); await page.keyboard.press("Enter");
  const chestM = tp.getByRole("textbox", { name: "A M" });
  await oneStep("tech pack: chest (A) at M edited to 60 cm, grades follow", async () => { await chestM.click(); await chestM.press("ControlOrMeta+a"); await page.keyboard.type("60"); await page.keyboard.press("Enter"); },
    async () => (await design()).pom.base.chest === 600 && (await frameText()).includes("Göğüs genişliği (1/2) *"));
  await page.waitForTimeout(300);
  await tp.screenshot({ path: OUT + "15-techpack.png" });
  const [tpHtml] = await Promise.all([page.waitForEvent("download"), tp.getByRole("button", { name: "HTML indir" }).click()]);
  await tpHtml.saveAs(OUT + "techpack.html");
  const htmlText = readFileSync(OUT + "techpack.html", "utf8");
  check("tech pack HTML download: 6 pages, header, BOM, colorways, POM", (htmlText.match(/<section class="page">/g) ?? []).length === 6 && htmlText.includes("HD-001") && htmlText.includes("Kumaşlar") && htmlText.includes("<th>Lacivert</th>") && htmlText.includes(">60,0<"), { name: tpHtml.suggestedFilename() });
  const [zipDl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), tp.getByRole("button", { name: "Üretim paketi (.zip)" }).click()]);
  await zipDl.saveAs(OUT + "uretim.zip");
  const zipList = execFileSync("unzip", ["-Z1", OUT + "uretim.zip"]).toString().trim().split("\n");
  const nG = (await design()).graphics.length;
  const pngs = zipList.filter((f) => /^baskilar\/B\d+-.*\.png$/.test(f));
  execFileSync("rm", ["-rf", OUT + "uretim"]);
  execFileSync("unzip", ["-q", OUT + "uretim.zip", "-d", OUT + "uretim"]);
  const pngDims = pngs.map((f) => { const b = readFileSync(OUT + "uretim/" + f); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; });
  const g0 = (await design()).graphics[0];
  const expectW = g0 ? Math.round(Math.min(300 / 25.4, 8000 / Math.max(g0.width + (g0.repeat?.gap ?? 0), g0.width * g0.aspect + (g0.repeat?.gap ?? 0))) * (g0.width + (g0.repeat?.gap ?? 0))) : 0;
  check("production zip: tech pack, spec, prompt, design, 2 flats per colorway, SVG + 300 dpi RGBA PNG per print",
    execFileSync("unzip", ["-tq", OUT + "uretim.zip"]).toString().includes("No errors") &&
    ["techpack.html", "spec.json", "prompt.md", "hd-001.studio.json"].every((f) => zipList.includes(f)) &&
    zipList.filter((f) => f.startsWith("cizimler/")).length === 2 * (await design()).colorways.length &&
    pngs.length === nG && zipList.filter((f) => /^baskilar\/.*\.svg$/.test(f)).length === nG &&
    (nG === 0 || (Math.abs(pngDims[0][0] - expectW) <= 1 && pngDims[0][2] === 6)),
    { files: zipList.length, nG, pngDims, expectW });
  const pdfPage = await ctx.newPage();
  await pdfPage.goto("file://" + OUT + "techpack.html");
  await pdfPage.pdf({ path: OUT + "techpack.pdf", preferCSSPageSize: true, printBackground: true });
  await pdfPage.setViewportSize({ width: 1200, height: 900 });
  await pdfPage.screenshot({ path: OUT + "16-techpack-pages.png", fullPage: true });
  await pdfPage.close();
  const pdfBytes = readFileSync(OUT + "techpack.pdf", "latin1");
  const pdfPages = (pdfBytes.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  check("tech pack prints to a 6-page A4 landscape PDF", pdfPages === 6 && /\/MediaBox\s*\[\s*0 0 841\.9/.test(pdfBytes), { pdfPages, kb: Math.round(pdfBytes.length / 1024) });
  await page.keyboard.press("Escape");
  check("Esc closes the tech pack", (await page.getByRole("dialog", { name: "Tech pack" }).count()) === 0);

  // ===== S6: product families =====
  const hitAll = async () => {
    const misses = [], seen = [];
    for (const view of ["Ön", "Arka"]) {
      await page.getByRole("tab", { name: view }).click();
      const regions = await page.evaluate(() => [...new Set([...document.querySelectorAll(".drawing [data-region]")].map((e) => e.getAttribute("data-region")))]);
      for (const r of regions) { seen.push(r); const got = await regionAt(await point(r)); if (got !== r) misses.push([view, r, got]); }
    }
    await page.getByRole("tab", { name: "Ön" }).click();
    return { misses, seen: [...new Set(seen)] };
  };
  const product = (name) => page.locator(".products").getByRole("button", { name, exact: true });
  const bodyBefore = (await design()).regions.body;
  await oneStep("product: switching hoodie -> T-shirt is one undo step and keeps the body colour + fabric", () => product("Tişört").click(),
    async () => { const d = await design(); return d.template === "tshirt" && d.regions.body.color === bodyBefore.color && d.regions.body.fabric === bodyBefore.fabric && d.regions.collar.color === bodyBefore.color; });
  for (const [name, id, shot, expect] of [["Sweatshirt", "sweatshirt", "17", ["collar", "cuffLeft", "hemRib"]], ["Tişört", "tshirt", "18", ["collar", "sleeveLeft"]], ["Longsleeve", "longsleeve", "19", ["collar", "cuffRight"]], ["Atlet", "tank", "20", ["binding"]]]) {
    await product(name).click();
    await page.waitForFunction((t) => JSON.parse(window.__studio.saved()).design.template === t, id);
    const { misses, seen } = await hitAll();
    check(`${name}: every region is hit at its probe (front + back)`, misses.length === 0 && expect.every((r) => seen.includes(r)), { seen, misses });
    await page.locator(".stage").screenshot({ path: OUT + `${shot}-${id}.png` });
  }
  await product("Tişört").click();
  await page.locator("aside.right").getByRole("tab", { name: "Model" }).click();
  await oneStep("T-shirt: V neck", () => page.getByRole("radio", { name: "V yaka" }).click(), async () => (await design()).style.neck === "vneck");
  await page.getByRole("radio", { name: "Göğüs cebi" }).click();
  await page.getByRole("radio", { name: "Oversize (düşük omuz)" }).click();
  const tee = await hitAll();
  check("T-shirt oversize + V + chest pocket: every region is hit at its probe", tee.misses.length === 0 && tee.seen.includes("pocket"), tee);
  await page.locator(".stage").screenshot({ path: OUT + "21-tshirt-v-pocket.png" });

  // ===== S7: accessibility, keyboard, responsiveness =====
  const a11y = [];
  const scanHere = async (where) => { for (const v of await scan(page)) if (v.impact === "serious" || v.impact === "critical") a11y.push({ where, ...v }); };
  for (const tab of ["Seçim", "Renkler", "Model", "Aksesuar", "Yıkama"]) { await page.locator("aside.right").getByRole("tab", { name: tab }).click(); await scanHere(tab); }
  await click("body"); await scanHere("region selected");
  await page.getByRole("button", { name: "+ Metin" }).click(); await scanHere("graphic selected");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Tech pack" }).click(); await scanHere("tech pack");
  await page.keyboard.press("Escape");
  check("accessibility: no serious/critical WCAG 2.1 A/AA violations (axe-core) on 5 panels, selections and tech pack", a11y.length === 0, { a11y });

  // keyboard only: Tab reaches the region list, Enter selects, a palette swatch is reachable and applies the colour
  await page.locator(".topbar .brand").click();
  let reached = false;
  for (let i = 0; i < 60 && !reached; i++) { await page.keyboard.press("Tab"); reached = await page.evaluate(() => document.activeElement?.getAttribute("data-region-button") === "sleeveLeft"); }
  await page.keyboard.press("Enter");
  const kbTitle = await page.locator(".inspector .title").textContent().catch(() => null);
  check("keyboard: Tab reaches the region list and Enter selects (Sol kol)", reached && kbTitle === "Sol kol", { reached, kbTitle });
  const focusRing = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  check("keyboard: focused control shows a visible focus ring", focusRing !== "none", { focusRing });

  // responsiveness: real click -> updated drawing (includes the automation round trip)
  const timeIt = async (act, done) => { const t0 = Date.now(); await act(); await page.waitForFunction(done.fn, done.arg); return Date.now() - t0; };
  const tProduct = await timeIt(() => product("Sweatshirt").click(), { fn: () => !!document.querySelector('.drawing [data-region="hemRib"]') });
  const tBack = await timeIt(() => product("Hoodie").click(), { fn: () => !!document.querySelector('.drawing [data-region="hood"]') });
  await click("body");
  const RED = "#b3261e", redBefore = (await design()).regions.body.color === RED;
  const tColor = await timeIt(() => page.getByRole("button", { name: "Renk: Kırmızı" }).click(), { fn: (hex) => [...document.querySelectorAll('.drawing [data-region="body"]')].some((e) => e.getAttribute("fill") === hex), arg: RED });
  check("responsiveness: product switch and colour change each under 300 ms (click to drawing)", !redBefore && tProduct < 300 && tBack < 300 && tColor < 300, { tProduct, tBack, tColor, redBefore });

  check("no page errors", log.length === 0, { log });
  await finish(checks.every((c) => c.ok) ? 0 : 1);
} catch (e) {
  check("runner", false, { error: String(e?.stack ?? e) });
  await finish(1);
}
