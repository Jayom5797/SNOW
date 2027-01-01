// Decoders for the component kit. A model never writes code here: it names a decoder from this fixed list and where
// its data is (file, variable, layout), and Snow's own code runs the decoder and checks the result.
// Every decoder returns { ok, ... } and never throws on bad input, so a wrong spec shows up as a failed component.

const MAX_POINTS = 60_000;

/** Finds the string value assigned to `variable` in a JS file: name = '...', name = atob('...'), name: "...". */
export function findStringLiteral(text, variable) {
  const v = variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:\\b|^)${v}\\s*[:=]\\s*(?:(?:window\\.)?atob\\(\\s*|Uint8Array\\.from\\(\\s*atob\\(\\s*)?(['"\`])`, 'm');
  const m = re.exec(text);
  if (!m) return null;
  const quote = m[1];
  const start = m.index + m[0].length;
  let end = start;
  while (end < text.length && text[end] !== quote) end += text[end] === '\\' ? 2 : 1;
  if (end >= text.length) return null;
  return { value: text.slice(start, end), line: text.slice(0, m.index).split('\n').length };
}

/** Finds a numeric array literal assigned to `variable`: name = [1, 2, 3] or name: [..]. */
export function findNumericArray(text, variable) {
  const v = variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:\\b|^)${v}\\s*[:=]\\s*(?:new\\s+(?:Float32|Float64|Int16|Int32|Uint8|Uint16)Array\\(\\s*)?\\[`, 'm');
  const m = re.exec(text);
  if (!m) return null;
  const start = m.index + m[0].length;
  const end = text.indexOf(']', start);
  if (end < 0) return null;
  const nums = text.slice(start, end).split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
  return { values: nums, line: text.slice(0, m.index).split('\n').length };
}

function base64Bytes(b64) {
  const clean = b64.replace(/\\n|\s/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;
  return Buffer.from(clean, 'base64');
}

/** Bounds and spread of a list of points, to catch a wrong layout (all points on a line, NaN, one cluster). */
function stats(points, dims) {
  const min = Array(dims).fill(Infinity);
  const max = Array(dims).fill(-Infinity);
  for (const p of points) for (let d = 0; d < dims; d++) {
    if (p[d] < min[d]) min[d] = p[d];
    if (p[d] > max[d]) max[d] = p[d];
  }
  const span = min.map((m, d) => max[d] - m);
  return { count: points.length, min, max, span };
}

/** Maps points into a unit box centred on 0 (the longest axis spans -1..1), keeping the aspect ratio. */
export function normalize(points, dims) {
  const s = stats(points, dims);
  const centre = s.min.map((m, d) => (m + s.max[d]) / 2);
  const scale = Math.max(...s.span.slice(0, Math.min(3, dims))) / 2 || 1;
  return points.map((p) => p.map((v, d) => (d < 3 ? (v - centre[d]) / scale : v)));
}

/**
 * base64-bitfields: every record is `bytesPerRecord` bytes read as one big-endian integer and cut into bit fields
 * from the highest bits down, e.g. 3 bytes = x:10, y:9, value:5. Fields named x, y and z become coordinates;
 * every field may carry `offset` and `scale` (value = (raw - offset) * scale) and `flip` (negate).
 */
function decodeBitfields(text, spec) {
  const lit = findStringLiteral(text, spec.variable);
  if (!lit) return { ok: false, error: `no string assigned to ${spec.variable}` };
  const bytes = base64Bytes(lit.value);
  if (!bytes) return { ok: false, error: `${spec.variable} is not base64` };
  const per = spec.bytesPerRecord;
  const totalBits = spec.fields.reduce((s, f) => s + f.bits, 0);
  if (totalBits > per * 8) return { ok: false, error: `fields need ${totalBits} bits but a record has ${per * 8}` };
  if (bytes.length % per !== 0) return { ok: false, error: `${bytes.length} bytes is not a multiple of ${per}` };
  const count = bytes.length / per;
  if (count > MAX_POINTS) return { ok: false, error: `${count} records is over the ${MAX_POINTS} limit` };
  const records = [];
  for (let i = 0; i < count; i++) {
    let n = 0;
    for (let b = 0; b < per; b++) n = n * 256 + bytes[i * per + b];
    let left = per * 8;
    const rec = {};
    for (const f of spec.fields) {
      left -= f.bits;
      const raw = Math.floor(n / 2 ** left) % 2 ** f.bits;
      let v = (raw - (f.offset ?? 0)) * (f.scale ?? 1);
      if (f.flip) v = -v;
      rec[f.name] = v;
    }
    records.push(rec);
  }
  return finishPoints(records, spec, lit.line, { bytes: bytes.length });
}

/** numeric-array: a flat list read `stride` numbers at a time, field names in order. */
function decodeNumeric(text, spec) {
  const arr = findNumericArray(text, spec.variable);
  if (!arr) return { ok: false, error: `no numeric array assigned to ${spec.variable}` };
  const stride = spec.fields.length;
  if (arr.values.length % stride !== 0) return { ok: false, error: `${arr.values.length} numbers is not a multiple of ${stride}` };
  const count = arr.values.length / stride;
  if (count > MAX_POINTS) return { ok: false, error: `${count} records is over the ${MAX_POINTS} limit` };
  const records = [];
  for (let i = 0; i < count; i++) {
    const rec = {};
    spec.fields.forEach((f, k) => {
      let v = (arr.values[i * stride + k] - (f.offset ?? 0)) * (f.scale ?? 1);
      if (f.flip) v = -v;
      rec[f.name] = v;
    });
    records.push(rec);
  }
  return finishPoints(records, spec, arr.line, {});
}

function finishPoints(records, spec, line, extra) {
  const axes = ['x', 'y', 'z'].filter((a) => spec.fields.some((f) => f.name === a));
  if (axes.length < 2) return { ok: false, error: 'a point set needs at least x and y fields' };
  const valueField = spec.fields.find((f) => !['x', 'y', 'z'].includes(f.name))?.name ?? null;
  const pts = records.map((r) => [r.x, r.y, r.z ?? 0, valueField ? r[valueField] : 1]);
  if (pts.some((p) => p.some((v) => !Number.isFinite(v)))) return { ok: false, error: 'some values are not numbers' };
  const s = stats(pts, 3);
  const spread = Math.min(s.span[0], s.span[1]);
  if (!(spread > 0)) return { ok: false, error: 'all points lie on a line or in one place' };
  // A real shape fills its box unevenly; random noise from a wrong layout fills it uniformly.
  const grid = new Map();
  for (const p of pts) {
    const k = `${Math.floor(((p[0] - s.min[0]) / (s.span[0] || 1)) * 15.999)},${Math.floor(((p[1] - s.min[1]) / (s.span[1] || 1)) * 15.999)}`;
    grid.set(k, (grid.get(k) ?? 0) + 1);
  }
  const filled = grid.size / 256;
  // Measured on ReAmplify's tree: the right layout fills 79% of a 16x16 grid; wrong layouts filled 76% to 100%.
  // Only an almost even fill is rejected here. Orientation and "is this a shape at all" are left to the preview check.
  if (pts.length >= 500 && filled >= 0.95) {
    return { ok: false, error: `the ${pts.length} points fill their box almost evenly (${Math.round(filled * 100)}%), so the layout is probably wrong` };
  }
  const normal = normalize(pts, 3);
  let near = 0;
  for (let i = 1; i < normal.length; i++) if (Math.hypot(normal[i][0] - normal[i - 1][0], normal[i][1] - normal[i - 1][1]) < 0.06) near++;
  return {
    ok: true,
    kind: 'point-set',
    line,
    count: pts.length,
    dims: axes.length,
    valueField,
    bounds: { min: s.min, max: s.max },
    gridFill: Math.round(filled * 1000) / 1000,
    // share of points that sit next to the one before them in the file: low values are a hint, not proof, of a wrong layout
    orderCoherence: Math.round((near / Math.max(1, normal.length - 1)) * 100) / 100,
    points: normal,
    ...extra,
  };
}

/**
 * A cleaned copy of an SVG file: no scripts, no foreignObject, no event handlers, no links outside the file.
 * It is drawn as an image (where SVG cannot run scripts anyway), so the browser applies transforms and layout correctly.
 */
export function cleanSvg(text) {
  let s = String(text);
  if (s.length > 400_000) return null;
  s = s.replace(/<\?xml[^>]*>/gi, '').replace(/<!DOCTYPE[^>]*>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(script|foreignObject|iframe|object|embed|audio|video)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<(script|foreignObject|iframe|object|embed|audio|video)\b[^>]*\/>/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // links are allowed only to fragments inside the file (gradients, clip paths)
  s = s.replace(/\s(?:xlink:)?href\s*=\s*("|')(?!#)[^"']*\1/gi, '');
  s = s.replace(/url\(\s*(['"]?)(?!#)[^)'"]*\1\s*\)/gi, 'none');
  const open = /<svg\b[^>]*>/i.exec(s);
  if (!open) return null;
  let tag = open[0];
  if (!/xmlns=/.test(tag)) tag = tag.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return s.slice(0, open.index) + tag + s.slice(open.index + open[0].length);
}

/** svg-path: the d attribute(s) of <path> elements in an SVG file, with the viewBox, plus the cleaned file to draw. */
function decodeSvgPath(text, spec) {
  const svg = cleanSvg(text);
  const viewBox = /viewBox=["']([^"']+)["']/.exec(text)?.[1] ?? null;
  const ds = [];
  const re = /<path\b[^>]*\sd=["']([^"']+)["'][^>]*>/g;
  for (let m; (m = re.exec(text)); ) {
    const fill = /\sfill=["']([^"']+)["']/.exec(m[0])?.[1] ?? null;
    ds.push({ d: m[1], fill });
  }
  if (!ds.length) return { ok: false, error: 'no <path d=...> in the file' };
  const chosen = spec.index !== undefined ? ds.slice(spec.index, spec.index + 1) : ds;
  if (!chosen.length) return { ok: false, error: `no path at index ${spec.index}` };
  const chars = chosen.reduce((s, p) => s + p.d.length, 0);
  if (chars > 200_000) return { ok: false, error: 'the path data is too long' };
  return { ok: true, kind: 'svg-path', viewBox, paths: chosen, pathCount: chosen.length, chars, svg: spec.index === undefined ? svg : null };
}

/** svg-path-string: a path d string assigned to a variable in code. */
function decodeSvgPathString(text, spec) {
  const lit = findStringLiteral(text, spec.variable);
  if (!lit) return { ok: false, error: `no string assigned to ${spec.variable}` };
  if (!/^\s*[Mm][\d\s.,\-+eEMmLlHhVvCcSsQqTtAaZz]+$/.test(lit.value)) return { ok: false, error: `${spec.variable} is not SVG path data` };
  return { ok: true, kind: 'svg-path', viewBox: spec.viewBox ?? null, paths: [{ d: lit.value, fill: null }], pathCount: 1, chars: lit.value.length, line: lit.line };
}

export const DECODERS = {
  'base64-bitfields': decodeBitfields,
  'numeric-array': decodeNumeric,
  'svg-path': decodeSvgPath,
  'svg-path-string': decodeSvgPathString,
};

/** Checks a spec's shape (it came from a model) before running it. Returns an error text or null. */
export function checkSpec(spec) {
  if (!spec || typeof spec !== 'object') return 'spec is not an object';
  if (!DECODERS[spec.decoder]) return `unknown decoder ${spec.decoder}`;
  if (typeof spec.file !== 'string' || !spec.file) return 'spec.file is missing';
  const name = /^[A-Za-z_$][\w$]{0,60}$/;
  if (['base64-bitfields', 'numeric-array', 'svg-path-string'].includes(spec.decoder) && !name.test(spec.variable ?? '')) return 'spec.variable is not a variable name';
  if (['base64-bitfields', 'numeric-array'].includes(spec.decoder)) {
    if (!Array.isArray(spec.fields) || spec.fields.length < 2 || spec.fields.length > 8) return 'spec.fields needs 2 to 8 fields';
    for (const f of spec.fields) {
      if (!/^[a-z][a-zA-Z0-9]{0,20}$/.test(f?.name ?? '')) return 'a field name is not valid';
      if (spec.decoder === 'base64-bitfields' && !(Number.isInteger(f.bits) && f.bits >= 1 && f.bits <= 32)) return `field ${f.name} needs bits from 1 to 32`;
      for (const k of ['offset', 'scale']) if (f[k] !== undefined && !Number.isFinite(f[k])) return `field ${f.name} ${k} is not a number`;
    }
    if (spec.decoder === 'base64-bitfields' && !(Number.isInteger(spec.bytesPerRecord) && spec.bytesPerRecord >= 1 && spec.bytesPerRecord <= 8)) return 'bytesPerRecord must be 1 to 8';
  }
  if (spec.decoder === 'svg-path' && spec.index !== undefined && !(Number.isInteger(spec.index) && spec.index >= 0)) return 'spec.index must be a whole number';
  return null;
}

/** Runs a spec against the text of its file. */
export function runDecoder(spec, text) {
  const problem = checkSpec(spec);
  if (problem) return { ok: false, error: problem };
  try {
    return DECODERS[spec.decoder](text, spec);
  } catch (err) {
    return { ok: false, error: `decoder failed: ${err instanceof Error ? err.message : String(err)}` };
  }
}
