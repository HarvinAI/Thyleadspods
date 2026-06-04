// Re-render docs/architecture.png from docs/architecture.html.
// Requires Chromium + playwright-core. Run with:
//   npx playwright-core install chromium   (once)
//   node docs/render-arch.mjs
// or set CHROMIUM_PATH to an existing Chrome/Chromium binary.
import { chromium } from "playwright-core";

const EXEC = process.env.CHROMIUM_PATH || undefined;
const browser = await chromium.launch(EXEC ? { executablePath: EXEC, headless: true } : { headless: true });
const ctx = await browser.newContext({ viewport: { width: 1680, height: 1200 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(new URL("./architecture.html", import.meta.url).href, { waitUntil: "networkidle" });
await page.waitForTimeout(400);
const el = await page.$("body");
await el.screenshot({ path: new URL("./architecture.png", import.meta.url).pathname });
console.log("rendered docs/architecture.png");
await browser.close();
