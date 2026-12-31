import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { promptMotionEnabled } from '@/lib/features';
import { getObjectJson, isS3Enabled } from '@/lib/storage';

export const runtime = 'nodejs';

interface PromptMotionRef {
  slug: string;
  title: string;
  handle: string;
  model: string;
  contentTags: string[];
  tags: string[];
  promptShared: boolean;
  poster: string;
  preview: string;
  video: string;
  sourceUrl: string;
  date: string;
}

let cached: PromptMotionRef[] | null = null;
let loadedFromS3At = 0;
const S3_TTL_MS = 5 * 60 * 1000;

async function loadRefs(): Promise<PromptMotionRef[]> {
  if (isS3Enabled() && (!cached || Date.now() - loadedFromS3At >= S3_TTL_MS)) {
    try {
      const fromS3 = await getObjectJson<PromptMotionRef[]>('skills/prompt-motion-refs.json');
      if (Array.isArray(fromS3) && fromS3.length > 0) {
        cached = fromS3;
        loadedFromS3At = Date.now();
        return cached;
      }
    } catch {
      // Fall back to bundled JSON below
    }
  }
  if (cached) return cached;
  const p = path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'src', 'data', 'prompt-motion-refs.json');
  if (!fs.existsSync(p)) return [];
  cached = JSON.parse(fs.readFileSync(p, 'utf8')) as PromptMotionRef[];
  return cached;
}

interface ImportedEntry {
  prompts: string[];
  install: string | null;
  note: string | null;
  translation: string | null;
  originalPost: string | null;
  media: string[];
}

let imported: Record<string, ImportedEntry> | null = null;
let importedAt = 0;

/** Full prompts and the list of media copied into the bucket (see scripts/import-prompt-motion.mjs). */
async function loadImported(): Promise<Record<string, ImportedEntry>> {
  if (imported && Date.now() - importedAt < S3_TTL_MS) return imported;
  try {
    const manifest = await getObjectJson<{ entries: Record<string, ImportedEntry> }>('skills/prompt-motion-prompts.json');
    imported = manifest?.entries ?? {};
  } catch {
    imported = {};
  }
  importedAt = Date.now();
  return imported;
}

function withImported(item: PromptMotionRef, entry: ImportedEntry | undefined) {
  if (!entry) return item;
  const local = (field: string, file: string, fallback: string) =>
    isS3Enabled() && entry.media.includes(field) ? `/api/prompt-motion/media/${item.slug}/${file}` : fallback;
  return {
    ...item,
    poster: local('poster', 'poster.webp', item.poster),
    preview: local('preview', 'preview.mp4', item.preview),
    video: local('video', 'video.mp4', item.video),
    prompts: entry.prompts,
    install: entry.install,
    note: entry.note,
    translation: entry.translation,
    originalPost: entry.originalPost,
  };
}

export async function GET(req: NextRequest) {
  if (!promptMotionEnabled()) return NextResponse.json({ enabled: false, total: 0, tags: [], items: [] });
  const sp = req.nextUrl.searchParams;
  const q = (sp.get('q') || '').trim().toLowerCase();
  const tag = (sp.get('tag') || '').trim().toLowerCase();
  const limit = Math.min(120, Math.max(12, Number(sp.get('limit')) || 48));

  const [refs, extra] = await Promise.all([loadRefs(), loadImported()]);
  // Only entries with a prompt are listed. Without an imported manifest, show everything.
  const all = Object.keys(extra).length ? refs.filter((r) => extra[r.slug]?.prompts.length) : refs;
  const tagCounts = new Map<string, number>();
  for (const item of all) {
    for (const t of item.contentTags || []) {
      tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
    }
  }
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([name]) => name);

  const filtered = all
    .filter((item) => {
      if (tag && !(item.contentTags || []).some((t) => t.toLowerCase() === tag)) return false;
      if (!q) return true;
      const hay = `${item.title} ${item.handle} ${item.model} ${(item.contentTags || []).join(' ')} ${(extra[item.slug]?.prompts || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    })
    .slice(0, limit);

  return NextResponse.json({
    total: all.length,
    tags: topTags,
    items: filtered.map((item) => withImported(item, extra[item.slug])),
  });
}
