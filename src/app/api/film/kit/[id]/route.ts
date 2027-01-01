import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { isFilmAdmin } from '@/lib/film/guard';
import { getFilmJob } from '@/lib/film/jobs';
import { getObjectJson, getObjectJsonWithEtag, presignGetUrl, putObjectJsonIfMatch } from '@/lib/storage';

export const runtime = 'nodejs';

interface KitComponent {
  id: string;
  preview?: string;
  [key: string]: unknown;
}
interface Kit {
  components: KitComponent[];
  [key: string]: unknown;
}

async function ownedKitJob(id: string) {
  const user = await getCurrentSessionUser();
  if (!user) return { denied: loginRequired() };
  const job = await getFilmJob(id);
  if (!job || job.kind !== 'kit' || !(isFilmAdmin(user) || job.ownerId === user.id)) {
    return { denied: NextResponse.json({ error: 'Kit not found' }, { status: 404 }) };
  }
  return { job };
}

/** The kit with short-lived links to its preview images, plus the choices saved so far. */
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const { job, denied } = await ownedKitJob(id);
  if (denied) return denied;
  const kit = await getObjectJson<Kit>(`films/${id}/kit.json`);
  if (!kit) return NextResponse.json({ job: { id: job.id, status: job.status, error: job.error ?? null }, kit: null });
  const components = await Promise.all(
    kit.components.map(async (c) => ({
      ...c,
      previewUrl: typeof c.preview === 'string' ? await presignGetUrl(`films/${id}/${c.preview}`, 900) : null,
    }))
  );
  const choices = await getObjectJson(`films/${id}/choices.json`);
  return NextResponse.json({ job: { id: job.id, status: job.status }, kit: { ...kit, components }, choices }, { headers: { 'Cache-Control': 'no-store' } });
}

const Choices = z.object({
  chosen: z.array(z.string().max(40)).max(60),
  hidden: z.array(z.string().max(40)).max(60).default([]),
  missed: z.string().max(1500).optional(),
});

/** Saves which components the user wants in the film. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const { denied } = await ownedKitJob(id);
  if (denied) return denied;
  const parsed = Choices.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid choices.' }, { status: 400 });
  const kit = await getObjectJson<Kit>(`films/${id}/kit.json`);
  if (!kit) return NextResponse.json({ error: 'The kit is not ready yet.' }, { status: 409 });
  const known = new Set(kit.components.map((c) => c.id));
  if ([...parsed.data.chosen, ...parsed.data.hidden].some((c) => !known.has(c))) {
    return NextResponse.json({ error: 'Unknown component.' }, { status: 400 });
  }
  const key = `films/${id}/choices.json`;
  const value = { ...parsed.data, savedAt: new Date().toISOString() };
  for (let attempt = 0; attempt < 5; attempt++) {
    const current = await getObjectJsonWithEtag(key);
    if (await putObjectJsonIfMatch(key, value, current ? current.etag || null : null)) return NextResponse.json({ choices: value });
  }
  return NextResponse.json({ error: 'Could not save the choices.' }, { status: 503 });
}
