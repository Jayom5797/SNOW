// Captures the public pages of a live site: full-page screenshots at 1.5x, the boxes of headings, buttons and numbers,
// and frame sequences over time (the first seconds after load, then a scroll pass), because effects change state.
// The browser has no secrets: it gets a minimal environment, and every request it makes passes the private-address guard.
import { chromium } from 'playwright-core';
import { checkPublicUrl, hostIsPublic } from './guard.mjs';

const VIEW = { width: 1280, height: 800 };
const DSF = 1.5;
const MAX_EXTRA_PAGES = 5;
const MAX_FULLPAGE_CSS_HEIGHT = 16_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (s, n = 200) => (String(s).length > n ? `${String(s).slice(0, n)}...` : String(s));

// Remembers every WebGL context the page creates and whether it is lost later.
const TRACKER = `(() => {
  if (window.__film) return;
  window.__film = { contexts: [], lost: 0, rafCalls: 0 };
  const seen = new WeakSet();
  const orig = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const ctx = orig.call(this, type, ...rest);
    if (ctx && /webgl/i.test(String(type)) && !seen.has(this)) {
      seen.add(this);
      window.__film.contexts.push({ type: String(type), id: this.id || null, w: this.width, h: this.height });
      this.addEventListener('webglcontextlost', () => { window.__film.lost++; });
    }
    return ctx;
  };
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = function (cb) { window.__film.rafCalls++; return raf.call(window, cb); };
})();`;

async function launch(log) {
  const args = ['--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  // Chromium gets a minimal environment, so nothing the worker holds (such as the job token) is visible to it.
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH, LANG: 'C.UTF-8' };
  try {
    return { browser: await chromium.launch({ headless: true, args, env }), sandbox: true };
  } catch (err) {
    log(`Chromium would not start with its sandbox (${short(err.message, 120)}); retrying without it. The task holds no AWS credentials.`);
    return { browser: await chromium.launch({ headless: true, args: [...args, '--no-sandbox'], env }), sandbox: false };
  }
}

async function guardedContext(browser, blocked) {
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: DSF, acceptDownloads: false, serviceWorkers: 'block', permissions: [], ignoreHTTPSErrors: false });
  await ctx.addInitScript(TRACKER);
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    let host = '';
    try {
      const p = new URL(u);
      if (p.protocol !== 'http:' && p.protocol !== 'https:') throw new Error('scheme');
      host = p.hostname;
    } catch {
      blocked.push(u.slice(0, 120));
      return route.abort('blockedbyclient');
    }
    if (await hostIsPublic(host)) return route.continue();
    blocked.push(u.slice(0, 120));
    return route.abort('blockedbyclient');
  });
  return ctx;
}

/** Decodes a JPEG in a blank page and returns brightness, spread, colour count and a small luminance grid. */
async function analyze(analyzer, jpeg) {
  return analyzer.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/jpeg;base64,${b64}`;
    await img.decode();
    const w = 64;
    const h = Math.max(1, Math.round((64 * img.height) / img.width));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    const lum = [];
    const q = new Set();
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      lum.push(Math.round(l));
      sum += l;
      q.add(((d[i] >> 5) << 6) | ((d[i + 1] >> 5) << 3) | (d[i + 2] >> 5));
    }
    const mean = sum / lum.length;
    let v = 0;
    for (const l of lum) v += (l - mean) ** 2;
    return { mean: Math.round(mean * 10) / 10, std: Math.round(Math.sqrt(v / lum.length) * 10) / 10, colors: q.size, grid: lum };
  }, jpeg.toString('base64'));
}

const motionBetween = (a, b) => {
  if (!a || !b || a.length !== b.length) return null;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return Math.round((s / a.length) * 100) / 100;
};

async function pageBoxes(page) {
  return page.evaluate(() => {
    const out = [];
    const seen = new Set();
    const sx = window.scrollX;
    const sy = window.scrollY;
    const TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'BUTTON', 'A', 'STRONG', 'B', 'TH', 'LABEL', 'SUMMARY']);
    for (const el of document.body.querySelectorAll('*')) {
      if (out.length >= 300) break;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
      const text = el.children.length === 0 ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : own;
      if (!text || text.length > 80) continue;
      const wanted = TAGS.has(el.tagName) || el.getAttribute('role') === 'button' || /\d/.test(text);
      if (!wanted) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const box = { text, tag: el.tagName.toLowerCase(), x: Math.round((r.x + sx) * 10) / 10, y: Math.round((r.y + sy) * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
      const key = `${box.text}|${Math.round(box.x)}|${Math.round(box.y)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(box);
    }
    return out;
  });
}

async function pageCanvases(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('canvas')].map((c) => {
      const r = c.getBoundingClientRect();
      return { id: c.id || null, className: String(c.className || '').slice(0, 80), x: Math.round(r.x + scrollX), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height), width: c.width, height: c.height };
    })
  );
}

async function pageLinks(page, origin) {
  const hrefs = await page.evaluate(() => [...document.querySelectorAll('header a[href], nav a[href], a[href]')].map((a) => (typeof a.href === 'string' ? a.href : '')));
  const seen = new Set();
  const out = [];
  for (const h of hrefs) {
    let u;
    try {
      u = new URL(h);
    } catch {
      continue;
    }
    if (u.origin !== origin || /\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|webm|ico|css|js|json|xml|txt)$/i.test(u.pathname)) continue;
    if (/log-?out|sign-?out|delete|remove|unsubscribe/i.test(u.pathname)) continue;
    const key = u.pathname.replace(/\/+$/, '') || '/';
    if (key === '/' || seen.has(key)) continue;
    seen.add(key);
    out.push(`${u.origin}${u.pathname}`);
  }
  return out.slice(0, MAX_EXTRA_PAGES);
}

/**
 * @param {{ liveUrl: string, put: (name: string, body: Buffer, type: string) => void, flush: () => Promise<void>, log: (s: string) => void }} o
 */
export async function captureSite({ liveUrl, put, flush, log }) {
  const start = await checkPublicUrl(liveUrl);
  const blocked = [];
  const warnings = [];
  const { browser, sandbox } = await launch(log);
  const manifest = { liveUrl: start.href, capturedAt: new Date().toISOString(), viewport: { ...VIEW, deviceScaleFactor: DSF }, chromiumSandbox: sandbox, pages: [], sequences: [], webgl: { renderer: null, contexts: [], lost: 0 }, blocked, warnings };
  try {
    const ctx = await guardedContext(browser, blocked);
    const analyzerCtx = await browser.newContext();
    const analyzer = await analyzerCtx.newPage();

    let pageNo = 0;
    const visit = async (url, first) => {
      pageNo++;
      const id = `p${pageNo}`;
      const page = await ctx.newPage();
      const entry = { id, url, title: null, status: null, screenshot: null, boxes: [], canvases: [], errors: [] };
      try {
        const resp = await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
        entry.status = resp ? resp.status() : null;
        entry.title = await page.title().catch(() => null);

        if (first) {
          // Frame sequence right after load: effects change state, and the first seconds matter.
          const t0 = Date.now();
          const frames = [];
          const grids = [];
          let n = 0;
          while (Date.now() - t0 < 8000 && n < 40) {
            const at = Date.now() - t0;
            const jpg = await page.screenshot({ type: 'jpeg', quality: 70, scale: 'css' });
            n++;
            const file = `capture/seq-load/f${String(n).padStart(3, '0')}.jpg`;
            put(file, jpg, 'image/jpeg');
            const a = await analyze(analyzer, jpg);
            grids.push(a.grid);
            frames.push({ file, tMs: at, mean: a.mean, std: a.std, colors: a.colors, motion: motionBetween(grids[n - 2], a.grid) });
            await sleep(Math.max(0, 250 - (Date.now() - t0 - at)));
          }
          manifest.sequences.push({ name: 'load', pageId: id, frames });
          await flush();

          // Scroll pass: effects tied to scroll.
          const scrollFrames = [];
          const total = await page.evaluate(() => document.documentElement.scrollHeight);
          const steps = Math.min(24, Math.max(1, Math.ceil(Math.min(total, 14_000) / 600)));
          for (let i = 0; i < steps; i++) {
            const y = Math.min(i * 600, Math.max(0, total - VIEW.height));
            await page.evaluate((yy) => window.scrollTo(0, yy), y);
            await sleep(450);
            const jpg = await page.screenshot({ type: 'jpeg', quality: 70, scale: 'css' });
            const file = `capture/seq-scroll/f${String(i + 1).padStart(3, '0')}.jpg`;
            put(file, jpg, 'image/jpeg');
            scrollFrames.push({ file, scrollY: y });
          }
          manifest.sequences.push({ name: 'scroll', pageId: id, pageHeight: total, frames: scrollFrames });
          await page.evaluate(() => window.scrollTo(0, 0));
          await sleep(300);
          await flush();

          // Canvases: are they drawn, or blank (software rendering can fail on WebGL)?
          entry.canvases = await pageCanvases(page);
          for (const c of entry.canvases) {
            if (c.w * c.h < 40_000 || c.y > VIEW.height) continue;
            const clip = { x: Math.max(0, c.x), y: Math.max(0, c.y), width: Math.min(c.w, VIEW.width - Math.max(0, c.x)), height: Math.min(c.h, VIEW.height - Math.max(0, c.y)) };
            if (clip.width < 40 || clip.height < 40) continue;
            try {
              const a = await analyze(analyzer, await page.screenshot({ type: 'jpeg', quality: 70, scale: 'css', clip }));
              c.stats = { mean: a.mean, std: a.std, colors: a.colors };
              c.likelyBlank = a.std < 1.5;
            } catch (err) {
              c.stats = { error: short(err.message, 80) };
            }
          }
          const fin = await page.evaluate(() => window.__film ?? { contexts: [], lost: 0 });
          manifest.webgl.contexts = fin.contexts;
          manifest.webgl.lost = fin.lost;
          manifest.webgl.rafCalls = fin.rafCalls ?? null;
          manifest.webgl.renderer = await page
            .evaluate(() => {
              const c = document.createElement('canvas');
              const gl = c.getContext('webgl2') || c.getContext('webgl');
              const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
              return gl ? (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'webgl (renderer hidden)') : 'no webgl';
            })
            .catch(() => null);
        }

        const cssHeight = await page.evaluate(() => document.documentElement.scrollHeight);
        const clipHeight = Math.min(cssHeight, MAX_FULLPAGE_CSS_HEIGHT);
        const shot = await page.screenshot({ type: 'jpeg', quality: 82, fullPage: true, ...(cssHeight > clipHeight ? { clip: { x: 0, y: 0, width: VIEW.width, height: clipHeight } } : {}) });
        const file = `capture/${id}-full.jpg`;
        put(file, shot, 'image/jpeg');
        entry.screenshot = { file, cssWidth: VIEW.width, cssHeight: clipHeight, fullCssHeight: cssHeight, pixelScale: DSF, truncated: cssHeight > clipHeight };
        entry.boxes = await pageBoxes(page);
        await flush();
        return { entry, links: first ? await pageLinks(page, start.origin) : [] };
      } catch (err) {
        entry.errors.push(short(err.message, 200));
        return { entry, links: [] };
      } finally {
        await page.close().catch(() => undefined);
      }
    };

    const home = await visit(start.href, true);
    manifest.pages.push(home.entry);
    log(`capture: home ${home.entry.status}, ${home.entry.boxes.length} boxes, ${manifest.sequences.length} sequences, ${home.links.length} more pages to visit`);
    for (const link of home.links) {
      const r = await visit(link, false);
      manifest.pages.push(r.entry);
      log(`capture: ${link} ${r.entry.status}, ${r.entry.boxes.length} boxes${r.entry.errors.length ? `, error: ${r.entry.errors[0]}` : ''}`);
    }

    if (manifest.webgl.lost > 0) warnings.push(`${manifest.webgl.lost} WebGL context(s) were lost under software rendering. Effects on this site may be missing from the capture.`);
    if (manifest.webgl.contexts.length === 0) warnings.push('No WebGL context was created on the home page.');
    const blank = manifest.pages.flatMap((p) => p.canvases).filter((c) => c.likelyBlank);
    if (blank.length) warnings.push(`${blank.length} canvas(es) look blank in the capture (software rendering may not have drawn them).`);
    await analyzerCtx.close();
    await ctx.close();
  } finally {
    await browser.close().catch(() => undefined);
  }
  return manifest;
}
