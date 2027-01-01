import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { loginRequired } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { getFilmConfig, getFilmUsage, setFilmConfig } from '@/lib/film/config';
import { isFilmAdmin } from '@/lib/film/guard';

export const runtime = 'nodejs';

const Patch = z.object({
  enabled: z.boolean().optional(),
  monthlyCreditCap: z.number().min(0).nullable().optional(),
  dailyCreditCap: z.number().min(0).nullable().optional(),
});

async function admin() {
  const user = await getCurrentSessionUser();
  if (!user) return { denied: loginRequired() };
  if (!isFilmAdmin(user)) return { denied: NextResponse.json({ error: 'Film admins only.' }, { status: 403 }) };
  return { user };
}

export async function GET() {
  const { denied } = await admin();
  if (denied) return denied;
  const [config, usage] = await Promise.all([getFilmConfig(), getFilmUsage()]);
  return NextResponse.json({ config, usage });
}

/** The kill switch and the global credit caps. Only film admins can change them. */
export async function POST(req: NextRequest) {
  const { denied } = await admin();
  if (denied) return denied;
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid config.' }, { status: 400 });
  return NextResponse.json({ config: await setFilmConfig(parsed.data) });
}
