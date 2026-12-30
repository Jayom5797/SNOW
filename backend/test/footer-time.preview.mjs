import { chromium } from "playwright-core";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
for (const path of ["/", "/help", "/privacy"]) {
  await page.goto(`https://preview-z73y--snow.amplify.app${path}`, { waitUntil: "networkidle" });
  const text = await page.getByTestId("updated-line").first().innerText().catch(() => "(not found)");
  const last = await page.evaluate(() => { const f = document.querySelector("footer"); return f ? f.lastElementChild?.tagName + ": " + (f.lastElementChild?.textContent ?? "").slice(0, 80) : "no footer"; });
  console.log(path, "->", text, "| last element of the footer:", last);
}
await browser.close();