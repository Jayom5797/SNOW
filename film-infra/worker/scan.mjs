// Plain-code scan of a repository folder. No model, nothing is run. Everything it reports carries its file and line,
// so later steps (and the user) can check the source. Output is data for the component kit.
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.html', '.htm', '.css', '.scss', '.svg', '.md', '.mdx', '.json', '.jsonc', '.yml', '.yaml', '.toml', '.txt', '.py', '.go', '.rs', '.vue', '.svelte', '.glsl', '.frag', '.vert']);
const MAX_TEXT_BYTES = 1024 * 1024;
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const rel = (root, file) => path.relative(root, file).split(path.sep).join('/');

const SKIP_DIRS = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', 'target', '__pycache__', '.venv', '.turbo', '.amplify', 'coverage', '.worktrees']);
const MAX_FILES = 20_000;

function walk(root) {
  const out = [];
  const visit = (dir) => {
    for (const name of readdirSync(dir)) {
      if (out.length >= MAX_FILES) return;
      const full = path.join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        if (!SKIP_DIRS.has(name)) visit(full);
      } else if (st.isFile()) out.push({ full, path: rel(root, full), bytes: st.size, ext: path.extname(name).toLowerCase() });
    }
  };
  visit(root);
  return out;
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const short = (s, n) => (s.length > n ? `${s.slice(0, n)}...` : s);

// ---------------------------------------------------------------- visual candidates
const LIBS = ['three', 'pixi.js', '@pixi/react', 'p5', 'gsap', 'lottie-web', '@lottiefiles/react-lottie-player', 'framer-motion', 'motion', 'matter-js', 'd3', 'chart.js', 'recharts', '@react-three/fiber', '@react-three/drei', 'ogl', 'regl', 'babylonjs', '@babylonjs/core', 'tsparticles', 'react-tsparticles', 'canvas-confetti', 'animejs', 'mermaid', 'reactflow', '@xyflow/react', 'cytoscape', 'vis-network', 'leaflet', 'mapbox-gl'];

const SIGNALS = [
  ['webgl', /getContext\(\s*['"`](?:webgl2?|experimental-webgl)['"`]/, 4],
  ['shader', /gl_Position|gl_FragColor|#version\s+300\s+es|precision\s+(?:high|medium|low)p\s+float/, 3],
  ['canvas-2d', /getContext\(\s*['"`]2d['"`]/, 2],
  ['canvas-element', /<canvas\b|createElement\(\s*['"`]canvas['"`]\s*\)/, 1],
  ['animation-loop', /requestAnimationFrame\s*\(/, 1],
  ['css-keyframes', /@keyframes\s+[\w-]+/, 1],
  ['svg-animation', /<animate(?:Transform|Motion)?\b|stroke-dashoffset/, 1],
];

function findPayloads(text) {
  const payloads = [];
  // long base64 strings, often packed point sets: const oakPoints = atob('...')
  const b64 = /['"`]([A-Za-z0-9+/]{2000,}={0,2})['"`]/g;
  for (let m; (m = b64.exec(text)) && payloads.length < 8; ) {
    const before = text.slice(Math.max(0, m.index - 80), m.index);
    const named = /([A-Za-z_$][\w$]*)\s*(?:=|:)\s*(?:atob\(\s*|Uint8Array\.from\(\s*atob\(\s*)?$/.exec(before);
    payloads.push({ kind: 'base64-blob', name: named ? named[1] : null, line: lineOf(text, m.index), chars: m[1].length, approxBytes: Math.floor((m[1].length * 3) / 4) });
  }
  // long numeric arrays
  const nums = /\[(?:\s*-?\d+(?:\.\d+)?\s*,){200,}/g;
  for (let m; (m = nums.exec(text)) && payloads.length < 12; ) {
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    const named = /([A-Za-z_$][\w$]*)\s*(?:=|:)\s*$/.exec(before);
    payloads.push({ kind: 'numeric-array', name: named ? named[1] : null, line: lineOf(text, m.index), approxItems: (m[0].match(/,/g) ?? []).length });
  }
  // long SVG path strings
  const paths = /['"`](M[\d\s.,\-CcLlHhVvQqSsTtAaZzMm]{400,})['"`]/g;
  for (let m; (m = paths.exec(text)) && payloads.length < 16; ) {
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    const named = /([A-Za-z_$][\w$]*)\s*(?:=|:)\s*$/.exec(before);
    payloads.push({ kind: 'svg-path-string', name: named ? named[1] : null, line: lineOf(text, m.index), chars: m[1].length });
  }
  const svgPath = /<path\b[^>]*\sd=["']([^"']{300,})["']/g;
  for (let m; (m = svgPath.exec(text)) && payloads.length < 20; ) payloads.push({ kind: 'svg-path-element', name: null, line: lineOf(text, m.index), chars: m[1].length });
  return payloads;
}

function scanCandidate(file, text, declaredLibs) {
  const signals = [];
  let score = 0;
  for (const [name, re, weight] of SIGNALS) {
    const m = re.exec(text);
    if (m) {
      signals.push({ signal: name, line: lineOf(text, m.index) });
      score += weight;
    }
  }
  const payloads = findPayloads(text);
  for (const p of payloads) score += p.kind === 'base64-blob' ? 3 : 2;
  const importRe = new RegExp(`(?:from\\s+|require\\(\\s*|import\\s+)['"](${LIBS.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?:/[^'"]*)?['"]`, 'g');
  const used = new Set();
  for (let m; (m = importRe.exec(text)); ) used.add(m[1]);
  for (const lib of used) {
    signals.push({ signal: `lib:${lib}` });
    score += 2;
  }
  // minified or vendored third-party code is rarely the product's own effect
  const looksVendored = /(^|\/)(vendor|lib|libs|third[-_]?party)\//.test(file.path) || /\.min\.(js|css)$/.test(file.path) || /\b(three|jquery|lodash|gsap|p5)(\.min)?\.js$/.test(file.path);
  if (looksVendored) score = Math.max(0, score - 4);
  if (score < 3 && !payloads.length) return null;
  return {
    file: file.path,
    bytes: file.bytes,
    sha256: sha256(text),
    score,
    vendored: looksVendored,
    signals,
    payloads,
    excerpt: short(text.replace(/[A-Za-z0-9+/]{400,}/g, '<long-data>').slice(0, 600).replace(/\s+/g, ' '), 240),
  };
}

// ---------------------------------------------------------------- brand
const LOGO_NAME = /(^|\/)(logo|brand|favicon|icon|mark|wordmark)[^/]*\.(svg|png|ico|webp)$/i;
const GENERIC_FONTS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'inherit', 'initial', 'unset', 'emoji', 'math', 'fangsong']);

function scanBrand(files, texts) {
  const logos = files.filter((f) => LOGO_NAME.test(f.path) && f.bytes <= 300 * 1024).slice(0, 20).map((f) => ({ file: f.path, bytes: f.bytes, type: f.ext.slice(1) }));
  const colorMap = new Map();
  const addColor = (value, source, label) => {
    const v = value.toLowerCase();
    const e = colorMap.get(v) ?? { value: v, count: 0, sources: [] };
    e.count++;
    if (e.sources.length < 3) e.sources.push({ ...source, label: label ?? null });
    colorMap.set(v, e);
  };
  const fontFaces = [];
  const families = new Map();
  for (const f of files) {
    const text = texts.get(f.path);
    if (!text) continue;
    const isStyle = ['.css', '.scss'].includes(f.ext);
    const isDesign = /(^|\/)DESIGN\.md$/i.test(f.path) || /tailwind\.config\./.test(f.path);
    if (isStyle || isDesign || /(^|\/)(tokens|theme|colors)[^/]*\.(json|ts|js)$/i.test(f.path)) {
      const re = /(?:(--[\w-]+)\s*:\s*|['"]?([\w-]{2,30})['"]?\s*[:|=]\s*['"`]?)(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g;
      for (let m; (m = re.exec(text)); ) {
        const value = m[3].length === 4 ? `#${m[3][1]}${m[3][1]}${m[3][2]}${m[3][2]}${m[3][3]}${m[3][3]}` : m[3];
        addColor(value, { file: f.path, line: lineOf(text, m.index) }, m[1] ?? m[2]);
      }
    }
    if (isStyle || f.ext === '.html') {
      const ff = /@font-face\s*\{([^}]*)\}/g;
      for (let m; (m = ff.exec(text)) && fontFaces.length < 30; ) {
        const fam = /font-family\s*:\s*['"]?([^;'"]+)['"]?/.exec(m[1]);
        const src = /url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(m[1]);
        fontFaces.push({ family: fam ? fam[1].trim() : null, src: src ? src[1] : null, file: f.path, line: lineOf(text, m.index) });
      }
      const decl = /font-family\s*:\s*([^;}{]+)[;}]/g;
      for (let m; (m = decl.exec(text)); ) {
        const first = m[1].split(',')[0].trim().replace(/^['"]|['"]$/g, '');
        if (first && !GENERIC_FONTS.has(first.toLowerCase()) && !first.startsWith('var(')) families.set(first, (families.get(first) ?? 0) + 1);
      }
    }
  }
  const fontFiles = files.filter((f) => /\.(woff2?|ttf|otf)$/i.test(f.path)).slice(0, 30).map((f) => ({ file: f.path, bytes: f.bytes }));
  const fontDirs = new Set(fontFiles.map((f) => path.posix.dirname(f.file)));
  const licences = files.filter((f) => /(^|\/)(OFL|LICEN[CS]E|COPYING)[^/]*$/i.test(f.path) && [...fontDirs].some((d) => f.path.startsWith(`${d}/`) || path.posix.dirname(f.path) === d)).slice(0, 10).map((f) => f.path);
  return {
    logos,
    colors: [...colorMap.values()].sort((a, b) => b.count - a.count).slice(0, 40),
    fontFaces,
    fontFamilies: [...families.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([family, uses]) => ({ family, uses })),
    fontFiles,
    fontLicences: licences,
    designDoc: files.find((f) => /(^|\/)DESIGN\.md$/i.test(f.path))?.path ?? null,
  };
}

// ---------------------------------------------------------------- mermaid
// An id may hold single dashes (my-node) but not the dashes of an arrow (A-->B).
const NODE = String.raw`([A-Za-z_]\w*(?:-(?![-.>])\w+)*)(?:\s*(\[\[[^\]]*\]\]|\[[^\]]*\]|\(\([^)]*\)\)|\([^)]*\)|\{[^}]*\}|>[^\]]*\]))?`;
const EDGE = String.raw`(-->|---|-\.->|-\.-|==>|===|--[xo])(?:\s*\|([^|]*)\|)?`;
// an arrow with its text between the dashes: A -- yes --> B, A == text ==> B, A -. text .-> B
const EDGE_TEXT = String.raw`(?:--|==)\s+([^\n=>|-][^\n=>|]*?)\s+(?:-->|==>|---|===)|-\.\s+([^\n.>|]+?)\s+\.->`;

/**
 * The text of a node shape. Shapes nest ([(db)], ([stadium]), [[sub]]), so wrappers and quotes are removed until none are left.
 * <br/> becomes a line break; other tags and markdown emphasis are dropped.
 */
export function labelOf(raw) {
  if (!raw) return null;
  let s = raw.trim();
  for (let i = 0; i < 4; i++) {
    const before = s;
    s = s.replace(/^(\[\[|\[\(|\(\[|\[\/|\[\\|\[|\(\(|\(|\{\{|\{|>)/, '').replace(/(\]\]|\)\]|\]\)|\/\]|\\\]|\]|\)\)|\)|\}\}|\})$/, '').trim();
    s = s.replace(/^["'`]+|["'`]+$/g, '').trim();
    if (s === before) break;
  }
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/\*\*|__/g, '');
  return s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n') || null;
}

/** Parses the common flowchart forms: A[Label] --> B(Label), with optional |edge text|. Other diagram types are kept raw. */
export function parseMermaid(block) {
  const lines = block.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('%%'));
  const header = lines[0] ?? '';
  const type = /^(graph|flowchart)\b/i.test(header) ? 'flowchart' : header.split(/\s+/)[0] || 'unknown';
  if (type !== 'flowchart') return { type, nodes: [], edges: [], parsed: false };
  const nodes = new Map();
  const edges = [];
  const re = new RegExp(`${EDGE_TEXT}|${NODE}|${EDGE}`, 'g');
  for (const line of lines.slice(1)) {
    if (/^(subgraph|end|classDef|class|style|linkStyle|click|direction)\b/i.test(line)) continue;
    // "A & B --> C & D" links every node before an arrow to every node after it; chains link step by step.
    let group = [];
    let prevGroup = [];
    let pendingEdge = null;
    re.lastIndex = 0;
    for (let m; (m = re.exec(line)); ) {
      if (m[1] !== undefined || m[2] !== undefined) {
        // text between the dashes is the arrow's label, never a box
        prevGroup = group;
        group = [];
        pendingEdge = { label: labelOf(m[1] ?? m[2]) };
      } else if (m[3]) {
        const id = m[3];
        const label = labelOf(m[4]);
        const existing = nodes.get(id);
        nodes.set(id, { id, label: label ?? existing?.label ?? id });
        if (pendingEdge) for (const from of prevGroup) edges.push({ from, to: id, label: pendingEdge.label });
        group.push(id);
      } else if (m[5]) {
        prevGroup = group;
        group = [];
        pendingEdge = { label: m[6] ? labelOf(m[6]) : null };
      }
    }
  }
  return { type, nodes: [...nodes.values()].slice(0, 80), edges: edges.slice(0, 160), parsed: edges.length > 0 || nodes.size > 0 };
}

function scanMermaid(files, texts) {
  const out = [];
  for (const f of files) {
    if (!['.md', '.mdx'].includes(f.ext)) continue;
    const text = texts.get(f.path);
    if (!text) continue;
    const re = /```mermaid[^\n]*\n([\s\S]*?)```/g;
    for (let m; (m = re.exec(text)) && out.length < 30; ) {
      const parsed = parseMermaid(m[1]);
      // the raw block and the heading above it go to the diagram artist, which redraws any Mermaid type
      const before = text.slice(0, m.index);
      const heading = [...before.matchAll(/^#{1,4}\s+(.+)$/gm)].pop()?.[1]?.trim() ?? null;
      out.push({ file: f.path, line: lineOf(text, m.index), heading: heading ? short(heading, 120) : null, ...parsed, raw: short(m[1], 4000) });
    }
  }
  return out;
}

// ---------------------------------------------------------------- code graph (for an architecture diagram when there is no Mermaid)
const CODE_EXT = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.vue', '.svelte'];
const RESOLVE_EXT = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '/index.ts', '/index.tsx', '/index.js', '/index.jsx'];

/** The library a CDN address loads: cdnjs/jsdelivr/unpkg paths, a name-version folder, or else the file name. */
export function libFromUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url.slice(0, 60);
  }
  const parts = u.pathname.split('/').filter(Boolean);
  const after = (marker) => {
    const i = parts.indexOf(marker);
    return i >= 0 && parts[i + 1] ? parts[i + 1] : null;
  };
  const named = after('libs') ?? after('npm') ?? (u.hostname.includes('unpkg') ? parts[0] : null);
  if (named) {
    const scoped = named.startsWith('@') && parts[parts.indexOf(named) + 1] ? `${named}/${parts[parts.indexOf(named) + 1]}` : named;
    return scoped.replace(/@[^/]*$/, '');
  }
  const versioned = parts.find((p) => /^[a-z][\w.-]*?-\d+\.\d+/i.test(p));
  if (versioned) return versioned.replace(/-\d+\.\d+.*$/, '');
  const file = (parts.at(-1) ?? '').replace(/(\.min)?\.(js|css|mjs)$/i, '').replace(/[.-]\d+\.\d+.*$/, '').replace(/\.(full|umd|bundle|prod|production)$/i, '');
  if (file && !/^[\d.]+$/.test(file)) return file;
  // a bare version such as cdn.tailwindcss.com/3.4.1: name it after the host
  const host = u.hostname.split('.').filter((h) => !['www', 'cdn', 'code', 'static', 'js'].includes(h));
  return host.length > 1 ? host[host.length - 2] : u.hostname;
}

/** Groups files by folder (two levels, three under apps/ packages/ src/) so a large repo gives a readable diagram. */
function groupOf(id) {
  if (id.startsWith('lib:')) return id;
  const parts = id.split('/');
  if (parts.length === 1) return '(root)';
  const deep = ['apps', 'packages', 'services', 'src', 'libs'].includes(parts[0]) ? 3 : 2;
  return parts.slice(0, Math.min(deep, parts.length - 1)).join('/');
}

/** Nodes are files and outside libraries, edges are "loads" relations, each with the file and line that states it. */
function scanCodeGraph(files, texts) {
  const byPath = new Set(files.map((f) => f.path));
  const nodes = new Map();
  const edges = [];
  const edgeKeys = new Set();
  const kindOf = (p) => (/\.html?$/.test(p) ? 'page' : /\.(css|scss)$/.test(p) ? 'style' : 'module');
  const node = (id, kind) => {
    if (!nodes.has(id)) nodes.set(id, { id, kind });
    return id;
  };
  const edge = (from, to, kind, file, line) => {
    const key = `${from}>${to}>${kind}`;
    if (edges.length < 5000 && from !== to && !edgeKeys.has(key)) {
      edgeKeys.add(key);
      edges.push({ from, to, kind, file, line });
    }
  };
  const resolveLocal = (fromFile, spec) => {
    const clean = spec.split(/[?#]/)[0];
    if (!clean || /^(https?:|data:|mailto:|\/\/)/.test(clean)) return null;
    const base = clean.startsWith('/') ? clean.slice(1) : path.posix.join(path.posix.dirname(fromFile), clean);
    const norm = path.posix.normalize(base);
    for (const ext of RESOLVE_EXT) if (byPath.has(norm + ext)) return norm + ext;
    if (clean.startsWith('/')) {
      // root-relative paths in web apps usually point into public/
      const pub = files.find((f) => f.path.endsWith(`/public${clean}`) || f.path === `public${clean}`);
      if (pub) return pub.path;
    }
    return null;
  };
  // Workspace packages: a package.json below the root with a name. Imports of that name go to its entry file.
  const workspace = new Map();
  for (const f of files) {
    if (path.posix.basename(f.path) !== 'package.json' || !f.path.includes('/')) continue;
    try {
      const pkg = JSON.parse(texts.get(f.path) ?? '');
      if (typeof pkg.name !== 'string') continue;
      const dir = path.posix.dirname(f.path);
      const main = [pkg.main, pkg.module, pkg.types, 'src/index.ts', 'src/index.tsx', 'src/index.js', 'index.ts', 'index.js']
        .filter((m) => typeof m === 'string')
        .map((m) => path.posix.normalize(path.posix.join(dir, m)))
        .find((p) => byPath.has(p));
      workspace.set(pkg.name, main ?? f.path);
    } catch {
      // not JSON
    }
  }
  for (const f of files) {
    const text = texts.get(f.path);
    if (!text) continue;
    if (f.ext === '.html' || f.ext === '.htm') {
      node(f.path, 'page');
      const tags = /<(script)\b[^>]*\bsrc=["']([^"']+)["']|<(link)\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["']([^"']+)["']|<(a)\b[^>]*\bhref=["']([^"'#]+)["']/gi;
      for (let m; (m = tags.exec(text)); ) {
        const spec = m[2] ?? m[4] ?? m[6];
        const kind = m[1] ? 'script' : m[3] ? 'style' : 'link';
        const line = lineOf(text, m.index);
        if (/^https?:\/\//i.test(spec)) {
          if (kind !== 'link') edge(f.path, node(`lib:${libFromUrl(spec)}`, 'external'), kind, f.path, line);
          continue;
        }
        const target = resolveLocal(f.path, spec);
        // a link counts only between pages; links to documents or data files are not architecture
        if (target && (kind !== 'link' || /\.html?$/.test(target))) edge(f.path, node(target, kindOf(target)), kind, f.path, line);
      }
    } else if (CODE_EXT.includes(f.ext)) {
      const re = /(?:^|[^.\w])(?:import\s+(?:[^'"]*?\sfrom\s+)?|export\s+[^'"]*?\sfrom\s+|require\(\s*|import\(\s*)['"]([^'"]+)['"]/g;
      for (let m; (m = re.exec(text)); ) {
        const spec = m[1];
        const line = lineOf(text, m.index);
        if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('@/') || spec.startsWith('~/')) {
          const target = resolveLocal(f.path, spec.startsWith('@/') || spec.startsWith('~/') ? `/src/${spec.slice(2)}` : spec) ?? (spec.startsWith('@/') ? resolveLocal(f.path, `/${spec.slice(2)}`) : null);
          if (target) edge(node(f.path, 'module'), node(target, kindOf(target)), 'import', f.path, line);
        } else if (!spec.startsWith('node:')) {
          const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
          const own = workspace.get(pkg);
          // a monorepo's own package is part of the architecture, not an outside library
          if (own) edge(node(f.path, 'module'), node(own, kindOf(own)), 'import', f.path, line);
          else edge(node(f.path, 'module'), node(`lib:${pkg}`, 'external'), 'import', f.path, line);
        }
      }
      const glob = /\bwindow\.([A-Z][A-Za-z0-9_]{2,})\s*=/g;
      for (let m; (m = glob.exec(text)); ) {
        const n = nodes.get(node(f.path, 'module'));
        n.exportsGlobal = [...new Set([...(n.exportsGlobal ?? []), m[1]])].slice(0, 5);
      }
    }
  }
  // how often each outside library is used, so a diagram can keep the important ones
  const uses = {};
  for (const e of edges) if (e.to.startsWith('lib:')) uses[e.to] = (uses[e.to] ?? 0) + 1;
  const list = [...nodes.values()].map((n) => (n.kind === 'external' ? { ...n, uses: uses[n.id] ?? 0 } : n));

  // Folder-level graph: what a diagram of a large repo is drawn from. Each edge keeps a count and example sources.
  const groups = new Map();
  for (const n of list) {
    const g = groupOf(n.id);
    const e = groups.get(g) ?? { id: g, kind: n.kind === 'external' ? 'external' : 'folder', files: 0, pages: 0 };
    if (n.kind !== 'external') e.files++;
    if (n.kind === 'page') e.pages++;
    groups.set(g, e);
  }
  const gEdges = new Map();
  for (const e of edges) {
    const from = groupOf(e.from);
    const to = groupOf(e.to);
    if (from === to) continue;
    const key = `${from}>${to}`;
    const ge = gEdges.get(key) ?? { from, to, count: 0, examples: [] };
    ge.count++;
    if (ge.examples.length < 3) ge.examples.push({ file: e.file, line: e.line });
    gEdges.set(key, ge);
  }
  return {
    nodes: list.slice(0, 400),
    edges: edges.slice(0, 600),
    nodeCount: list.length,
    edgeCount: edges.length,
    groups: [...groups.values()].sort((a, b) => b.files - a.files).slice(0, 80),
    groupEdges: [...gEdges.values()].sort((a, b) => b.count - a.count).slice(0, 200),
    // A flat repo (few folders) is drawn file by file; a large one folder by folder.
    suggestedLevel: [...groups.values()].filter((g) => g.kind === 'folder').length >= 3 ? 'folder' : 'file',
  };
}

// ---------------------------------------------------------------- routes, architecture signals, facts
function scanRoutes(files, texts) {
  const pages = [];
  const api = [];
  const html = files.filter((f) => f.ext === '.html' || f.ext === '.htm').slice(0, 30).map((f) => f.path);
  const framework = files.some((f) => /(^|\/)app\/(?:.*\/)?page\.(tsx|jsx|ts|js)$/.test(f.path) || /(^|\/)pages\/[^/]+\.(tsx|jsx)$/.test(f.path));
  // A static site: every HTML file outside test and example folders is a page. Framework apps route through code instead.
  if (!framework) for (const p of html) if (!/(^|\/)(test|tests|__tests__|e2e|fixtures|examples?)\//.test(p)) pages.push({ route: ('/' + p.replace(/(^|\/)index\.html?$/, '$1').replace(/\.html?$/, '')).replace(/\/+$/, '') || '/', file: p, kind: 'static-html' });
  const routeOf = (p, marker) => {
    const after = p.slice(p.indexOf(marker) + marker.length).replace(/\/?(page|route)\.(tsx|jsx|ts|js)$/, '').replace(/\.(tsx|jsx|ts|js)$/, '');
    const cleaned = after.split('/').filter((s) => s && !/^\(.*\)$/.test(s)).join('/');
    return `/${cleaned}`.replace(/\/index$/, '') || '/';
  };
  for (const f of files) {
    if (/(^|\/)app\/(?:.*\/)?page\.(tsx|jsx|ts|js)$/.test(f.path)) pages.push({ route: routeOf(f.path, 'app/'), file: f.path });
    else if (/(^|\/)app\/(?:.*\/)?route\.(ts|js)$/.test(f.path)) api.push({ route: routeOf(f.path, 'app/'), file: f.path, kind: 'next-route' });
    else if (/(^|\/)pages\/api\/.+\.(tsx|jsx|ts|js)$/.test(f.path)) api.push({ route: routeOf(f.path, 'pages/'), file: f.path, kind: 'next-api' });
    else if (/(^|\/)pages\/(?!api\/|_)[^/].*\.(tsx|jsx)$/.test(f.path)) pages.push({ route: routeOf(f.path, 'pages/'), file: f.path });
  }
  const code = /\.(js|mjs|cjs|ts|py|go)$/;
  for (const f of files) {
    if (api.length >= 120) break;
    if (!code.test(f.path)) continue;
    const text = texts.get(f.path);
    if (!text) continue;
    const re = /(?:\b(?:app|router|server|api)\.(get|post|put|delete|patch)\(\s*|@(?:app|router|bp)\.(get|post|put|delete|patch|route)\(\s*)['"`](\/[^'"`]*)['"`]/g;
    for (let m; (m = re.exec(text)) && api.length < 120; ) api.push({ route: m[3], method: (m[1] ?? m[2]).toUpperCase(), file: f.path, line: lineOf(text, m.index), kind: 'handler' });
  }
  return { pages: pages.slice(0, 100), api: api.slice(0, 120), html };
}

function scanArchitecture(files, texts, root) {
  const signals = [];
  const add = (s) => signals.length < 400 && signals.push(s);
  const packageJsons = [];
  for (const f of files) {
    const text = texts.get(f.path);
    if (!text) continue;
    const base = path.posix.basename(f.path);
    if (base === 'package.json') {
      try {
        const pkg = JSON.parse(text);
        const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
        packageJsons.push({ file: f.path, name: pkg.name ?? null, dependencies: Object.keys(pkg.dependencies ?? {}).length, devDependencies: Object.keys(pkg.devDependencies ?? {}).length });
        for (const [name, version] of Object.entries(pkg.dependencies ?? {})) add({ type: 'dependency', name, version: String(version), file: f.path });
        for (const lib of LIBS) if (deps[lib]) add({ type: 'visual-library', name: lib, version: String(deps[lib]), file: f.path });
      } catch {
        // malformed package.json is skipped
      }
    } else if (base === 'requirements.txt') {
      text.split('\n').forEach((l, i) => {
        const name = /^\s*([A-Za-z0-9_.-]+)/.exec(l)?.[1];
        if (name && !l.trim().startsWith('#')) add({ type: 'dependency', name, file: f.path, line: i + 1 });
      });
    } else if (base === 'go.mod') {
      text.split('\n').forEach((l, i) => {
        const m = /^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]+\/[^\s]+)\s+v/.exec(l);
        if (m) add({ type: 'dependency', name: m[1], file: f.path, line: i + 1 });
      });
    } else if (/^docker-compose.*\.ya?ml$/.test(base) || base === 'compose.yaml') {
      let inServices = false;
      text.split('\n').forEach((l, i) => {
        if (/^services\s*:/.test(l)) inServices = true;
        else if (/^\S/.test(l)) inServices = false;
        const m = inServices ? /^ {2}([\w-]+)\s*:\s*$/.exec(l) : null;
        if (m) add({ type: 'compose-service', name: m[1], file: f.path, line: i + 1 });
      });
    } else if (/^\.env(\.example|\.sample|\.template)?$/.test(base) && base !== '.env') {
      text.split('\n').forEach((l, i) => {
        const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*=/.exec(l);
        if (m) add({ type: 'env-name', name: m[1], file: f.path, line: i + 1 });
      });
    }
    if (/^(Dockerfile|serverless\.ya?ml|cdk\.json|amplify\.jsonc|vercel\.json|netlify\.toml|fly\.toml|wrangler\.toml|render\.yaml|template\.ya?ml|main\.tf)$/.test(base)) add({ type: 'infra-file', name: base, file: f.path });
  }
  // folders: top level, plus one level under the usual monorepo parents
  const counts = new Map();
  for (const f of files) {
    const parts = f.path.split('/');
    if (parts.length < 2) continue;
    counts.set(parts[0], (counts.get(parts[0]) ?? 0) + 1);
    if (['apps', 'packages', 'services', 'libs', 'functions'].includes(parts[0]) && parts.length > 2) {
      const k = `${parts[0]}/${parts[1]}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  const folders = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([p, n]) => ({ path: p, files: n }));
  return { signals, folders, packageJsons, root: path.basename(root) };
}

const DOC_NOISE = /(^|\/)(CHANGELOG|CHANGES|HISTORY|LICENSE|CODE_OF_CONDUCT|CONTRIBUTING|SECURITY|tasks|TODO)[^/]*\.mdx?$/i;
/** Lower is read first. */
export function docRank(p) {
  if (/^readme\.mdx?$/i.test(p)) return 0;
  if (/^[^/]+\.mdx?$/.test(p)) return 1;
  if (/readme\.mdx?$/i.test(p) && p.split('/').length <= 2) return 2;
  if (/^(docs?|documents?|documentation)\//i.test(p)) return 3;
  if (/(^|\/)(steering|product|about|overview|vision|pitch|story|blog|posts?)\b/i.test(p)) return 4;
  if (/(^|\/)design\.mdx?$/i.test(p)) return 6;
  if (/requirements\.mdx?$/i.test(p)) return 8;
  return 5 + p.split('/').length / 10;
}

function scanFacts(files, texts) {
  // every Markdown file that tells the story, best first: the root README, other root docs, docs folders, steering and
  // product notes, blog posts, then design specs. Checklists and changelogs are left out.
  const docs = files.filter((f) => ['.md', '.mdx'].includes(f.ext) && !DOC_NOISE.test(f.path)).sort((a, b) => docRank(a.path) - docRank(b.path) || a.path.localeCompare(b.path)).slice(0, 60);
  const readme = docs.find((f) => /^readme\.md$/i.test(f.path)) ?? null;
  const facts = [];
  const headings = [];
  let title = null;
  let tagline = null;
  const numberRe = /(\d[\d,]*(?:\.\d+)?)\s*(%|x\b|ms\b|seconds?\b|minutes?\b|hours?\b|days?\b|MB\b|GB\b|KB\b|users?\b|files?\b|points?\b|languages?\b|tests?\b|endpoints?\b|routes?\b|pages?\b|stars?\b|downloads?\b|\+)/i;
  for (const f of docs) {
    const text = texts.get(f.path);
    if (!text) continue;
    let fence = false;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      if (/^\s*```/.test(raw)) fence = !fence;
      if (fence) continue;
      const line = raw.trim();
      if (!line) continue;
      const h = /^(#{1,2})\s+(.+)$/.exec(line);
      if (h) {
        if (headings.length < 60) headings.push({ level: h[1].length, text: h[2].trim().slice(0, 120), file: f.path, line: i + 1 });
        if (f === readme && h[1].length === 1 && !title) {
          title = h[2].trim().slice(0, 120);
          for (let j = i + 1; j < Math.min(lines.length, i + 12); j++) {
            const t = lines[j].trim();
            if (t && !t.startsWith('#') && !t.startsWith('![') && !t.startsWith('[![') && !t.startsWith('<')) {
              tagline = t.slice(0, 300);
              break;
            }
          }
        }
        continue;
      }
      if (facts.length >= 150 || line.length < 20 || line.startsWith('|') || line.startsWith('<') || /^[>`-]{3,}/.test(line)) continue;
      const m = numberRe.exec(line);
      if (m) facts.push({ text: short(line, 240), number: m[1], unit: m[2], file: f.path, line: i + 1 });
    }
  }
  if (readme && (!title || !tagline)) {
    const lines = (texts.get(readme.path) ?? '').split('\n');
    if (!title) {
      const alt = /<img\b[^>]*\balt=["']([^"']+)["']/i.exec(lines.slice(0, 40).join('\n'));
      if (alt) title = alt[1].trim().slice(0, 120);
    }
    if (!tagline) {
      for (const raw of lines.slice(0, 60)) {
        const t = raw.trim().replace(/\*\*|__/g, '').trim();
        if (t.length >= 20 && !/^[<!#\[|>`-]/.test(t)) {
          tagline = t.slice(0, 300);
          break;
        }
      }
    }
  }
  const strip = (s) => s.replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  // Feature points: bullets, numbered items and table rows under each heading of the README and top-level docs.
  const points = [];
  for (const f of docs.slice(0, 40)) {
    const quota = f === readme ? 80 : 18;
    const before = points.length;
    let paras = 0;
    const text = texts.get(f.path);
    if (!text) continue;
    let section = null;
    let inFence = false;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length && points.length < 320 && points.length - before < quota; i++) {
      const line = lines[i].trim();
      if (/^```/.test(line)) inFence = !inFence;
      if (inFence || !line) continue;
      const h = /^(#{1,4})\s+(.+)$/.exec(line);
      if (h) {
        section = strip(h[2]).slice(0, 100);
        continue;
      }
      // a prose paragraph (blog posts and notes are written in prose): the first few per file
      if (paras < 6 && /^[A-Z\p{Lu}]/u.test(line) && line.length >= 70 && !/^(?:[-*+|>]|\d+[.)])/.test(line)) {
        paras++;
        points.push({ section, kind: 'paragraph', text: strip(line).slice(0, 320), file: f.path, line: i + 1 });
        continue;
      }
      const bullet = /^(?:[-*+]|\d+[.)])\s+(.{12,})$/.exec(line);
      if (bullet && !/^\[[ xX]\]/.test(bullet[1])) {
        points.push({ section, kind: 'bullet', text: strip(bullet[1]).slice(0, 240), file: f.path, line: i + 1 });
        continue;
      }
      if (line.startsWith('|') && !/^\|[\s:|-]+\|?$/.test(line)) {
        // the header row of a table is followed by its |---| separator line
        if (/^\|[\s:|-]+\|?$/.test((lines[i + 1] ?? '').trim())) continue;
        const cells = line.split('|').map((c) => strip(c)).filter(Boolean);
        if (cells.length >= 2 && !/^-+$/.test(cells[0])) points.push({ section, kind: 'table-row', cells: cells.slice(0, 6), file: f.path, line: i + 1 });
      }
    }
  }
  if (tagline) tagline = strip(tagline);
  if (title) title = strip(title);
  return { readme: readme?.path ?? null, title, tagline, headings, facts, points };
}

// ---------------------------------------------------------------- images kept in the repository
export const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const IMAGE_FOLDER = /(^|\/)(gallery|screenshots?|screens|shots|promo|press|marketing|art|artwork|concept|media|images?|img|brand|branding|docs?|documents|assets|preview|showcase|cover)(\/|$)/i;
const IMAGE_NOISE = /(favicon|icon|sprite|tile|texture|normal|roughness|metal|emoji|badge|button|cursor|apple-touch|mask|placeholder|thumb)/i;

/** Width and height from the file header (PNG, JPEG, WebP), without decoding the image. */
export function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i++;
        continue;
      }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
  }
  if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buf.toString('ascii', 12, 16);
    if (kind === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  }
  return null;
}

/**
 * Pictures a film could show as they are: gallery art, screenshots, brand images, promo shots.
 * Large images in named folders rank first; icons, textures and small images are left out.
 */
export function scanImages(files) {
  const out = [];
  for (const f of files) {
    if (!IMAGE_EXT.has(f.ext) || f.bytes < 20_000) continue;
    let size = null;
    try {
      // only the start of the file: the size sits in the header
      const fd = openSync(f.full, 'r');
      const head = Buffer.alloc(Math.min(f.bytes, 256 * 1024));
      readSync(fd, head, 0, head.length, 0);
      closeSync(fd);
      size = imageSize(head);
    } catch {
      continue;
    }
    if (!size || size.width < 480 || size.height < 270) continue;
    const name = path.basename(f.path, f.ext);
    if (IMAGE_NOISE.test(name)) continue;
    const aspect = size.width / size.height;
    let score = 3;
    const reasons = [];
    if (IMAGE_FOLDER.test(path.dirname(f.path))) {
      score += 3;
      reasons.push('named folder');
    }
    if (/(gallery|screenshot|promo|hero|cover|key-?art|banner|logo)/i.test(f.path)) {
      score += 2;
      reasons.push('picture name');
    }
    if (size.width >= 1200) {
      score += 1;
      reasons.push('large');
    }
    if (aspect > 1.2 && aspect < 2.4) score += 1;
    out.push({ file: f.path, bytes: f.bytes, width: size.width, height: size.height, score, reasons, title: name.replace(/^\d+[-_ ]*/, '').replace(/[-_]+/g, ' ').trim() || name });
  }
  return out.sort((a, b) => b.score - a.score || b.bytes - a.bytes).slice(0, 40);
}

// ---------------------------------------------------------------- 3D models kept in the repository
/** Facts from a GLB's JSON chunk without loading it: meshes, animations, and whether it needs files outside it. */
export function glbInfo(buf) {
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') return null;
  const len = buf.readUInt32LE(12);
  if (buf.toString('ascii', 16, 20) !== 'JSON' || 20 + len > buf.length) return null;
  try {
    const j = JSON.parse(buf.toString('utf8', 20, 20 + len));
    const external = [...(j.images ?? []), ...(j.buffers ?? [])].filter((x) => x.uri && !x.uri.startsWith('data:')).length;
    return { meshes: (j.meshes ?? []).length, animations: (j.animations ?? []).map((a) => a.name ?? '').slice(0, 6), external, generator: j.asset?.generator ?? null };
  } catch {
    return null;
  }
}

/** GLB models a film could turn on screen: characters, vehicles, buildings. Self-contained files only. */
export function scanModels(files) {
  const out = [];
  for (const f of files) {
    if (f.ext !== '.glb' || f.bytes < 8_000 || f.bytes > 10 * 1024 * 1024) continue;
    let info = null;
    try {
      const fd = openSync(f.full, 'r');
      const head = Buffer.alloc(Math.min(f.bytes, 512 * 1024));
      readSync(fd, head, 0, head.length, 0);
      closeSync(fd);
      info = glbInfo(head);
    } catch {
      continue;
    }
    if (!info || !info.meshes || info.external) continue;
    const name = path.basename(f.path, f.ext);
    let score = 5;
    if (/(^|\/)(models?|3d|assets|characters?|ships?|units?|props?)(\/|$)/i.test(path.dirname(f.path))) score += 1;
    if (/(captain|hero|character|player|ship|boat|car|robot|mascot|logo|tower|castle|creature)/i.test(name)) score += 2;
    if (info.animations.length) score += 1;
    out.push({ file: f.path, bytes: f.bytes, ...info, score, title: name.replace(/[-_]+/g, ' ').trim() || name });
  }
  return out.sort((a, b) => b.score - a.score || b.bytes - a.bytes).slice(0, 12);
}

/** Scans an unpacked repository folder. `log` receives progress lines. */
export function scanRepo(root, log = () => {}) {
  const files = walk(root);
  const texts = new Map();
  let textBytes = 0;
  for (const f of files) {
    if (!TEXT_EXT.has(f.ext) && !/^(Dockerfile|\.env.*|LICENSE.*|OFL.*)$/.test(path.basename(f.path))) continue;
    if (f.bytes > MAX_TEXT_BYTES) continue;
    try {
      texts.set(f.path, readFileSync(f.full, 'utf8').replace(/^\uFEFF/, ''));
      textBytes += f.bytes;
    } catch {
      // unreadable file, skipped
    }
  }
  log(`scan: ${files.length} files, ${texts.size} read as text`);

  const declaredLibs = new Set();
  const candidates = [];
  for (const f of files) {
    if (!['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.html', '.htm', '.svg', '.css', '.scss', '.vue', '.svelte', '.glsl', '.frag', '.vert'].includes(f.ext)) continue;
    const text = texts.get(f.path);
    if (!text) continue;
    const c = scanCandidate(f, text, declaredLibs);
    if (c) candidates.push(c);
  }
  candidates.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));

  const byExt = {};
  for (const f of files) byExt[f.ext || '(none)'] = (byExt[f.ext || '(none)'] ?? 0) + 1;

  return {
    stats: { files: files.length, textFiles: texts.size, textBytes, topExtensions: Object.entries(byExt).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([ext, n]) => ({ ext, n })) },
    candidates: candidates.slice(0, 40),
    candidateCount: candidates.length,
    brand: scanBrand(files, texts),
    mermaid: scanMermaid(files, texts),
    routes: scanRoutes(files, texts),
    architecture: scanArchitecture(files, texts, root),
    codeGraph: scanCodeGraph(files, texts),
    docs: scanFacts(files, texts),
    images: scanImages(files),
    models: scanModels(files),
  };
}
