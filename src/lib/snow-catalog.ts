import fs from 'node:fs';
import path from 'node:path';
import { getEnv } from './env';
import { getObjectBuffer, getObjectJson, isS3Enabled } from './storage';
import { extractHexColors } from './utils';
import type { StudioPalette } from './schemas';

export interface SnowStyleEntry {
  id: string;
  title: string;
  collection: string;
  family: string;
  look: 'calm' | 'lively' | 'punchy';
  layouts: string[];
  direction: string;
  technique: string;
  example: string;
  art: string;
  route: string;
  startingLayout: string;
  repair: string;
  reduce: string;
  calculation: string;
  frames: number;
  fps: number;
  cues: Array<{ start: number; endExclusive: number; action: string }>;
  colors: string;
  path: string;
}

export interface SnowProductionEntry {
  id: string;
  title: string;
  category: string;
  kind: 'Plan' | 'Control' | 'Review';
  brief: string;
  first: string;
  second: string;
  check: string;
  inputs: string;
  frames: number;
  path: string;
}

let cachedStyles: SnowStyleEntry[] | null = null;
let cachedProduction: SnowProductionEntry[] | null = null;
let s3CatalogLoadedAt = 0;
const S3_CATALOG_TTL_MS = 5 * 60 * 1000;

export async function warmSnowCatalogFromS3(): Promise<void> {
  if (!isS3Enabled()) return;
  if (cachedStyles && cachedProduction && Date.now() - s3CatalogLoadedAt < S3_CATALOG_TTL_MS) {
    return;
  }
  try {
    const [styles, prod] = await Promise.all([
      getObjectJson<SnowStyleEntry[]>('skills/snow-styles.json'),
      getObjectJson<SnowProductionEntry[]>('skills/snow-production.json'),
    ]);
    if (Array.isArray(styles) && styles.length > 0) cachedStyles = styles;
    if (Array.isArray(prod) && prod.length > 0) cachedProduction = prod;
    s3CatalogLoadedAt = Date.now();
  } catch {
    // Fall back to bundled JSON files cleanly
  }
}

function stylesRoot() {
  return path.join(getEnv().snowRootDir, 'Snow-Styles-Skilsl', 'Snow-Detailed');
}

function productionRoot() {
  return path.join(getEnv().snowRootDir, 'Snow-Production-Skills-295', 'Snow-Production');
}

export function loadSnowStyles(): SnowStyleEntry[] {
  if (cachedStyles) return cachedStyles;
  const bundledPath = path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'src', 'data', 'snow-styles.json');
  const localPath = path.join(stylesRoot(), 'catalog.json');
  const target = fs.existsSync(bundledPath) ? bundledPath : localPath;
  if (!fs.existsSync(target)) return [];
  const raw = fs.readFileSync(target, 'utf8');
  cachedStyles = JSON.parse(raw) as SnowStyleEntry[];
  return cachedStyles;
}

export function loadSnowProduction(): SnowProductionEntry[] {
  if (cachedProduction) return cachedProduction;
  const bundledPath = path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'src', 'data', 'snow-production.json');
  const localPath = path.join(productionRoot(), 'catalog.json');
  const target = fs.existsSync(bundledPath) ? bundledPath : localPath;
  if (!fs.existsSync(target)) return [];
  const raw = fs.readFileSync(target, 'utf8');
  cachedProduction = JSON.parse(raw) as SnowProductionEntry[];
  return cachedProduction;
}

export function getSnowStyleById(id: string): SnowStyleEntry | null {
  if (!/^snow-[a-z0-9-]+$/.test(id)) return null;
  return loadSnowStyles().find((s) => s.id === id) ?? null;
}

export function getSnowProductionById(id: string): SnowProductionEntry | null {
  if (!/^snow-[a-z0-9-]+$/.test(id)) return null;
  return loadSnowProduction().find((s) => s.id === id) ?? null;
}

export function readSnowGuideMarkdown(
  collection: 'style' | 'production',
  id: string
): string | null {
  if (!/^snow-[a-z0-9-]+$/.test(id)) return null;
  const entry =
    collection === 'style' ? getSnowStyleById(id) : getSnowProductionById(id);
  if (!entry) return null;
  const base = collection === 'style' ? stylesRoot() : productionRoot();
  const fullPath = path.resolve(base, entry.path);
  if (!fullPath.startsWith(path.resolve(base))) return null;
  if (!fs.existsSync(fullPath)) return null;
  return fs.readFileSync(fullPath, 'utf8');
}

/** Guide text from S3 (deployments), falling back to the sibling skill folders (local). */
export async function loadSnowGuide(
  collection: 'style' | 'production',
  id: string
): Promise<string | null> {
  if (!/^snow-[a-z0-9-]+$/.test(id)) return null;
  try {
    const stored = await getObjectBuffer(`skills/guides/${collection}/${id}.md`);
    if (stored) return stored.toString('utf8');
  } catch (err) {
    console.error('Guide read failed:', err instanceof Error ? err.message : err);
  }
  return readSnowGuideMarkdown(collection, id);
}

const STYLE_PALETTE_OVERRIDES: Record<string, StudioPalette> = {
  'snow-night-sea': {
    background: '#050C15',
    surface: '#0C1826',
    text: '#F2F5F9',
    muted: '#94ACC2',
    accent: '#E6A84C',
    accentAlt: '#4DC4D6',
  },
  'snow-aurora': {
    background: '#08111A',
    surface: '#111E2B',
    text: '#EEF4FA',
    muted: '#97B0C4',
    accent: '#39C2C9',
    accentAlt: '#77E2D0',
  },
};

export function paletteFromSnowStyle(style: SnowStyleEntry | null): StudioPalette {
  if (style?.id && STYLE_PALETTE_OVERRIDES[style.id]) {
    return STYLE_PALETTE_OVERRIDES[style.id];
  }
  const hexes = extractHexColors(style?.colors);
  if (hexes.length >= 3) {
    const bg = hexes[0];
    const isLight = isLightHex(bg);
    return {
      background: bg,
      surface: isLight ? '#FFFFFF' : adjustHex(bg, 16),
      text: hexes[1],
      muted: isLight ? '#4F5D6B' : '#9FB1C2',
      accent: hexes[2],
      accentAlt: isLight ? adjustHex(hexes[2], -25) : adjustHex(hexes[2], 24),
    };
  }
  return {
    background: '#0A121B',
    surface: '#13202E',
    text: '#EEF3F7',
    muted: '#9FB3C4',
    accent: '#39B5BE',
    accentAlt: '#87E3E7',
  };
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 140;
}

function adjustHex(hex: string, delta: number): string {
  const clean = hex.replace('#', '');
  const clampByte = (v: number) => Math.max(0, Math.min(255, v));
  const r = clampByte(parseInt(clean.slice(0, 2), 16) + delta);
  const g = clampByte(parseInt(clean.slice(2, 4), 16) + delta);
  const b = clampByte(parseInt(clean.slice(4, 6), 16) + delta);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function searchSnowStyles(params: {
  q?: string;
  collection?: string;
  look?: string;
  limit?: number;
}) {
  const q = params.q?.trim().toLowerCase() ?? '';
  const col = params.collection?.trim().toLowerCase() ?? '';
  const look = params.look?.trim().toLowerCase() ?? '';
  const limit = params.limit ?? 60;

  return loadSnowStyles()
    .filter((item) => {
      if (col && item.collection.toLowerCase() !== col) return false;
      if (look && item.look.toLowerCase() !== look) return false;
      if (!q) return true;
      const hay = `${item.id} ${item.title} ${item.collection} ${item.technique} ${item.family} ${item.direction} ${item.example}`.toLowerCase();
      return hay.includes(q);
    })
    .slice(0, limit);
}

export function searchSnowProduction(params: {
  q?: string;
  category?: string;
  kind?: string;
  limit?: number;
}) {
  const q = params.q?.trim().toLowerCase() ?? '';
  const cat = params.category?.trim().toLowerCase() ?? '';
  const kind = params.kind?.trim().toLowerCase() ?? '';
  const limit = params.limit ?? 60;

  return loadSnowProduction()
    .filter((item) => {
      if (cat && item.category.toLowerCase() !== cat) return false;
      if (kind && item.kind.toLowerCase() !== kind) return false;
      if (!q) return true;
      const hay = `${item.id} ${item.title} ${item.category} ${item.kind} ${item.brief} ${item.first} ${item.second}`.toLowerCase();
      return hay.includes(q);
    })
    .slice(0, limit);
}

export function getCatalogStats() {
  const styles = loadSnowStyles();
  const production = loadSnowProduction();
  const collections = Array.from(new Set(styles.map((s) => s.collection))).sort();
  const looks = Array.from(new Set(styles.map((s) => s.look))).sort();
  const categories = Array.from(new Set(production.map((p) => p.category))).sort();
  const kinds = Array.from(new Set(production.map((p) => p.kind))).sort();

  return {
    styleCount: styles.length,
    productionCount: production.length,
    collections,
    looks,
    categories,
    kinds,
  };
}

export function selectCandidateSkillsForPrompt(
  prompt: string,
  videoType: string,
  preferredThemeId?: string
): { styles: SnowStyleEntry[]; production: SnowProductionEntry[] } {
  const allStyles = loadSnowStyles();
  const allProd = loadSnowProduction();
  const words = `${prompt} ${videoType}`
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const scoreText = (text: string) => {
    const low = text.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (low.includes(w)) score += 2;
    }
    return score;
  };

  let styleCandidates = [...allStyles]
    .map((s) => {
      let score = scoreText(
        `${s.title} ${s.technique} ${s.family} ${s.direction} ${s.example} ${s.collection}`
      );
      if (videoType === 'architecture-walkthrough' && /system|blue|iso|data|map|code/.test(`${s.technique} ${s.title}`)) {
        score += 4;
      }
      if (videoType === 'data-story' && /data|map|chart|graph|news/.test(`${s.technique} ${s.title}`)) {
        score += 4;
      }
      if (videoType === 'product-launch' && /ui|glass|studio|edit|punchy/.test(`${s.technique} ${s.look} ${s.title}`)) {
        score += 4;
      }
      if (videoType === 'news-brief' && /news|archive|print|split/.test(`${s.technique} ${s.title}`)) {
        score += 4;
      }
      if (videoType === 'explainer' && s.collection === 'explainer') {
        score += 2;
      }
      return { item: s, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((x) => x.item);

  if (preferredThemeId && preferredThemeId !== 'auto') {
    const pinned = getSnowStyleById(preferredThemeId);
    if (pinned) {
      styleCandidates = [pinned, ...styleCandidates.filter((s) => s.id !== pinned.id)].slice(0, 10);
    }
  }

  const prodCandidates = [...allProd]
    .map((p) => {
      let score = scoreText(`${p.title} ${p.category} ${p.brief} ${p.kind}`);
      if (p.kind === 'Plan') score += 1;
      if (videoType === 'architecture-walkthrough' && p.category === 'Technical Visualisation') score += 4;
      if (videoType === 'product-launch' && p.category === 'Product Demonstration') score += 4;
      if (videoType === 'data-story' && /Visualisation|Storytelling/.test(p.category)) score += 3;
      return { item: p, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((x) => x.item);

  return { styles: styleCandidates, production: prodCandidates };
}

export const CURATED_THEME_PRESETS = [
  { id: 'auto', label: 'Auto (Gemini picks)', note: 'Analyzes your prompt & files' },
  { id: 'snow-aurora', label: 'Aurora Glass', note: 'Luminous soft depth' },
  { id: 'snow-explainer-cinema-code-diff', label: 'Code Diff Cinema', note: 'Technical walkthrough' },
  { id: 'snow-mg-03-isometric', label: 'Isometric 2.5D', note: 'Systems & architecture' },
  { id: 'snow-lemo-whiteboard', label: 'Whiteboard', note: 'Clear step-by-step explainer' },
  { id: 'snow-lemo-swiss-motion', label: 'Swiss Motion', note: 'Crisp editorial grid' },
  { id: 'snow-night-sea', label: 'Night Sea', note: 'Calm atmospheric story' },
  { id: 'snow-ui-motion-reel', label: 'UI Motion Reel', note: 'Product launch demo' },
  { id: 'snow-lemo-news-package', label: 'Broadcast Brief', note: 'Release & news update' },
  { id: 'snow-mg-09-bauhaus', label: 'Bauhaus Grid', note: 'Bold geometric rhythm' },
  { id: 'snow-lemo-watercolor', label: 'Watercolor Wash', note: 'Warm narrative visual' },
  { id: 'snow-plain', label: 'Plain Focus', note: 'Distraction-free code & facts' },
];
