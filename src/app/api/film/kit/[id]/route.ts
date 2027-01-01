import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { isFilmAdmin } from '@/lib/film/guard';
import { getFilmJob } from '@/lib/film/jobs';
import { startFilmFor } from '@/lib/film/start';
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
  /** Save and start making the film. */
  make: z.boolean().optional(),
  durationSec: z.number().int().min(30).max(180).optional(),
});

/** Saves which components the user wants in the film. */
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const { job, denied } = await ownedKitJob(id);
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
  const { make, durationSec, ...choices } = parsed.data;
  const value = { ...choices, savedAt: new Date().toISOString() };
  let saved = false;
  for (let attempt = 0; attempt < 5 && !saved; attempt++) {
    const current = await getObjectJsonWithEtag(key);
    saved = await putObjectJsonIfMatch(key, value, current ? current.etag || null : null);
  }
  if (!saved) return NextResponse.json({ error: 'Could not save the choices.' }, { status: 503 });
  if (!make) return NextResponse.json({ choices: value });
  if (!choices.chosen.length) return NextResponse.json({ error: 'Choose at least one part for the film.' }, { status: 400 });
  const film = await startFilmFor(job, { durationSec });
  if (!film.ok) return NextResponse.json({ choices: value, filmId: film.id, error: film.error }, { status: 503 });
  return NextResponse.json({ choices: value, filmId: film.id });
}
