// Screenshot each tech pack page of result/techpack.html (visual review helper).
import { chromium } from "playwright";
const OUT = new URL("../result/", import.meta.url).pathname;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
await p.goto("file://" + OUT + "techpack.html");
const n = await p.locator("section.page").count();
for (let i = 0; i < n; i++) await p.locator("section.page").nth(i).screenshot({ path: `${process.argv[2] ?? OUT}/tp-${i + 1}.png` });
await b.close();
console.log(n);
