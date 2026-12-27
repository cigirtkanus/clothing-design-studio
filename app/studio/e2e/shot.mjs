// Screenshot a local HTML file (visual review helper): node e2e/shot.mjs in.html out.png [width]
import { chromium } from "playwright";
const [inp, out, w] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: Number(w ?? 1600), height: 900 } });
await p.goto("file://" + inp);
await p.screenshot({ path: out, fullPage: true });
await b.close();
