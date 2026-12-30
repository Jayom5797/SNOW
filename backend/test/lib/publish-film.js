// Publishes a tour as an unlisted share link from the studio, waits for the MP4 the exporter makes for it, saves the MP4 and checks it.
// Used by the real-run scripts (create.preview.js, describe.preview.js). Returns { slug, link, mp4 } or null.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export async function publishFilm({ page, site, tourId, out, say, check, name = "film", waitMinutes = 14 }) {
  await page.goto(`${site}/tours/${tourId}?panel=publish`);
  const publish = page.getByRole("button", { name: /^Publish version/ });
  await publish.click({ timeout: 90000 });
  const link = page.locator('a[href*="/t/"]').first();
  await link.waitFor({ timeout: 90000 });
  const slug = (await link.getAttribute("href")).split("/t/").pop().split(/[?#]/)[0];
  check("The film is published and has a share link", /^[0-9a-f]{12}$/.test(slug), `${site}/t/${slug}`);
  let videoUrl = null;
  const until = Date.now() + waitMinutes * 60 * 1000;
  while (Date.now() < until && !videoUrl) {
    const answer = await page.request.get(`${site}/api/public/tours/${slug}/video`).catch(() => null);
    if (answer?.ok()) videoUrl = (await answer.json().catch(() => null))?.url ?? null;
    if (!videoUrl) await new Promise((done) => setTimeout(done, 10000));
  }
  check("The share link has a video file (the exporter drew the film)", Boolean(videoUrl), videoUrl ? "ready" : `no file after ${waitMinutes} minutes`);
  if (!videoUrl) return { slug, link: `${site}/t/${slug}`, mp4: null };
  const file = await page.request.get(videoUrl);
  const bytes = await file.body();
  mkdirSync(out, { recursive: true });
  const path = join(out, `${name}.mp4`);
  writeFileSync(path, bytes);
  check("The video is a real MP4 of a sensible size", (file.headers()["content-type"] ?? "").includes("video/mp4") && bytes.length > 100 * 1024, `${(bytes.length / 1024 / 1024).toFixed(1)} MB saved to ${path}`);
  return { slug, link: `${site}/t/${slug}`, mp4: path };
}
