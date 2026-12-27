// Stand-alone: build must exist (npm run build); serves dist and scans start screen, colors panel and tech pack.
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { scan } from "./a11y.mjs";
const srv = spawn("npx", ["vite", "preview", "--port", "4181", "--strictPort"], { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
for (let i = 0; i < 60; i++) { try { if ((await fetch("http://localhost:4181/")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto("http://localhost:4181/?e2e=1");
await page.waitForFunction(() => window.__studio);
const out = {};
out.start = await scan(page);
await page.locator("aside.right").getByRole("tab", { name: "Renkler" }).click();
out.colors = await scan(page);
await page.locator("aside.right").getByRole("tab", { name: "Model" }).click();
out.model = await scan(page);
await page.getByRole("button", { name: "Tech pack" }).click();
out.techpack = await scan(page);
console.log(JSON.stringify(out, null, 1));
await b.close(); srv.kill();
