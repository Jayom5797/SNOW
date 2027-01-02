/*
 * Snow film engine. One function of time: film.seek(t) draws the frame at t seconds on one 2D canvas.
 * Nothing depends on the wall clock, the frame before, or Math.random, so any frame can be rendered on its own,
 * on any machine, in any order. That is what lets a film be split into segments rendered in parallel.
 *
 * Input: a resolved timeline (times in seconds) and preloaded assets:
 *   assets.images[id] = HTMLImageElement | ImageBitmap (screenshots, logos drawn as images)
 *   assets.points[id] = [[x, y, z, value], ...] normalised to -1..1 (decoded point sets, or points sampled from a logo)
 *
 * Event types: background, words, title, screen, diagram, particles, fact, logo, captions.
 * Every event has start and end (seconds) and its own params. Unknown types are ignored, never thrown on.
 */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ small maths
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, f) => a + (b - a) * f;
  const smooth = (a, b, x) => {
    const k = clamp((x - a) / (b - a || 1e-9));
    return k * k * (3 - 2 * k);
  };
  const expo = (a, b, x) => {
    const k = clamp((x - a) / (b - a || 1e-9));
    return k === 1 ? 1 : 1 - Math.pow(2, -10 * k);
  };
  /** 0 before start, 1 inside, 0 after end, with soft edges. */
  const window_ = (t, a, b, fin = 0.45, fout = 0.45) => Math.min(smooth(a, a + fin, t), 1 - smooth(b - fout, b, t));
  function seeded(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  }
  function hexToRgb(hex) {
    const h = String(hex || '#ffffff').replace('#', '');
    const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }
  const rgba = (hex, a) => {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${clamp(a)})`;
  };

  // ------------------------------------------------------------------ text
  function font(size, weight, family) {
    return `${weight || 600} ${Math.round(size)}px ${family || 'Inter, "Helvetica Neue", Arial, sans-serif'}`;
  }
  /** Splits words into lines that fit maxW. Returns [{words:[{w,width}], width}]. */
  function layoutWords(ctx, words, size, weight, family, maxW) {
    ctx.font = font(size, weight, family);
    const space = ctx.measureText(' ').width;
    const lines = [];
    let line = { words: [], width: 0 };
    for (const w of words) {
      const width = ctx.measureText(w).width;
      const add = line.words.length ? space + width : width;
      if (line.words.length && line.width + add > maxW) {
        lines.push(line);
        line = { words: [], width: 0 };
      }
      line.words.push({ w, width });
      line.width += line.words.length > 1 ? space + width : width;
    }
    if (line.words.length) lines.push(line);
    return { lines, space };
  }

  /** Emoji and pictographs are dropped: the render machine has no colour emoji font, and they read as clutter. */
  const plain = (s) =>
    String(s || '')
      .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  /** A node label as [name, note]: lines from "\n" or "<br/>", the note being the rest joined. */
  function labelLines(label) {
    const lines = String(label || '')
      .split(/\n|<br\s*\/?>/i)
      .map(plain)
      .filter(Boolean);
    return [lines[0] || '', lines.slice(1).join(', ')];
  }

  // ------------------------------------------------------------------ the toolbox for designed scenes
  /**
   * The drawing kit a scene artist's code gets as `s`. Everything is a pure function of the scene time, so a designed
   * scene renders the same on any segment. All text goes through s.text, which wraps it and records its box for the checks.
   * Techniques follow the Snow skills: kinetic type, isometric floor, blueprint grid, data bars and counters,
   * annotation rings, code block, glow, particles, grain and vignette.
   */
  function makeTools(ctx, W, H, U, pal, images, boxes, fam) {
    const mono = '"DejaVu Sans Mono", "JetBrains Mono", Menlo, monospace';
    const colorOf = (c) => (c && pal[c] ? pal[c] : c || pal.text);
    const tools = {
      w: W,
      h: H,
      U,
      palette: pal,
      clamp,
      lerp,
      smooth,
      ease: {
        out: (x) => 1 - Math.pow(1 - clamp(x), 3),
        inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
        expo: (x) => (clamp(x) === 1 ? 1 : 1 - Math.pow(2, -10 * clamp(x))),
        back: (x) => {
          const k = clamp(x) - 1;
          return 1 + 2.7 * k * k * k + 1.7 * k * k;
        },
      },
      /** 0..1 progress between two scene times. */
      at: (t, a, b) => clamp((t - a) / Math.max(1e-6, b - a)),
      /** a stable pseudo-random number for a seed (never Math.random) */
      rand: (seed) => {
        const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
        return x - Math.floor(x);
      },
      /** Wrapped text. opts: size (1080p px), weight, font 'sans'|'mono', color (hex or palette role), align, maxWidth, maxLines, alpha, lineHeight, baseline 'top'|'middle'. Returns {w, h, lines}. */
      text(str, x, y, o) {
        o = o || {};
        const size = (o.size || 40) * U;
        const f = o.font === 'mono' ? mono : fam;
        const words = plain(str).split(' ').filter(Boolean);
        if (!words.length) return { w: 0, h: 0, lines: 0 };
        const maxW = o.maxWidth ? o.maxWidth : W * 0.8;
        const { lines } = layoutWords(ctx, words, size, o.weight || 600, f, maxW);
        const shown = lines.slice(0, o.maxLines || 6);
        const lh = size * (o.lineHeight || 1.18);
        ctx.save();
        ctx.font = font(size, o.weight || 600, f);
        ctx.fillStyle = colorOf(o.color);
        ctx.globalAlpha *= clamp(o.alpha === undefined ? 1 : o.alpha);
        ctx.textBaseline = 'alphabetic';
        const top = o.baseline === 'middle' ? y - (shown.length * lh) / 2 : y;
        let wMax = 0;
        shown.forEach((line, i) => {
          const text = line.words.map((q) => q.w).join(' ');
          const lw = line.width;
          wMax = Math.max(wMax, lw);
          const lx = o.align === 'center' ? x - lw / 2 : o.align === 'right' ? x - lw : x;
          const ly = top + i * lh + size * 0.82;
          ctx.fillText(text, lx, ly);
          boxes.push({ id: 'scene', text, x: lx, y: ly - size * 0.8, w: lw, h: size, size, alpha: ctx.globalAlpha });
        });
        ctx.restore();
        return { w: wMax, h: shown.length * lh, lines: shown.length };
      },
      /** A preloaded picture or screen by id, cover or contain, with rounded corners. */
      image(id, x, y, w, h, o) {
        o = o || {};
        const img = images[id];
        if (!img) return false;
        const iw = img.width || 1;
        const ih = img.height || 1;
        const k = o.fit === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
        const dw = iw * k * (o.zoom || 1);
        const dh = ih * k * (o.zoom || 1);
        ctx.save();
        ctx.globalAlpha *= clamp(o.alpha === undefined ? 1 : o.alpha);
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, (o.radius || 0) * U);
        ctx.clip();
        ctx.drawImage(img, x + (w - dw) * (o.focusX === undefined ? 0.5 : o.focusX), y + (h - dh) * (o.focusY === undefined ? 0.5 : o.focusY), dw, dh);
        ctx.restore();
        return true;
      },
      /** Isometric projection of floor units (x, y) and height z (1080p px) around an origin. */
      iso(x, y, z, o) {
        o = o || {};
        const s = (o.unit || 60) * U;
        return [(o.ox === undefined ? W / 2 : o.ox) + (x - y) * s * 0.866, (o.oy === undefined ? H / 2 : o.oy) + (x + y) * s * 0.5 - (z || 0) * U];
      },
      /** An isometric box: floor position, footprint and height. Faces in palette roles or hex. */
      isoBox(x, y, wx, wy, hz, o) {
        o = o || {};
        const p = (a, b, c) => tools.iso(a, b, c, o);
        const face = (pts, fill) => {
          ctx.beginPath();
          pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
          ctx.closePath();
          ctx.fillStyle = colorOf(fill);
          ctx.fill();
          ctx.strokeStyle = rgba(pal.text, 0.18);
          ctx.lineWidth = 1 * U;
          ctx.stroke();
        };
        ctx.save();
        ctx.globalAlpha *= clamp(o.alpha === undefined ? 1 : o.alpha);
        face([p(x, y + wy, 0), p(x + wx, y + wy, 0), p(x + wx, y + wy, hz), p(x, y + wy, hz)], o.left || pal.surface);
        face([p(x + wx, y, 0), p(x + wx, y + wy, 0), p(x + wx, y + wy, hz), p(x + wx, y, hz)], o.right || rgba(pal.muted, 0.35));
        face([p(x, y, hz), p(x + wx, y, hz), p(x + wx, y + wy, hz), p(x, y + wy, hz)], o.top || rgba(pal.accent, 0.5));
        ctx.restore();
      },
      /** A background grid: 'blueprint' (fine and bold lines), 'lines' or 'dots'. */
      grid(kind, o) {
        o = o || {};
        const sp = (o.spacing || 48) * U;
        ctx.save();
        ctx.strokeStyle = colorOf(o.color || 'muted');
        ctx.fillStyle = colorOf(o.color || 'muted');
        ctx.globalAlpha *= o.alpha === undefined ? 0.16 : o.alpha;
        if (kind === 'dots') {
          for (let y = sp / 2; y < H; y += sp) for (let x = sp / 2; x < W; x += sp) ctx.fillRect(x - U, y - U, 2 * U, 2 * U);
        } else {
          for (let x = 0, i = 0; x <= W; x += sp, i++) {
            ctx.lineWidth = (kind === 'blueprint' && i % 4 === 0 ? 1.6 : 0.8) * U;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, H);
            ctx.stroke();
          }
          for (let y = 0, i = 0; y <= H; y += sp, i++) {
            ctx.lineWidth = (kind === 'blueprint' && i % 4 === 0 ? 1.6 : 0.8) * U;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
            ctx.stroke();
          }
        }
        ctx.restore();
      },
      /** Bars growing to their values (0..1 of the largest) in a rectangle, with labels under them. */
      bars(x, y, w, h, values, labels, p, o) {
        o = o || {};
        const n = Math.max(1, values.length);
        const max = Math.max(...values.map((v) => Math.abs(v)), 1e-9);
        const gap = w * 0.06;
        const bw = (w - gap * (n - 1)) / n;
        values.forEach((v, i) => {
          const k = tools.ease.out(clamp(p * n - i * 0.6));
          const bh = (Math.abs(v) / max) * h * k;
          ctx.fillStyle = colorOf(o.focus === i ? 'accent' : o.color || 'muted');
          ctx.fillRect(x + i * (bw + gap), y + h - bh, bw, bh);
          if (labels && labels[i]) tools.text(labels[i], x + i * (bw + gap) + bw / 2, y + h + 12 * U, { size: o.labelSize || 22, align: 'center', color: 'muted', maxWidth: bw + gap, font: 'mono' });
        });
      },
      /** A value counting up: digits roll to the final string; non-digits stay. */
      counter(value, x, y, p, o) {
        o = o || {};
        const str = String(value);
        const k = tools.ease.expo(p);
        const rolled = str.replace(/\d/g, (d, i) => String(Math.floor(Number(d) * k + (1 - k) * tools.rand(i + 1) * 9) % 10));
        return tools.text(k > 0.98 ? str : rolled, x, y, Object.assign({ size: 160, weight: 700, color: 'accent' }, o));
      },
      /** A rounded ring that draws itself around a rectangle (0..1). */
      ring(x, y, w, h, p, o) {
        o = o || {};
        const per = 2 * (w + h);
        ctx.save();
        ctx.strokeStyle = colorOf(o.color || 'accent');
        ctx.lineWidth = (o.width || 3) * U;
        ctx.setLineDash([per * clamp(p), per]);
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, (o.radius || 12) * U);
        ctx.stroke();
        ctx.restore();
      },
      /** A line or arrow drawing itself from (x1, y1) to (x2, y2). */
      arrow(x1, y1, x2, y2, p, o) {
        o = o || {};
        const k = clamp(p);
        const x = lerp(x1, x2, k);
        const y = lerp(y1, y2, k);
        ctx.save();
        ctx.strokeStyle = colorOf(o.color || 'accent');
        ctx.fillStyle = ctx.strokeStyle;
        ctx.lineWidth = (o.width || 2.5) * U;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x, y);
        ctx.stroke();
        if (o.head !== false && k > 0.05) {
          const a = Math.atan2(y2 - y1, x2 - x1);
          const s = 12 * U;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - s * Math.cos(a - 0.45), y - s * Math.sin(a - 0.45));
          ctx.lineTo(x - s * Math.cos(a + 0.45), y - s * Math.sin(a + 0.45));
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      },
      /** Lines of code in a panel, typed in by p, with highlighted line numbers. */
      codeBlock(lines, x, y, o) {
        o = o || {};
        const size = (o.size || 24) * U;
        const lh = size * 1.5;
        const w = o.width || W * 0.5;
        const p = o.p === undefined ? 1 : o.p;
        ctx.save();
        ctx.fillStyle = rgba(pal.surface, 0.92);
        ctx.beginPath();
        ctx.roundRect(x, y, w, lines.length * lh + size * 1.6, 14 * U);
        ctx.fill();
        ctx.restore();
        const total = lines.join('').length || 1;
        let used = 0;
        lines.forEach((line, i) => {
          const visible = Math.max(0, Math.min(line.length, Math.floor(p * total * 1.05) - used));
          used += line.length;
          if ((o.highlight || []).includes(i)) {
            ctx.fillStyle = rgba(pal.accent, 0.16);
            ctx.fillRect(x, y + size * 0.8 + i * lh - size * 0.2, w, lh);
          }
          if (visible > 0) tools.text(line.slice(0, visible), x + size, y + size * 0.8 + i * lh, { size: size / U, font: 'mono', weight: 450, color: (o.highlight || []).includes(i) ? 'text' : 'muted', maxWidth: w - size * 2, maxLines: 1 });
        });
      },
      /** A soft light. */
      glow(x, y, r, color, alpha) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, rgba(colorOf(color || 'accent'), alpha === undefined ? 0.35 : alpha));
        g.addColorStop(1, rgba(colorOf(color || 'accent'), 0));
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
      },
      /** Drifting motes, the same at any time t. */
      particles(seed, count, t, o) {
        o = o || {};
        ctx.save();
        const base = ctx.globalAlpha;
        ctx.fillStyle = colorOf(o.color || 'text');
        for (let i = 0; i < Math.min(count, 600); i++) {
          const rx = tools.rand(seed + i * 3.1);
          const ry = tools.rand(seed + i * 7.7);
          const sp = (o.speed || 12) * (0.4 + tools.rand(seed + i)) * U;
          const x = (rx * W + t * sp) % W;
          const y = (ry * H - t * sp * 0.4 + H) % H;
          ctx.globalAlpha = base * (o.alpha || 0.35) * (0.4 + 0.6 * tools.rand(seed + i * 1.3));
          const s = (1 + 2 * tools.rand(seed + i * 5.3)) * U;
          ctx.fillRect(x, y, s, s);
        }
        ctx.restore();
      },
      /** Film grain, seeded by time so each frame differs but renders the same every time. */
      grain(t, alpha) {
        ctx.save();
        ctx.globalAlpha *= alpha === undefined ? 0.06 : alpha;
        ctx.fillStyle = '#ffffff';
        const f = Math.floor(t * 24);
        for (let i = 0; i < 900; i++) ctx.fillRect(tools.rand(f * 1000 + i) * W, tools.rand(f * 1000 + i + 0.5) * H, U, U);
        ctx.restore();
      },
      vignette(alpha) {
        const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.75);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, `rgba(0,0,0,${alpha === undefined ? 0.55 : alpha})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      },
      /** Words that appear as they are spoken (words: [{w, t}] in scene seconds) or spread by p. Returns the text block size. */
      kinetic(words, x, y, t, o) {
        o = o || {};
        const size = (o.size || 72) * U;
        const f = o.font === 'mono' ? mono : fam;
        const list = words.map((q) => (typeof q === 'string' ? { w: q } : q));
        const { lines, space } = layoutWords(ctx, list.map((q) => plain(q.w)), size, o.weight || 700, f, o.maxWidth || W * 0.78);
        const lh = size * 1.12;
        let k = 0;
        ctx.save();
        const base = ctx.globalAlpha;
        ctx.font = font(size, o.weight || 700, f);
        lines.forEach((line, li) => {
          let lx = o.align === 'center' ? x - line.width / 2 : x;
          const ly = y + li * lh + size * 0.82;
          for (const word of line.words) {
            const q = list[k];
            const when = q && q.t !== undefined ? q.t : (o.start || 0) + k * (o.step || 0.18);
            k++;
            const a = tools.ease.expo(clamp((t - when + 0.05) / 0.45));
            ctx.globalAlpha = base * a;
            ctx.fillStyle = (o.highlight || []).includes(word.w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) ? pal.accent : colorOf(o.color);
            ctx.fillText(word.w, lx, ly + (1 - a) * 16 * U);
            boxes.push({ id: 'scene', text: word.w, x: lx, y: ly - size * 0.8, w: word.width, h: size, size, alpha: a });
            lx += word.width + space;
          }
        });
        ctx.restore();
        return { w: Math.max(0, ...lines.map((l) => l.width)), h: lines.length * lh };
      },
    };
    return tools;
  }

  // ------------------------------------------------------------------ scene templates (speed work)
  /**
   * Ready-made designed scenes built on the toolbox, one per common text moment. Each follows a Snow skill family:
   * statement (kinetic type), stat (data poster with a counter), quote (quote highlighter), poster (swiss grid),
   * split (editorial two-column), title (glow title card). s.data: heading, text, value, source, words, highlight.
   * o: background ('grid' | 'dots' | 'particles' | 'glow' | 'none'), align ('left' | 'center'), emphasis [lowercase words].
   */
  function backdrop(ctx, s, o) {
    const bg = o.background || 'glow';
    if (bg === 'grid') s.grid('blueprint', { spacing: 48, alpha: 0.1 });
    if (bg === 'dots') s.grid('dots', { spacing: 40, alpha: 0.22 });
    if (bg === 'particles') s.particles(17, 160, s.t, { speed: 9, alpha: 0.28 });
    if (bg === 'glow' || bg === 'particles') s.glow(s.w * 0.5, s.h * 0.42, 520 * s.U, 'accent', 0.16);
  }
  const numberIn = (str) => (String(str || '').match(/\d[\d,.]*\s*(%|x|ms|s|min|h|k|m)?/i) || [null])[0];
  const TEMPLATES = {
    statement(ctx, s, o) {
      backdrop(ctx, s, o);
      const left = o.align !== 'center';
      const x = left ? s.w * 0.08 : s.w * 0.5;
      const k = s.ease.out(s.at(s.t, 0.2, 1.1));
      if (left) {
        ctx.fillStyle = s.palette.accent;
        ctx.fillRect(x, s.h * 0.3, 6 * s.U, 150 * s.U * k);
      }
      const head = s.kinetic(String(s.data.heading || '').split(/\s+/).filter(Boolean), left ? x + 36 * s.U : x, s.h * 0.3, s.t, { size: 96, weight: 750, align: left ? 'left' : 'center', maxWidth: s.w * 0.78, highlight: o.emphasis || s.data.highlight || [], start: 0.25, step: 0.12 });
      if (s.data.text) s.text(s.data.text, left ? x + 36 * s.U : x, s.h * 0.3 + head.h + 36 * s.U, { size: 42, weight: 450, color: 'muted', align: left ? 'left' : 'center', maxWidth: s.w * 0.66, maxLines: 3, alpha: s.ease.out(s.at(s.t, 0.9, 1.7)) });
      if (s.data.source) s.text(s.data.source, left ? x + 36 * s.U : x, s.h * 0.72, { size: 22, font: 'mono', color: 'muted', align: left ? 'left' : 'center', alpha: 0.7 * s.at(s.t, 1.4, 2.2) });
    },
    stat(ctx, s, o) {
      backdrop(ctx, s, { ...o, background: o.background || 'grid' });
      const value = numberIn(s.data.heading) || numberIn(s.data.text);
      if (!value) return TEMPLATES.statement(ctx, s, o);
      const x = s.w * 0.08;
      const big = s.counter(value.trim(), x, s.h * 0.22, s.at(s.t, 0.2, 1.8), { size: 210, color: 'accent' });
      ctx.fillStyle = s.palette.muted;
      ctx.globalAlpha *= 0.5;
      ctx.fillRect(x, s.h * 0.22 + big.h + 18 * s.U, s.w * 0.84 * s.ease.out(s.at(s.t, 0.6, 1.6)), 2 * s.U);
      ctx.globalAlpha /= 0.5;
      s.text(s.data.heading, x, s.h * 0.22 + big.h + 44 * s.U, { size: 60, weight: 700, maxWidth: s.w * 0.84, maxLines: 2, alpha: s.ease.out(s.at(s.t, 0.8, 1.5)) });
      if (s.data.text) s.text(s.data.text, x, s.h * 0.62, { size: 36, color: 'muted', maxWidth: s.w * 0.6, maxLines: 2, alpha: s.ease.out(s.at(s.t, 1.2, 2)) });
      if (s.data.source) s.text(s.data.source, s.w * 0.92, s.h * 0.74, { size: 22, font: 'mono', color: 'muted', align: 'right', alpha: 0.7 * s.at(s.t, 1.4, 2.2) });
    },
    quote(ctx, s, o) {
      backdrop(ctx, s, { ...o, background: o.background || 'glow' });
      const x = s.w * 0.12;
      s.text('“', x - 40 * s.U, s.h * 0.16, { size: 220, weight: 700, color: 'accent', alpha: 0.5 * s.at(s.t, 0, 0.6) });
      const quote = String(s.data.text || s.data.heading || '').split(/\s+/).filter(Boolean);
      // the quote lights up word by word as the narration speaks, or at a steady pace
      const block = s.kinetic(quote, x + 30 * s.U, s.h * 0.3, s.t, { size: 58, weight: 600, maxWidth: s.w * 0.74, highlight: o.emphasis || s.data.highlight || [], start: 0.3, step: Math.min(0.2, Math.max(0.06, (s.d * 0.55) / Math.max(1, quote.length))) });
      if (s.data.heading && s.data.text) s.text(s.data.heading, x + 30 * s.U, s.h * 0.3 + block.h + 40 * s.U, { size: 34, weight: 700, color: 'accent', alpha: s.at(s.t, 1.2, 2) });
      if (s.data.source) s.text(s.data.source, x + 30 * s.U, s.h * 0.74, { size: 22, font: 'mono', color: 'muted', alpha: 0.7 * s.at(s.t, 1.4, 2.2) });
    },
    poster(ctx, s, o) {
      // a swiss grid: twelve columns, a narrow metadata rail, one big headline
      s.grid('lines', { spacing: (s.w * 0.84) / 12, alpha: 0.06 });
      const x = s.w * 0.08;
      const rail = s.w * 0.22;
      const k = s.ease.out(s.at(s.t, 0.1, 0.9));
      ctx.fillStyle = s.palette.accent;
      ctx.fillRect(x, s.h * 0.18, rail * k, 4 * s.U);
      if (s.data.source) s.text(s.data.source, x, s.h * 0.18 + 24 * s.U, { size: 20, font: 'mono', color: 'muted', maxWidth: rail - 20 * s.U, alpha: s.at(s.t, 0.6, 1.2) });
      const head = s.kinetic(String(s.data.heading || '').split(/\s+/).filter(Boolean), x + rail + 24 * s.U, s.h * 0.16, s.t, { size: 104, weight: 800, maxWidth: s.w * 0.84 - rail - 24 * s.U, highlight: o.emphasis || s.data.highlight || [], start: 0.3, step: 0.14 });
      if (s.data.text) s.text(s.data.text, x + rail + 24 * s.U, s.h * 0.16 + head.h + 30 * s.U, { size: 32, color: 'muted', maxWidth: s.w * 0.84 - rail - 24 * s.U, maxLines: 3, alpha: s.ease.out(s.at(s.t, 1.1, 1.9)) });
    },
    split(ctx, s, o) {
      backdrop(ctx, s, { ...o, background: o.background || 'dots' });
      const mid = s.w * 0.46;
      const k = s.ease.out(s.at(s.t, 0.2, 1));
      ctx.fillStyle = s.palette.accent;
      ctx.globalAlpha *= 0.8;
      ctx.fillRect(mid, s.h * 0.2, 2 * s.U, s.h * 0.5 * k);
      ctx.globalAlpha /= 0.8;
      s.kinetic(String(s.data.heading || '').split(/\s+/).filter(Boolean), s.w * 0.08, s.h * 0.24, s.t, { size: 80, weight: 750, maxWidth: mid - s.w * 0.12, highlight: o.emphasis || s.data.highlight || [], start: 0.2, step: 0.12 });
      // the supporting text as short lines, each arriving in turn
      const lines = String(s.data.text || '').split(/(?<=[.;:])\s+/).filter(Boolean).slice(0, 4);
      let y = s.h * 0.24;
      lines.forEach((line, i) => {
        const a = s.ease.out(s.at(s.t, 0.9 + i * 0.5, 1.5 + i * 0.5));
        s.ring(mid + 36 * s.U, y + 8 * s.U, 14 * s.U, 14 * s.U, a, { radius: 7, width: 2 });
        const h = s.text(line, mid + 70 * s.U, y, { size: 36, color: i === 0 ? 'text' : 'muted', maxWidth: s.w * 0.44, maxLines: 2, alpha: a });
        y += h.h + 26 * s.U;
      });
      if (s.data.source) s.text(s.data.source, mid + 70 * s.U, s.h * 0.74, { size: 20, font: 'mono', color: 'muted', alpha: 0.7 * s.at(s.t, 1.6, 2.4) });
    },
    title(ctx, s, o) {
      s.particles(23, 220, s.t, { speed: 8, alpha: 0.3 });
      s.glow(s.w * 0.5, s.h * 0.42, 620 * s.U * (0.8 + 0.2 * s.ease.out(s.at(s.t, 0, 1.5))), 'accent', 0.22);
      const k = s.ease.out(s.at(s.t, 0.1, 1.1));
      s.text(s.data.heading, s.w * 0.5, s.h * 0.34 + (1 - k) * 30 * s.U, { size: 128, weight: 800, align: 'center', maxWidth: s.w * 0.84, maxLines: 2, alpha: k });
      if (s.data.text) s.text(s.data.text, s.w * 0.5, s.h * 0.56, { size: 38, color: 'muted', align: 'center', maxWidth: s.w * 0.7, maxLines: 2, alpha: s.ease.out(s.at(s.t, 0.8, 1.6)) });
      void o;
    },
  };

  /** Compiles a scene artist's code. The checks in the director reject code that reaches outside the toolbox first. */
  function compileScene(code) {
    // eslint-disable-next-line no-new-func
    return new Function('ctx', 's', `"use strict";\n${code}`);
  }

  // ------------------------------------------------------------------ the film
  function createFilm(canvas, timeline, assets) {
    const ctx = canvas.getContext('2d', { alpha: false });
    const W = canvas.width;
    const H = canvas.height;
    const U = H / 1080; // one unit = one pixel at 1080p
    const pal = Object.assign({ bg: '#0b0a10', surface: '#15131d', text: '#f4f1ff', muted: '#a9a4bd', accent: '#a78bfa', accent2: '#5eead4' }, timeline.palette || {});
    const fam = timeline.font || 'Inter, "Helvetica Neue", Arial, sans-serif';
    const events = (timeline.events || []).slice().sort((a, b) => (a.layer || 0) - (b.layer || 0) || a.start - b.start);
    const words = timeline.words || []; // [{w, t, e}] global spoken word times
    const boxes = []; // text boxes drawn this frame, for the checks

    // caption phrases, worked out once: word indexes grouped by their phrase number
    const phrases = (() => {
      const out = [];
      let cur = [];
      let auto = 0;
      words.forEach((w, k) => {
        const prev = words[k - 1];
        const p = w.p !== undefined ? w.p : auto;
        const prevP = prev ? (prev.p !== undefined ? prev.p : null) : null;
        if (cur.length && (w.p !== undefined ? p !== prevP : false)) {
          out.push(cur);
          cur = [];
        }
        cur.push(k);
        if (w.p === undefined && (/[.!?]$/.test(w.w) || cur.length >= 7)) {
          out.push(cur);
          cur = [];
          auto++;
        }
      });
      if (cur.length) out.push(cur);
      const index = new Array(words.length);
      out.forEach((ph) => ph.forEach((k) => (index[k] = ph)));
      return index;
    })();
    const phraseOf = (k) => phrases[k] || [k];

    // particle field: one set of particles for the whole film, moving between targets on its own schedule
    const field = (() => {
      const sched = timeline.particles || [];
      if (!sched.length) return null;
      const targets = {};
      let n = 0;
      for (const s of sched) {
        const pts = assets.points[s.target];
        if (pts && !targets[s.target]) {
          targets[s.target] = pts;
          n = Math.max(n, pts.length);
        }
      }
      n = Math.min(n, timeline.maxParticles || 14000);
      if (!n) return null;
      const rnd = seeded(9173);
      const parts = [];
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2;
        const r = Math.sqrt(rnd());
        parts.push({ sx: Math.cos(a) * r * 1.9, sy: Math.sin(a) * r * 1.1, delay: rnd() * 0.5, phase: rnd() * Math.PI * 2, size: 0.8 + rnd() * 1.4 });
      }
      // each target sampled to n points (repeat when it has fewer), so any particle has a place in every shape
      const sampled = {};
      for (const [id, pts] of Object.entries(targets)) {
        // decoded values come in the source's own range (the tree's run 0..~30); brightness wants 0..1
        let max = 0;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (const p of pts) {
          if (p[3] > max) max = p[3];
          if (p[0] < x0) x0 = p[0];
          if (p[0] > x1) x1 = p[0];
          if (p[1] < y0) y0 = p[1];
          if (p[1] > y1) y1 = p[1];
        }
        const scale = max > 1 ? 1 / max : 1;
        // every shape is centred and fitted to -1..1, so "x, y, scale" in the schedule mean the same for any source
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        const half = Math.max(1e-6, (x1 - x0) / 2, (y1 - y0) / 2);
        const out = new Array(n);
        const step = pts.length / n;
        for (let i = 0; i < n; i++) {
          const p = pts[Math.floor(i * step) % pts.length];
          out[i] = [(p[0] - cx) / half, (p[1] - cy) / half, p[2] || 0, p[3] === undefined ? 1 : Math.sqrt(p[3] * scale)];
        }
        sampled[id] = out;
      }
      return { parts, sched, sampled, n };
    })();

    function particleTargetAt(t) {
      // schedule: [{target, start, end, x, y, scale, color}] where x,y in 0..1 of the frame and scale in frame heights
      const s = field.sched;
      let cur = null;
      let prev = null;
      for (const e of s) {
        if (t >= e.start) {
          prev = cur;
          cur = e;
        }
      }
      return { cur, prev };
    }

    function drawParticles(t) {
      if (!field) return;
      const { cur, prev } = particleTargetAt(t);
      if (!cur) return;
      const fadeIn = smooth(cur.start - 0.2, cur.start + 0.8, t) * (1 - smooth(cur.end - 0.6, cur.end, t));
      const alphaGlobal = prev && t < cur.start + 2.2 ? Math.max(fadeIn, 1 - smooth(prev.end - 0.6, prev.end, t)) : fadeIn;
      if (alphaGlobal <= 0.01) return;
      const place = (e, p, pt) => {
        const sc = (e.scale || 0.8) * H * 0.5;
        return [(e.x ?? 0.5) * W + pt[0] * sc, (e.y ?? 0.5) * H - pt[1] * sc];
      };
      const curPts = field.sampled[cur.target];
      const prevPts = prev ? field.sampled[prev.target] : null;
      const span = Math.max(0.6, cur.morph || 2.2);
      ctx.save();
      const col = hexToRgb(cur.color || pal.accent);
      for (let i = 0; i < field.n; i++) {
        const p = field.parts[i];
        const k = smooth(cur.start + p.delay * span * 0.5, cur.start + p.delay * span * 0.5 + span * 0.6, t);
        const to = place(cur, p, curPts[i]);
        let from;
        if (prevPts) from = place(prev, p, prevPts[i]);
        else from = [W / 2 + p.sx * H * 0.5, H / 2 + p.sy * H * 0.5];
        // mid-flight particles scatter a little, then settle
        const wob = Math.sin(k * Math.PI) * 26 * U;
        const x = lerp(from[0], to[0], k) + Math.cos(p.phase) * wob + Math.sin(t * 0.9 + p.phase) * 1.2 * U;
        const y = lerp(from[1], to[1], k) + Math.sin(p.phase) * wob + Math.cos(t * 0.8 + p.phase) * 1.2 * U;
        const v = curPts[i][3];
        const a = alphaGlobal * (0.55 + 0.45 * v);
        ctx.fillStyle = `rgba(${Math.min(255, col[0] + 60 * v)},${Math.min(255, col[1] + 60 * v)},${Math.min(255, col[2] + 50 * v)},${a})`;
        const s = p.size * U;
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
      ctx.restore();
    }

    // designed scenes: compiled once; a scene that throws on a frame is skipped for that frame and counted
    const tools = makeTools(ctx, W, H, U, pal, assets.images, boxes, fam);
    const scenes = {};
    const sceneErrors = {};
    for (const [id, sc] of Object.entries(timeline.scenes || {})) {
      try {
        scenes[id] = compileScene(sc.code);
      } catch (err) {
        sceneErrors[id] = String(err && err.message);
      }
    }

    /** One colour version of an image (a dark logo made light for a dark film). Made once and kept. */
    const tintCache = {};
    function tinted(id, img, color) {
      const key = id + '|' + color;
      if (tintCache[key]) return tintCache[key];
      const c = document.createElement('canvas');
      c.width = Math.max(1, img.width || 1);
      c.height = Math.max(1, img.height || 1);
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0, c.width, c.height);
      if (color === 'auto') {
        // only a logo that is mostly dark is recoloured; a light or colourful one is kept as it is
        const d = x.getImageData(0, 0, c.width, c.height).data;
        let sum = 0;
        let n = 0;
        for (let i = 0; i < d.length; i += 16) {
          if (d[i + 3] < 128) continue;
          sum += (d[i] + d[i + 1] + d[i + 2]) / 765;
          n++;
        }
        if (!n || sum / n >= 0.35) return (tintCache[key] = img);
      }
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = color === 'text' || color === 'auto' ? pal.text : color === 'accent' ? pal.accent : color;
      x.fillRect(0, 0, c.width, c.height);
      return (tintCache[key] = c);
    }

    // ---------------------------------------------------------------- event drawers
    const drawers = {
      background(e, t) {
        const g = ctx.createRadialGradient(W * (0.5 + 0.08 * Math.sin(t * 0.07)), H * 0.42, 0, W * 0.5, H * 0.5, W * 0.75);
        g.addColorStop(0, rgba(e.glow || pal.accent, 0.16));
        g.addColorStop(1, rgba(pal.bg, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        // slow dust for depth
        const rnd = seeded(31);
        ctx.fillStyle = rgba(pal.text, 0.12);
        for (let i = 0; i < 90; i++) {
          const x = (rnd() * W + t * (4 + rnd() * 6) * U) % W;
          const y = rnd() * H;
          const s = (0.6 + rnd() * 1.6) * U;
          ctx.fillRect(x, y, s, s);
        }
      },

      /** Words appear as they are spoken. params: text, size, y, align, x, weight, color, wordTimes?[] */
      words(e, t) {
        const a = window_(t, e.start, e.end, 0.3, 0.5);
        if (a <= 0) return;
        const list = plain(e.text).split(/\s+/).filter(Boolean);
        const size = (e.size || 72) * U;
        const maxW = (e.maxWidth || 0.78) * W;
        const { lines, space } = layoutWords(ctx, list, size, e.weight || 650, e.font || fam, maxW);
        const lh = size * 1.14;
        const total = lines.length * lh;
        const y0 = (e.y ?? 0.5) * H - total / 2 + size * 0.8;
        // wordTimes: given times; reveal: seconds between words (headings come in quickly); otherwise spread over the event
        const times = e.wordTimes && e.wordTimes.length === list.length
          ? e.wordTimes
          : e.reveal
            ? list.map((_, i) => e.start + 0.2 + i * e.reveal)
            : list.map((_, i) => e.start + 0.2 + (i * Math.max(0.2, e.end - e.start - 1.2)) / Math.max(1, list.length));
        let k = 0;
        ctx.save();
        ctx.textBaseline = 'alphabetic';
        if (e.shadow) {
          // text over a picture
          ctx.shadowColor = rgba('#000000', 0.75);
          ctx.shadowBlur = 18 * U;
          ctx.shadowOffsetY = 2 * U;
        }
        lines.forEach((line, li) => {
          const align = e.align || 'center';
          let x = align === 'center' ? (e.x ?? 0.5) * W - line.width / 2 : (e.x ?? 0.08) * W;
          const y = y0 + li * lh;
          for (const w of line.words) {
            const tw = times[k++];
            const p = expo(tw - 0.05, tw + 0.45, t);
            ctx.globalAlpha = a * p;
            ctx.fillStyle = e.highlight && e.highlight.includes(w.w.replace(/[^\w]/g, '').toLowerCase()) ? e.highlightColor || pal.accent : e.color || pal.text;
            ctx.font = font(size, e.weight || 650, e.font || fam);
            ctx.fillText(w.w, x, y + (1 - p) * 18 * U);
            boxes.push({ id: e.id, text: w.w, x, y: y - size * 0.8, w: w.width, h: size, size, alpha: ctx.globalAlpha });
            x += w.width + space;
          }
        });
        ctx.restore();
      },

      /** A small label above, a big line, an optional line under it. params: kicker, text, sub */
      title(e, t) {
        const a = window_(t, e.start, e.end, 0.5, 0.5);
        if (a <= 0) return;
        const rise = (1 - expo(e.start, e.start + 0.9, t)) * 30 * U;
        ctx.save();
        ctx.textAlign = 'center';
        const cx = (e.x ?? 0.5) * W;
        const cy = (e.y ?? 0.46) * H;
        if (e.kicker) {
          ctx.globalAlpha = a * 0.9;
          ctx.fillStyle = pal.accent;
          ctx.font = font(26 * U, 600, fam);
          ctx.fillText(String(e.kicker).toUpperCase(), cx, cy - 90 * U + rise);
          boxes.push({ id: e.id, text: e.kicker, x: cx - 300 * U, y: cy - 116 * U, w: 600 * U, h: 30 * U, size: 26 * U, alpha: a });
        }
        ctx.globalAlpha = a;
        ctx.fillStyle = pal.text;
        const size = (e.size || 96) * U;
        ctx.font = font(size, 700, e.font || fam);
        ctx.fillText(e.text || '', cx, cy + rise);
        const tw = ctx.measureText(e.text || '').width;
        boxes.push({ id: e.id, text: e.text, x: cx - tw / 2, y: cy - size * 0.8, w: tw, h: size, size, alpha: a });
        if (e.sub) {
          ctx.globalAlpha = a * smooth(e.start + 0.5, e.start + 1.2, t);
          ctx.fillStyle = pal.muted;
          ctx.font = font(34 * U, 450, fam);
          ctx.fillText(e.sub, cx, cy + 70 * U + rise);
          const sw = ctx.measureText(e.sub).width;
          boxes.push({ id: e.id, text: e.sub, x: cx - sw / 2, y: cy + 42 * U, w: sw, h: 34 * U, size: 34 * U, alpha: ctx.globalAlpha });
        }
        ctx.restore();
      },

      /**
       * A screenshot in a rounded panel that scrolls between two positions and rings chosen elements.
       * params: image (asset id), scale (CSS to image pixels, 1.5 for the capture), from, to (scroll y in CSS px),
       * rings: [{x, y, w, h (CSS px), at (seconds), label?}], side: 'center'|'left'|'right', tilt
       */
      screen(e, t) {
        const img = assets.images[e.image];
        if (!img) return;
        const a = window_(t, e.start, e.end, 0.6, 0.6);
        if (a <= 0) return;
        const css = e.scale || 1.5;
        const viewCss = { w: 1280, h: e.viewHeight || 800 };
        const pw = (e.width || 0.62) * W;
        const ph = pw * (viewCss.h / viewCss.w);
        const side = e.side || 'center';
        const cx = side === 'left' ? W * 0.36 : side === 'right' ? W * 0.64 : W * 0.5;
        const enter = expo(e.start, e.start + 1.1, t);
        const cy = H * (e.y ?? 0.5) + (1 - enter) * 60 * U;
        const maxScroll = Math.max(0, img.height / css - viewCss.h);
        const to = e.toFrac !== undefined ? e.toFrac * maxScroll : e.to || 0;
        const scroll = lerp(e.from || 0, to, smooth(e.start + 0.8, e.end - 0.8, t));
        const sy = clamp(scroll, 0, maxScroll);
        const x = cx - pw / 2;
        const y = cy - ph / 2;
        const rad = 18 * U;
        ctx.save();
        ctx.globalAlpha = a;
        // soft shadow and frame
        ctx.shadowColor = rgba('#000000', 0.55);
        ctx.shadowBlur = 60 * U;
        ctx.shadowOffsetY = 24 * U;
        ctx.beginPath();
        ctx.roundRect(x, y, pw, ph, rad);
        ctx.fillStyle = pal.surface;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.clip();
        const k = pw / (viewCss.w * css);
        ctx.drawImage(img, 0, sy * css, viewCss.w * css, viewCss.h * css, x, y, pw, ph);
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = a;
        ctx.strokeStyle = rgba(pal.text, 0.16);
        ctx.lineWidth = 1.5 * U;
        ctx.beginPath();
        ctx.roundRect(x, y, pw, ph, rad);
        ctx.stroke();
        // rings on real elements, placed from the element boxes measured during capture
        for (const r of e.rings || []) {
          const ra = window_(t, r.at, r.until || e.end - 0.3, 0.35, 0.35) * a;
          if (ra <= 0) continue;
          const rx = x + r.x * css * k - 8 * U;
          const ry = y + (r.y - sy) * css * k - 8 * U;
          const rw = r.w * css * k + 16 * U;
          const rh = r.h * css * k + 16 * U;
          if (ry + rh < y || ry > y + ph) continue;
          const grow = expo(r.at, r.at + 0.5, t);
          ctx.globalAlpha = ra;
          ctx.strokeStyle = pal.accent;
          ctx.lineWidth = 3.5 * U;
          ctx.beginPath();
          ctx.roundRect(rx - (1 - grow) * 20 * U, ry - (1 - grow) * 20 * U, rw + (1 - grow) * 40 * U, rh + (1 - grow) * 40 * U, 10 * U);
          ctx.stroke();
          if (r.label) {
            ctx.font = font(24 * U, 600, fam);
            const lw = ctx.measureText(r.label).width + 24 * U;
            ctx.fillStyle = pal.accent;
            ctx.beginPath();
            ctx.roundRect(rx, ry - 44 * U, lw, 36 * U, 8 * U);
            ctx.fill();
            ctx.fillStyle = pal.bg;
            ctx.fillText(r.label, rx + 12 * U, ry - 18 * U);
            boxes.push({ id: e.id, text: r.label, x: rx, y: ry - 44 * U, w: lw, h: 36 * U, size: 24 * U, alpha: ra });
          }
        }
        ctx.restore();
      },

      /**
       * A diagram that draws itself: each node traces on at its time, edges draw in, dots travel along them.
       * params: nodes [{id, label, at?}], edges [{from, to}], title?
       */
      diagram(e, t) {
        const a = window_(t, e.start, e.end, 0.5, 0.6);
        if (a <= 0) return;
        const nodes = e.nodes || [];
        const edges = e.edges || [];
        if (!nodes.length) return;
        // layers from the edges (longest path from a node with no incoming edge), left to right
        const layer = {};
        const incoming = {};
        for (const n of nodes) incoming[n.id] = 0;
        for (const ed of edges) if (incoming[ed.to] !== undefined) incoming[ed.to]++;
        for (const n of nodes) layer[n.id] = 0;
        for (let pass = 0; pass < nodes.length; pass++) {
          for (const ed of edges) if (layer[ed.from] !== undefined && layer[ed.to] !== undefined && layer[ed.to] < layer[ed.from] + 1) layer[ed.to] = Math.min(layer[ed.from] + 1, 6);
        }
        const cols = {};
        for (const n of nodes) (cols[layer[n.id]] = cols[layer[n.id]] || []).push(n);
        const keys = Object.keys(cols).map(Number).sort((x, y) => x - y);
        // box width first, so the outer boxes (not their centres) keep a margin from the frame edge
        const bw = Math.min(320 * U, ((0.9 * W) / Math.max(1, keys.length)) * 0.8);
        const left = 0.05 * W + bw / 2;
        const right = 0.95 * W - bw / 2;
        const top = (e.title ? 0.3 : 0.22) * H;
        const bottom = (timeline.words && timeline.words.length ? 0.76 : 0.86) * H; // room for captions
        const pos = {};
        keys.forEach((k, ci) => {
          const list = cols[k];
          list.forEach((n, ri) => {
            pos[n.id] = [keys.length === 1 ? W / 2 : lerp(left, right, ci / (keys.length - 1)), list.length === 1 ? (top + bottom) / 2 : lerp(top, bottom, ri / (list.length - 1))];
          });
        });
        const span = Math.max(1.5, e.end - e.start - 1.5);
        const at = (n, i) => (n.at !== undefined ? n.at : e.start + 0.6 + (i * span * 0.7) / Math.max(1, nodes.length));
        const nodeAt = {};
        nodes.forEach((n, i) => (nodeAt[n.id] = at(n, i)));
        const most = Math.max(...keys.map((k) => cols[k].length));
        const bh = Math.min(104 * U, ((bottom - top) / Math.max(1, most)) * 0.8);
        ctx.save();
        if (e.title) {
          ctx.globalAlpha = a;
          ctx.fillStyle = pal.text;
          ctx.font = font(54 * U, 650, fam);
          ctx.textAlign = 'center';
          ctx.fillText(e.title, W / 2, 0.14 * H);
          const tw = ctx.measureText(e.title).width;
          boxes.push({ id: e.id, text: e.title, x: W / 2 - tw / 2, y: 0.14 * H - 44 * U, w: tw, h: 54 * U, size: 54 * U, alpha: a });
        }
        // edges
        for (const ed of edges) {
          const p = pos[ed.from];
          const q = pos[ed.to];
          if (!p || !q) continue;
          const t0 = Math.max(nodeAt[ed.from], nodeAt[ed.to]) + 0.2;
          const k = expo(t0, t0 + 0.8, t);
          if (k <= 0) continue;
          const x1 = p[0] + bw / 2;
          const x2 = q[0] - bw / 2;
          const mx = (x1 + x2) / 2;
          const bez = (u) => {
            const iu = 1 - u;
            return [iu * iu * iu * x1 + 3 * iu * iu * u * mx + 3 * iu * u * u * mx + u * u * u * x2, iu * iu * iu * p[1] + 3 * iu * iu * u * p[1] + 3 * iu * u * u * q[1] + u * u * u * q[1]];
          };
          ctx.globalAlpha = a * 0.7;
          ctx.strokeStyle = rgba(pal.accent, 0.8);
          ctx.lineWidth = 2.2 * U;
          ctx.beginPath();
          const steps = 30;
          for (let s = 0; s <= steps * k; s++) {
            const [bx, by] = bez(s / steps);
            if (s === 0) ctx.moveTo(bx, by);
            else ctx.lineTo(bx, by);
          }
          ctx.stroke();
          if (k >= 1) {
            for (let d = 0; d < 2; d++) {
              const u = (((t - t0) * 0.45 + d * 0.5) % 1 + 1) % 1;
              const [dx, dy] = bez(u);
              ctx.globalAlpha = a * Math.sin(u * Math.PI);
              ctx.fillStyle = pal.accent2;
              ctx.beginPath();
              ctx.arc(dx, dy, 4.5 * U, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
        // nodes: the outline traces on, then fills, then the label appears
        ctx.textAlign = 'center';
        nodes.forEach((n) => {
          const [nx, ny] = pos[n.id];
          const t0 = nodeAt[n.id];
          const trace = expo(t0, t0 + 0.7, t);
          if (trace <= 0) return;
          const x = nx - bw / 2;
          const y = ny - bh / 2;
          const per = 2 * (bw + bh);
          ctx.globalAlpha = a;
          ctx.fillStyle = rgba(pal.surface, smooth(t0 + 0.4, t0 + 0.9, t));
          ctx.beginPath();
          ctx.roundRect(x, y, bw, bh, 14 * U);
          ctx.fill();
          ctx.setLineDash([per * trace, per]);
          ctx.strokeStyle = n.highlight ? pal.accent2 : pal.accent;
          ctx.lineWidth = 2.5 * U;
          ctx.stroke();
          ctx.setLineDash([]);
          const la = smooth(t0 + 0.35, t0 + 0.8, t);
          // first line is the name; a second line, if any, is a smaller note. Anything longer is left out.
          const [head, firstNote] = labelLines(n.label);
          let note = firstNote;
          const fit = (text, start, weight) => {
            let s = start;
            ctx.font = font(s, weight, fam);
            while (s > 12 * U && ctx.measureText(text).width > bw - 24 * U) {
              s -= 1 * U;
              ctx.font = font(s, weight, fam);
            }
            return s;
          };
          const hs = fit(head, Math.min(30 * U, bh * 0.34), 650);
          let ns = 0;
          if (note) {
            ns = Math.max(18 * U, fit(note, Math.min(21 * U, bh * 0.24), 450));
            ctx.font = font(ns, 450, fam);
            const words = note.split(' ');
            while (words.length > 1 && ctx.measureText(note).width > bw - 24 * U) {
              words.pop();
              note = words.join(' ').replace(/[,;:]$/, '') + '…';
            }
          }
          const blockH = hs + (note ? ns * 1.35 : 0);
          const hy = ny - blockH / 2 + hs * 0.82;
          ctx.globalAlpha = a * la;
          ctx.fillStyle = pal.text;
          ctx.font = font(hs, 650, fam);
          ctx.fillText(head, nx, hy);
          const lw = ctx.measureText(head).width;
          boxes.push({ id: e.id, text: head, x: nx - lw / 2, y: hy - hs * 0.8, w: lw, h: hs, size: hs, alpha: a * la });
          if (note) {
            ctx.fillStyle = pal.muted;
            ctx.font = font(ns, 450, fam);
            ctx.fillText(note, nx, hy + ns * 1.35);
            const nw = ctx.measureText(note).width;
            boxes.push({ id: e.id, text: note, x: nx - nw / 2, y: hy + ns * 1.35 - ns * 0.8, w: nw, h: ns, size: ns, alpha: a * la });
          }
        });
        ctx.restore();
      },

      /**
       * A picture from the repository filling the frame, with a slow zoom toward a focus point (a Ken Burns move).
       * A picture far from 16:9 (portrait, square, very wide) is shown whole in a panel over a dimmed, enlarged copy of itself.
       * params: image, zoomFrom, zoomTo, focusX, focusY (0..1 of the picture)
       */
      still(e, t) {
        const img = assets.images[e.image];
        if (!img) return;
        const a = window_(t, e.start, e.end, 0.7, 0.7);
        if (a <= 0) return;
        const k = smooth(e.start, e.end, t);
        // at least 1.03, so the slow camera drift of the whole frame never uncovers an edge
        const z = Math.max(1.03, lerp(e.zoomFrom || 1, e.zoomTo || 1.08, k));
        const iw = img.width || 1;
        const ih = img.height || 1;
        const aspect = iw / ih;
        const fx = e.focusX ?? 0.5;
        const fy = e.focusY ?? 0.5;
        const cover = (scale) => {
          const s = Math.max(W / iw, H / ih) * scale;
          const dw = iw * s;
          const dh = ih * s;
          // centred on the focus point, clamped so an edge of the picture never shows
          const x = clamp(W / 2 - dw * fx, W - dw, 0);
          const y = clamp(H / 2 - dh * fy, H - dh, 0);
          return [x, y, dw, dh];
        };
        ctx.save();
        ctx.globalAlpha = a;
        if (aspect > 1.3 && aspect < 2.3) {
          const [x, y, dw, dh] = cover(z);
          ctx.drawImage(img, x, y, dw, dh);
        } else {
          const [bx, by, bw, bh] = cover(1.15);
          ctx.filter = 'blur(28px) brightness(0.45)';
          ctx.drawImage(img, bx, by, bw, bh);
          ctx.filter = 'none';
          const s = Math.min((W * 0.84) / iw, (H * 0.78) / ih) * lerp(1, z, 0.5);
          const dw = iw * s;
          const dh = ih * s;
          ctx.shadowColor = rgba('#000000', 0.6);
          ctx.shadowBlur = 60 * U;
          ctx.beginPath();
          ctx.roundRect(W / 2 - dw / 2, H * 0.47 - dh / 2, dw, dh, 16 * U);
          ctx.clip();
          ctx.shadowColor = 'transparent';
          ctx.drawImage(img, W / 2 - dw / 2, H * 0.47 - dh / 2, dw, dh);
        }
        ctx.restore();
        // darker top and bottom, so a heading and the captions stay readable on any picture
        ctx.save();
        ctx.globalAlpha = a;
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, rgba('#000000', 0.5));
        g.addColorStop(0.28, rgba('#000000', 0));
        g.addColorStop(0.7, rgba('#000000', 0));
        g.addColorStop(1, rgba('#000000', 0.55));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      },

      /** A 3D model from the repository turning on screen; its WebGL canvas is drawn at the shot's time. params: model, rpm, elevation, startAngle */
      model(e, t) {
        const m = assets.models && assets.models[e.model];
        if (!m) return;
        const a = window_(t, e.start, e.end, 0.8, 0.8);
        if (a <= 0) return;
        const dt = t - e.start;
        const angle = (e.startAngle || 0.4) + (dt * (e.rpm || 9) * 2 * Math.PI) / 60;
        const frame = m.draw(angle, dt, e.elevation || 0.28);
        if (!frame) return;
        const k = Math.min(W / frame.width, (H * 0.74) / frame.height);
        const dw = frame.width * k;
        const dh = frame.height * k;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.drawImage(frame, W / 2 - dw / 2, H * 0.47 - dh / 2, dw, dh);
        ctx.restore();
      },
      /** A scene template: params template (name in TEMPLATES), opts, data (heading, text, value, source, words, highlight). */
      template(e, t) {
        const draw = TEMPLATES[e.template] || TEMPLATES.statement;
        const a = window_(t, e.start, e.end, 0.45, 0.5);
        if (a <= 0) return;
        const d = Math.max(0.1, e.end - e.start);
        const s = Object.create(tools);
        s.t = t - e.start;
        s.d = d;
        s.p = clamp(s.t / d);
        s.data = e.data || {};
        ctx.save();
        ctx.globalAlpha = a;
        draw(ctx, s, e.opts || {});
        ctx.restore();
      },

      /** A designed scene: the artist's code drawing with the toolbox. params: scene (id in timeline.scenes), data */
      scene(e, t) {
        const fn = scenes[e.scene];
        if (!fn) return;
        const a = window_(t, e.start, e.end, 0.45, 0.5);
        if (a <= 0) return;
        const d = Math.max(0.1, e.end - e.start);
        const s = Object.create(tools);
        s.t = t - e.start;
        s.d = d;
        s.p = clamp(s.t / d);
        s.data = (timeline.scenes[e.scene] || {}).data || {};
        ctx.save();
        ctx.globalAlpha = a;
        try {
          fn(ctx, s);
        } catch (err) {
          sceneErrors[e.scene] = String(err && err.message);
        }
        ctx.restore();
      },

      /**
       * A diagram designed by the diagram artist: the parts that are always there, then each step rising into place
       * at its time (timed to the narration by the director). A slow push-in keeps it alive while it is read.
       * params: diagram (asset id), steps [{step, at}]
       */
      designed(e, t) {
        const d = assets.diagrams && assets.diagrams[e.diagram];
        if (!d) return;
        const a = window_(t, e.start, e.end, 0.5, 0.6);
        if (a <= 0) return;
        const z = lerp(1, 1.035, smooth(e.start, e.end, t));
        const dw = W * z;
        const dh = H * z;
        const x0 = (W - dw) / 2;
        const y0 = (H - dh) / 2;
        const times = {};
        for (const s of e.steps || []) times[s.step] = s.at;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.drawImage(d.base, x0, y0, dw, dh);
        d.layers.forEach((layer, i) => {
          const at = times[layer.step] !== undefined ? times[layer.step] : e.start + 0.6 + i * 0.7;
          const p = expo(at, at + 0.6, t);
          if (p <= 0) return;
          ctx.globalAlpha = a * p;
          ctx.drawImage(layer.img, x0, y0 + (1 - p) * 10 * U, dw, dh);
        });
        ctx.restore();
      },

      /** A fact on screen: a big value or line, a supporting line, and where it comes from. */
      fact(e, t) {
        const a = window_(t, e.start, e.end, 0.5, 0.5);
        if (a <= 0) return;
        ctx.save();
        ctx.textAlign = e.align === 'left' ? 'left' : 'center';
        const cx = e.align === 'left' ? 0.1 * W : (e.x ?? 0.5) * W;
        const cy = (e.y ?? 0.44) * H;
        const rise = (1 - expo(e.start, e.start + 0.8, t)) * 24 * U;
        const bigSize = (e.size || 120) * U;
        ctx.globalAlpha = a;
        ctx.fillStyle = e.color || pal.accent;
        ctx.font = font(bigSize, 700, fam);
        const big = layoutWords(ctx, plain(e.value).split(/\s+/).filter(Boolean), bigSize, 700, fam, 0.8 * W);
        big.lines.forEach((line, i) => {
          const text = line.words.map((w) => w.w).join(' ');
          const y = cy + rise + i * bigSize * 1.08;
          ctx.fillText(text, cx, y);
          boxes.push({ id: e.id, text, x: ctx.textAlign === 'left' ? cx : cx - line.width / 2, y: y - bigSize * 0.8, w: line.width, h: bigSize, size: bigSize, alpha: a });
        });
        const below = cy + rise + (big.lines.length - 1) * bigSize * 1.08 + 80 * U;
        if (e.text) {
          ctx.globalAlpha = a * smooth(e.start + 0.4, e.start + 1.0, t);
          ctx.fillStyle = pal.text;
          const s = 40 * U;
          const sub = layoutWords(ctx, plain(e.text).split(/\s+/).filter(Boolean), s, 500, fam, 0.7 * W);
          ctx.font = font(s, 500, fam);
          sub.lines.forEach((line, i) => {
            const text = line.words.map((w) => w.w).join(' ');
            ctx.fillText(text, cx, below + i * s * 1.25);
            boxes.push({ id: e.id, text, x: ctx.textAlign === 'left' ? cx : cx - line.width / 2, y: below + i * s * 1.25 - s * 0.8, w: line.width, h: s, size: s, alpha: ctx.globalAlpha });
          });
        }
        if (e.source) {
          // under the supporting line, clear of the captions at the bottom
          const lines = e.text ? layoutWords(ctx, plain(e.text).split(/\s+/).filter(Boolean), 40 * U, 500, fam, 0.7 * W).lines.length : 0;
          const sy = Math.min(H * 0.8, below + lines * 40 * U * 1.25 + 30 * U);
          ctx.globalAlpha = a * 0.75;
          ctx.fillStyle = pal.muted;
          ctx.font = font(24 * U, 500, fam);
          ctx.fillText(e.source, cx, sy);
          const sw = ctx.measureText(e.source).width;
          boxes.push({ id: e.id, text: e.source, x: ctx.textAlign === 'left' ? cx : cx - sw / 2, y: sy - 20 * U, w: sw, h: 24 * U, size: 24 * U, alpha: ctx.globalAlpha });
        }
        ctx.restore();
      },

      /** A logo image that scales in with a soft glow. params: image, width (share of frame width), x, y */
      logo(e, t) {
        const img = assets.images[e.image];
        if (!img) return;
        const a = window_(t, e.start, e.end, 0.7, 0.6);
        if (a <= 0) return;
        const k = expo(e.start, e.start + 1.4, t);
        const w = (e.width || 0.32) * W * lerp(0.86, 1, k);
        const h = w * ((img.height || 1) / (img.width || 1));
        const x = (e.x ?? 0.5) * W - w / 2;
        const y = (e.y ?? 0.45) * H - h / 2;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.shadowColor = rgba(pal.accent, 0.5);
        ctx.shadowBlur = 50 * U * k;
        ctx.drawImage(e.tint ? tinted(e.image, img, e.tint) : img, x, y, w, h);
        ctx.restore();
      },

      /** Spoken words shown at the bottom, a few at a time, the current one brighter. */
      /**
       * Captions: one phrase at a time (words carry a phrase number p), the words already spoken bright and the rest dim.
       * Without phrase numbers, a new phrase starts after a sentence end or every 7 words.
       */
      captions(e, t) {
        if (!words.length) return;
        let i = -1;
        for (let k = 0; k < words.length; k++) if (words[k].t <= t) i = k;
        if (i < 0) return;
        const phrase = phraseOf(i);
        const lastWord = words[phrase[phrase.length - 1]];
        const endT = (lastWord.e ?? lastWord.t + 0.4) + 0.5;
        if (t > endT) return;
        const fade = 1 - smooth(endT - 0.3, endT, t);
        const list = phrase.map((k) => words[k]);
        const text = list.map((w) => w.w).join(' ');
        ctx.save();
        const size = 34 * U;
        ctx.font = font(size, 600, fam);
        const space = ctx.measureText(' ').width;
        const widths = list.map((w) => ctx.measureText(w.w).width);
        const tw = widths.reduce((a, b) => a + b, 0) + space * (list.length - 1);
        ctx.globalAlpha = 0.85 * fade;
        ctx.fillStyle = rgba('#000000', 0.55);
        ctx.beginPath();
        ctx.roundRect(W / 2 - tw / 2 - 24 * U, H * 0.9 - size, tw + 48 * U, size * 1.6, 12 * U);
        ctx.fill();
        let x = W / 2 - tw / 2;
        list.forEach((w, k) => {
          ctx.globalAlpha = fade * (w.t <= t ? 1 : 0.42);
          ctx.fillStyle = pal.text;
          ctx.fillText(w.w, x, H * 0.9 + size * 0.22);
          x += widths[k] + space;
        });
        boxes.push({ id: e.id || 'captions', text, x: W / 2 - tw / 2, y: H * 0.9 - size * 0.8, w: tw, h: size, size, alpha: fade });
        ctx.restore();
      },
    };

    function seek(t) {
      boxes.length = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, W, H);
      // a slow camera: the whole frame drifts and breathes a little
      const cam = timeline.camera === false ? null : { s: 1 + 0.012 * Math.sin(t * 0.21), x: 6 * U * Math.sin(t * 0.13), y: 4 * U * Math.cos(t * 0.17) };
      if (cam) ctx.setTransform(cam.s, 0, 0, cam.s, (W - W * cam.s) / 2 + cam.x, (H - H * cam.s) / 2 + cam.y);
      for (const e of events) if (e.type === 'background') drawers.background(e, t);
      drawParticles(t);
      for (const e of events) {
        if (e.type === 'background' || e.type === 'captions') continue;
        if (t < e.start - 0.05 || t > e.end + 0.05) continue;
        const d = drawers[e.type];
        if (d) d(e, t);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const e of events) if (e.type === 'captions') drawers.captions(e, t);
      return boxes.slice();
    }

    return { seek, width: W, height: H, duration: timeline.durationSec, sceneErrors };
  }

  // ------------------------------------------------------------------ asset helpers
  /** Turns an image (for example a logo) into a point set by sampling its bright or opaque pixels. */
  function pointsFromImage(img, count, seed) {
    const w = 360;
    const h = Math.max(1, Math.round((w * (img.height || 1)) / (img.width || 1)));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    const on = [];
    for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
      const k = (y * w + i) * 4;
      // opaque pixels count, dark or light: a dark logo on a clear background still has a shape
      const lum = (d[k] + d[k + 1] + d[k + 2]) / 765;
      if (d[k + 3] > 100) on.push([i, y, Math.max(lum, 0.5)]);
    }
    if (!on.length) return [];
    const rnd = seeded(seed || 7);
    const s = Math.max(w, h) / 2;
    const out = [];
    for (let i = 0; i < count; i++) {
      const p = on[Math.floor(rnd() * on.length)];
      out.push([(p[0] + rnd() - w / 2) / s, -(p[1] + rnd() - h / 2) / s, 0, 0.4 + 0.6 * p[2]]);
    }
    return out;
  }

  /** Points along the outline of text, for a particle title. */
  function pointsFromText(text, count, fontFamily, seed) {
    const c = document.createElement('canvas');
    c.width = 1400;
    c.height = 300;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.font = `800 200px ${fontFamily || 'Inter, Arial, sans-serif'}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, 700, 150);
    const img = { width: 1400, height: 300 };
    const d = x.getImageData(0, 0, 1400, 300).data;
    const on = [];
    for (let y = 0; y < 300; y += 2) for (let i = 0; i < 1400; i += 2) if (d[(y * 1400 + i) * 4 + 3] > 128) on.push([i, y]);
    const rnd = seeded(seed || 11);
    const out = [];
    for (let i = 0; i < count && on.length; i++) {
      const p = on[Math.floor(rnd() * on.length)];
      out.push([(p[0] - 700) / 700, -(p[1] - 150) / 700, 0, 1]);
    }
    return out;
    void img;
  }

  root.SnowFilm = { createFilm, pointsFromImage, pointsFromText, templates: Object.keys(TEMPLATES), version: 3 };
})(typeof window !== 'undefined' ? window : globalThis);
