// Captures the public pages of a live site: full-page screenshots at 1.5x, the boxes of headings, buttons and numbers,
// and frame sequences over time, because effects change state (on ReAmplify the ribbon is drawn before the tree forms).
// Frames come from Chrome's screencast, which streams without blocking: one screenshot can take seconds under
// software rendering. The browser has no secrets: it gets a minimal environment, and every request it makes
// passes the private-address guard.
import { chromium } from 'playwright-core';
import { checkPublicUrl, hostIsPublic } from './guard.mjs';

const VIEW = { width: 1280, height: 800 };
const DSF = 1.5;
const MAX_EXTRA_PAGES = 5;
const MAX_CANVAS_SEQUENCES = 1;
// Time budget (speed work): the Ghostlight capture took 9 min, most of it recording and processing frames while a WebGL game
// drew on the same CPU. The home page gets CAPTURE_BUDGET_MS in all; later steps are skipped once it is spent.
const LOAD_RECORD_MS = 12_000;
const CAPTURE_BUDGET_MS = 150_000;
const EXTRA_PAGE_MS = 35_000;
const EXTRA_PAGES_AT_ONCE = 3;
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

/**
 * Records the page with Chrome's screencast while `action` runs. Frames arrive only when the picture changes,
 * each with the time it was produced and the scroll position.
 */
async function recordFrames(ctx, page, action) {
  const cdp = await ctx.newCDPSession(page);
  const raw = [];
  const t0 = Date.now();
  cdp.on('Page.screencastFrame', (ev) => {
    raw.push({ data: ev.data, at: Date.now() - t0, scrollY: Math.round(ev.metadata?.scrollOffsetY ?? 0) });
    cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => undefined);
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 65, maxWidth: VIEW.width, maxHeight: VIEW.height, everyNthFrame: 1 });
  let outcome;
  try {
    outcome = await action(t0, raw);
  } finally {
    await cdp.send('Page.stopScreencast').catch(() => undefined);
    await cdp.detach().catch(() => undefined);
  }
  return { raw, outcome, totalMs: Date.now() - t0 };
}

/** Keeps at most `max` frames, spread evenly, always the first and the last. */
function thin(items, max) {
  if (items.length <= max) return items;
  const out = [];
  for (let i = 0; i < max; i++) out.push(items[Math.round((i * (items.length - 1)) / (max - 1))]);
  return out;
}

async function storeFrames(analyzer, put, prefix, raw, max) {
  const frames = [];
  const grids = [];
  for (const [i, f] of thin(raw, max).entries()) {
    const jpg = Buffer.from(f.data, 'base64');
    const file = `${prefix}/f${String(i + 1).padStart(3, '0')}.jpg`;
    put(file, jpg, 'image/jpeg');
    // analyzer null: the frame is stored without its stats (nothing downstream reads them; on a WebGL page they cost about 15 s a frame)
    const a = analyzer ? await analyze(analyzer, jpg).catch(() => null) : null;
    grids.push(a?.grid ?? null);
    frames.push({ file, tMs: f.at, scrollY: f.scrollY, mean: a?.mean ?? null, std: a?.std ?? null, colors: a?.colors ?? null, motion: motionBetween(grids[i - 1], a?.grid) });
  }
  return { frames, produced: raw.length };
}

/** Jumps to a scroll position at once. Many sites set smooth scrolling, which would still be gliding when recording ends. */
function scrollInstant(page, y) {
  return page.evaluate((top) => window.scrollTo({ top, left: 0, behavior: 'instant' }), y);
}

/** Waits until the page shows real content, not only its loading skeleton (single-page apps draw after the load event). */
async function waitForContent(page) {
  await page.waitForFunction(() => (document.body?.innerText ?? '').trim().length > 300, null, { timeout: 10_000 }).catch(() => undefined);
}

/** Stops the page's animation loop so a full-page screenshot is not fighting software-rendered WebGL for the main thread. */
function freezeAnimations(page) {
  return page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
}

async function pageBoxes(page) {
  return page.evaluate(() => {
    const out = [];
    const seen = new Set();
    const sx = window.scrollX;
    const sy = window.scrollY;
    const TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'BUTTON', 'A', 'STRONG', 'B', 'TH', 'LABEL', 'SUMMARY']);
    // Walks the page including the inside of shadow roots, where many component libraries put their content.
    const all = [];
    const collect = (root) => {
      for (const el of root.querySelectorAll('*')) {
        all.push(el);
        if (el.shadowRoot) collect(el.shadowRoot);
      }
    };
    collect(document.body);
    for (const el of all) {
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
    return { boxes: out, shadowRoots: all.filter((e) => e.shadowRoot).length, elements: all.length };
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

/** Same-site pages to visit. Hash routes such as /#/library count as pages; plain #anchors do not. */
async function pageLinks(page, origin) {
  const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => (typeof a.href === 'string' ? a.href : '')).filter(Boolean));
  const seen = new Set();
  const out = [];
  const rejected = [];
  for (const h of hrefs) {
    let u;
    try {
      u = new URL(h);
    } catch {
      rejected.push(`not a URL: ${short(h, 60)}`);
      continue;
    }
    if (u.origin !== origin) {
      rejected.push(`other site: ${short(h, 60)}`);
      continue;
    }
    if (/\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|webm|ico|css|js|json|xml|txt)$/i.test(u.pathname) || u.pathname.startsWith('/api/')) {
      rejected.push(`file or api: ${short(u.pathname, 60)}`);
      continue;
    }
    if (/log-?out|sign-?out|delete|remove|unsubscribe/i.test(`${u.pathname}${u.hash}`)) continue;
    // /index.html is the home page under another name
    const pathname = u.pathname.replace(/\/index\.html?$/i, '/');
    const route = u.hash.startsWith('#/') ? `${pathname}${u.hash}` : pathname;
    const key = route.replace(/\/+$/, '').replace(/^\/#\/?$/, '') || '/';
    if (key === '/' || seen.has(key)) continue;
    seen.add(key);
    out.push(`${u.origin}${route}`);
  }
  return { links: out.slice(0, MAX_EXTRA_PAGES), debug: { anchorsSeen: hrefs.length, candidates: out.length, sample: hrefs.slice(0, 12).map((h) => short(h, 90)), rejected: rejected.slice(0, 8) } };
}

/**
 * @param {{ liveUrl: string, put: (name: string, body: Buffer, type: string) => void, flush: () => Promise<void>, log: (s: string) => void }} o
 */
export async function captureSite({ liveUrl, put, flush, log }) {
  const start = await checkPublicUrl(liveUrl);
  const began = Date.now();
  const left = () => CAPTURE_BUDGET_MS - (Date.now() - began);
  const blocked = [];
  const warnings = [];
  const { browser, sandbox } = await launch(log);
  const manifest = { liveUrl: start.href, capturedAt: new Date().toISOString(), viewport: { ...VIEW, deviceScaleFactor: DSF }, chromiumSandbox: sandbox, pages: [], sequences: [], webgl: { renderer: null, contexts: [], lost: 0 }, linkDebug: null, blocked, warnings };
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
      let links = [];
      try {
        if (first) {
          // Record from before the navigation until well after the page loaded: effects change state over time (ReAmplify's tree forms from its ribbon a few seconds after the app starts).
          const rec = await recordFrames(ctx, page, async (t0, frames) => {
            // domcontentloaded, then the recording: waiting for 'load' on a WebGL game took minutes of CPU time (speed work)
            const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
            await page.waitForLoadState('load', { timeout: 8000 }).catch(() => undefined);
            const loadedAt = Date.now() - t0;
            // Keep recording while the picture keeps changing. A still page (no new frame for 3 s, no animation loop) stops early.
            await sleep(3000);
            while (Date.now() - t0 - loadedAt < LOAD_RECORD_MS) {
              const lastFrameAgo = Date.now() - t0 - (frames.at(-1)?.at ?? 0);
              const animating = await page.evaluate(() => (window.__film?.rafCalls ?? 0) > 0 || (window.__film?.contexts.length ?? 0) > 0).catch(() => false);
              if (lastFrameAgo > 3000 && !animating) break;
              await sleep(1000);
            }
            return { status: resp ? resp.status() : null, loadedAt };
          });
          entry.status = rec.outcome.status;
          // A WebGL page keeps drawing on the CPU (SwiftShader) after the recording, and every later Chromium call
          // (frame analysis, evaluates, closing) queues behind it. Its loop is stopped once the load frames are in.
          const stepAt = Date.now();
          const earlyWebgl = await page.evaluate(() => (window.__film?.contexts?.length ?? 0) > 0).catch(() => false);
          if (earlyWebgl) await freezeAnimations(page).catch(() => undefined);
          const stored = await storeFrames(earlyWebgl ? null : analyzer, put, 'capture/seq-load', rec.raw, 24);
          log(`capture: load frames stored in ${Math.round((Date.now() - stepAt) / 100) / 10}s${earlyWebgl ? ' (WebGL loop stopped first)' : ''}`);
          manifest.sequences.push({ name: 'load', pageId: id, loadedAtMs: rec.outcome.loadedAt, totalMs: rec.totalMs, framesProduced: stored.produced, frames: stored.frames });
          manifest.pageState = await page.evaluate(() => {
            const tree = document.querySelector('#tree');
            const r = tree ? tree.getBoundingClientRect() : null;
            return {
              hidden: document.hidden,
              visibilityState: document.visibilityState,
              reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
              tree: tree ? { className: String(tree.className).slice(0, 80), forming: tree.classList.contains('lp-forming'), canvases: tree.querySelectorAll('canvas').length, rect: { x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) } } : null,
            };
          });          log(`capture: load sequence ${stored.frames.length} frames (${stored.produced} produced) over ${Math.round(rec.totalMs / 100) / 10}s`);
        } else {
          const resp = await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
          entry.status = resp ? resp.status() : null;
          await waitForContent(page);
        }
        entry.title = await page.title().catch(() => null);
        await flush();

        if (first) {
          entry.canvases = await pageCanvases(page);
          const total = await page.evaluate(() => document.documentElement.scrollHeight);

          // Scroll pass: effects tied to scroll. One screenshot per step; how long each takes shows in tMs.
          const shoot = async () => {
            const at = Date.now();
            const jpg = await page.screenshot({ type: 'jpeg', quality: 65, scale: 'css', timeout: 15_000 });
            return { data: jpg.toString('base64'), at };
          };
          const scrollStart = Date.now();
          const scrollRaw = [];
          const steps = left() < 60_000 ? 0 : Math.min(10, Math.max(1, Math.ceil(Math.min(total, 14_000) / 900)));
          for (let i = 0; i < steps && left() > 45_000; i++) {
            const y = Math.min(i * 900, Math.max(0, total - VIEW.height));
            await scrollInstant(page, y);
            await sleep(250);
            try {
              const s = await shoot();
              scrollRaw.push({ data: s.data, at: s.at - scrollStart, scrollY: y });
            } catch (err) {
              entry.errors.push(`scroll step ${i + 1}: ${short(err.message, 80)}`);
            }
          }
          const storedScroll = await storeFrames(analyzer, put, 'capture/seq-scroll', scrollRaw, 12);
          manifest.sequences.push({ name: 'scroll', pageId: id, pageHeight: total, totalMs: Date.now() - scrollStart, framesProduced: storedScroll.produced, frames: storedScroll.frames });
          log(`capture: scroll sequence ${storedScroll.frames.length} frames over ${Math.round((Date.now() - scrollStart) / 100) / 10}s`);
          await flush();

          // Big canvases below the fold (scroll-triggered effects): bring each to the middle of the screen and photograph it for up to 9 s.
          const below = entry.canvases.filter((c) => c.w * c.h >= 100_000 && c.y > VIEW.height).sort((a, b) => a.y - b.y).slice(0, MAX_CANVAS_SEQUENCES);
          for (const [i, c] of below.entries()) {
            if (left() < 40_000) break;
            // A canvas inside a position:sticky container is driven by scroll position: its picture depends on how far the
            // container has scrolled, not on time. Sweep the container's whole range. Otherwise record it over time.
            const pinned = await page.evaluate((index) => {
              const el0 = document.querySelectorAll('canvas')[index];
              for (let el = el0; el && el !== document.body; el = el.parentElement) {
                if (getComputedStyle(el).position === 'sticky' && el.parentElement) {
                  const r = el.parentElement.getBoundingClientRect();
                  return { top: Math.round(r.top + scrollY), height: Math.round(r.height), stickyClass: String(el.className).slice(0, 40) };
                }
              }
              return null;
            }, entry.canvases.indexOf(c));
            const start2 = Date.now();
            const raw2 = [];
            let kind = 'time';
            if (pinned && pinned.height > VIEW.height * 1.3) {
              kind = 'scroll-sweep';
              const from = pinned.top;
              const to = Math.max(from, pinned.top + pinned.height - VIEW.height);
              const n = Math.min(8, Math.max(4, Math.ceil((to - from) / 400)));
              for (let k = 0; k < n; k++) {
                const y = Math.round(from + ((to - from) * k) / (n - 1));
                await scrollInstant(page, y);
                await sleep(400);
                try {
                  const s = await shoot();
                  raw2.push({ data: s.data, at: s.at - start2, scrollY: y });
                } catch (err) {
                  entry.errors.push(`canvas ${i + 1} sweep ${k + 1}: ${short(err.message, 80)}`);
                }
              }
            } else {
              const y = Math.max(0, c.y - Math.max(0, (VIEW.height - c.h) / 2));
              await scrollInstant(page, y);
              await sleep(400);
              while (Date.now() - start2 < 4000 && raw2.length < 6) {
                try {
                  const s = await shoot();
                  raw2.push({ data: s.data, at: s.at - start2, scrollY: y });
                } catch (err) {
                  entry.errors.push(`canvas ${i + 1}: ${short(err.message, 80)}`);
                  break;
                }
              }
            }
            const s2 = await storeFrames(analyzer, put, `capture/seq-canvas-${i + 1}`, raw2, 24);
            manifest.sequences.push({ name: `canvas-${i + 1}`, kind, pinned, pageId: id, canvas: { id: c.id, x: c.x, y: c.y, w: c.w, h: c.h }, totalMs: Date.now() - start2, framesProduced: s2.produced, frames: s2.frames });
            log(`capture: canvas ${i + 1} (${c.w}x${c.h} at y=${c.y}) ${kind} ${s2.frames.length} frames${pinned ? `, pinned range ${pinned.top}..${pinned.top + pinned.height}` : ''}`);
          }          await scrollInstant(page, 0);
          await sleep(400);
          await flush();

          // Are the canvases in the first screen drawn, or blank (software rendering can fail on WebGL)?
          const webglPage = await page.evaluate(() => (window.__film?.contexts?.length ?? 0) > 0).catch(() => false);
          entry.webglPage = webglPage;
          for (const c of entry.canvases) {
            if (webglPage || left() < 60_000) break;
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
          const found = await pageLinks(page, start.origin);
          links = found.links;
          manifest.linkDebug = found.debug;
        }

        const measured = await pageBoxes(page);
        entry.boxes = measured.boxes;
        entry.dom = { elements: measured.elements, shadowRoots: measured.shadowRoots };
        await freezeAnimations(page);
        const cssHeight = await page.evaluate(() => document.documentElement.scrollHeight);
        const clipHeight = Math.min(cssHeight, MAX_FULLPAGE_CSS_HEIGHT);
        let shot = null;
        const loadFrame = first ? manifest.sequences.find((q) => q.name === 'load' && q.pageId === id)?.frames?.at(-1) : null;
        const skipShots = first && entry.webglPage && loadFrame;
        if (skipShots) entry.errors.push('WebGL page: the last load frame is the screenshot (painting it again on CPU takes minutes)');
        else try {
          shot = await page.screenshot({ type: 'jpeg', quality: 82, fullPage: true, timeout: first ? Math.max(10_000, Math.min(45_000, left())) : 25_000, ...(cssHeight > clipHeight ? { clip: { x: 0, y: 0, width: VIEW.width, height: clipHeight } } : {}) });
        } catch (err) {
          // a heavy WebGL page can take minutes to paint in full on CPU: the first screen is kept instead
          entry.errors.push(`full-page screenshot skipped: ${short(err.message, 80)}`);
          shot = await page.screenshot({ type: 'jpeg', quality: 82, timeout: first ? Math.max(8000, Math.min(20_000, left())) : 20_000 }).catch((e2) => {
            entry.errors.push(`screen screenshot skipped: ${short(e2.message, 80)}`);
            return null;
          });
        }
        if (shot) {
          const file = `capture/${id}-full.jpg`;
          put(file, shot, 'image/jpeg');
          entry.screenshot = { file, cssWidth: VIEW.width, cssHeight: clipHeight, fullCssHeight: cssHeight, pixelScale: DSF, truncated: cssHeight > clipHeight };
        } else {
          // even one screen timed out (the Ghostlight game on CPU): the last frame recorded while the page loaded is the
          // screenshot. It is the first screen only, at CSS size.
          const lastFrame = manifest.sequences.find((q) => q.name === 'load' && q.pageId === id)?.frames?.at(-1);
          if (lastFrame) entry.screenshot = { file: lastFrame.file, cssWidth: VIEW.width, cssHeight: VIEW.height, fullCssHeight: cssHeight, pixelScale: 1, truncated: true, fromLoadFrame: true };
        }
        await flush();
      } catch (err) {
        entry.errors.push(short(err.message, 200));
      } finally {
        await page.close().catch(() => undefined);
      }
      return { entry, links };
    };

    const home = await visit(start.href, true);
    manifest.pages.push(home.entry);
    log(`capture: home ${home.entry.status}, ${home.entry.boxes.length} boxes, ${home.entry.canvases.length} canvases, ${home.links.length} more pages to visit`);
    // other pages several at once, each with its own time limit; a page that runs over is left out
    const queue = [...home.links];
    await Promise.all(Array.from({ length: Math.min(EXTRA_PAGES_AT_ONCE, queue.length) }, async () => {
      while (queue.length) {
        const link = queue.shift();
        const r = await Promise.race([visit(link, false), sleep(EXTRA_PAGE_MS).then(() => null)]);
        if (!r) { log(`capture: ${link} skipped (over ${EXTRA_PAGE_MS / 1000} s)`); continue; }
        manifest.pages.push(r.entry);
        log(`capture: ${link} ${r.entry.status}, ${r.entry.boxes.length} boxes${r.entry.errors.length ? `, error: ${r.entry.errors[0]}` : ''}`);
      }
    }));
    log(`capture: done in ${Math.round((Date.now() - began) / 1000)} s`);

    if (manifest.webgl.lost > 0) warnings.push(`${manifest.webgl.lost} WebGL context(s) were lost under software rendering. Effects on this site may be missing from the capture.`);
    if (manifest.webgl.contexts.length === 0) warnings.push('No WebGL context was created on the home page.');
    const blank = manifest.pages.flatMap((p) => p.canvases).filter((c) => c.likelyBlank);
    if (blank.length) warnings.push(`${blank.length} canvas(es) look blank in the capture (software rendering may not have drawn them).`);
    const load = manifest.sequences.find((s) => s.name === 'load');
    if (load && load.frames.length < 5) warnings.push(`Only ${load.frames.length} frames were produced in the first seconds, so early animation may be missing.`);
  } finally {
    // closing the contexts one by one waited behind a busy WebGL page for minutes; the browser goes in one step,
    // and the task does not wait more than 10 s for it (the process ends with the task anyway)
    const closeAt = Date.now();
    await Promise.race([browser.close().catch(() => undefined), sleep(10_000)]);
    log(`capture: browser closed in ${Math.round((Date.now() - closeAt) / 100) / 10}s`);
  }
  return manifest;
}
