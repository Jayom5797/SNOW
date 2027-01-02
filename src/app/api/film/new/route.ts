import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { checkFilmCapacity, getFilmConfig } from '@/lib/film/config';
import { isFilmAdmin } from '@/lib/film/guard';
import type { FilmJob } from '@/lib/film/jobs';
import { createAndDispatch } from '@/lib/film/start';
import { safeId } from '@/lib/utils';

export const runtime = 'nodejs';

const text = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : undefined));
const Body = z.object({
  repoUrl: z.string().trim().regex(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?(?:\.git)?\/?$/, 'Use a public https://github.com/<owner>/<repo> address.'),
  ref: z.string().trim().regex(/^[A-Za-z0-9._/-]{0,120}$/, 'The branch name is not valid.').optional(),
  liveUrl: z.string().trim().max(300).optional(),
  durationSec: z.number().int().min(30).max(180).default(60),
  // notes: the one field on /film/new. The older separate fields are still accepted.
  story: z.object({ notes: text(6000), origin: text(4000), aha: text(3000), mustSay: text(600), oneImage: text(600), missed: text(1500) }).optional(),
  /** Auto: make the film from the default choice as soon as the kit is ready, with no choice screen. */
  auto: z.boolean().optional(),
});

/**
 * Starts a film: read the repository, capture the live site, then build the component kit.
 * Until the owner sets a global monthly credit cap, only film admins can start one, because sign-up is open.
 */
export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentSessionUser();
    if (!user) return loginRequired();
    const config = await getFilmConfig();
    if (!isFilmAdmin(user) && config.monthlyCreditCap === null) {
      return NextResponse.json({ error: 'Film generation is not open yet.' }, { status: 403 });
    }
    if (!isFilmAdmin(user) && !user.emailVerified) {
      return NextResponse.json({ error: 'Verify your email address first.' }, { status: 403 });
    }
    const capacity = await checkFilmCapacity();
    if (!capacity.ok) return NextResponse.json({ error: capacity.reason }, { status: 409 });

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' }, { status: 400 });
    const { repoUrl, ref, liveUrl, durationSec, story, auto } = parsed.data;
    if (liveUrl && !/^https?:\/\/[^\s/]+/i.test(liveUrl)) {
      return NextResponse.json({ error: 'The live address must start with http:// or https://.' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const job: FilmJob = {
      id: safeId('collect'),
      kind: 'collect',
      status: 'queued',
      createdAt: now,
      updatedAt: now,
      ownerId: user.id,
      ownerEmail: user.email,
      input: { repoUrl, ...(ref ? { ref } : {}), ...(liveUrl ? { liveUrl } : {}), autoKit: true, ...(auto ? { autoFilm: true } : {}), durationSec, story: story ?? {} },
      events: [{ at: now, message: 'Film started.' }],
      usage: [],
    };
    const started = await createAndDispatch(job);
    if (!started.ok) return NextResponse.json({ error: started.error, id: started.id }, { status: 502 });
    return NextResponse.json({ id: started.id });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not start the film.' }, { status: 500 });
  }
}
