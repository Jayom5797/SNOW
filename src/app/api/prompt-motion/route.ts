import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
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

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get('q') || '').trim().toLowerCase();
  const tag = (sp.get('tag') || '').trim().toLowerCase();
  const limit = Math.min(120, Math.max(12, Number(sp.get('limit')) || 48));

  const all = await loadRefs();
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
      const hay = `${item.title} ${item.handle} ${item.model} ${(item.contentTags || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    })
    .slice(0, limit);

  return NextResponse.json({
    total: all.length,
    tags: topTags,
    items: filtered,
  });
}
