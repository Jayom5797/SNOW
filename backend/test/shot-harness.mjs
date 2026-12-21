// Dev tool: screenshots one page of the dev harness in the installed Chrome, and prints console errors.
//   node test/shot-harness.mjs <url> <out.png> [wait ms] [width] [height]
import { chromium } from "playwright-core";
const [url, out, wait = "2500", width = "1500", height = "800"] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
page.on("console", (m) => { if (["error", "warning"].includes(m.type())) console.log(`console ${m.type()}: ${m.text().slice(0, 300)}`); });
page.on("pageerror", (e) => console.log(`pageerror: ${e.message.slice(0, 300)}`));
await page.goto(url);
await page.waitForTimeout(Number(wait));
await page.screenshot({ path: out });
await browser.close();
