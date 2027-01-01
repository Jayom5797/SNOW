import { NextRequest, NextResponse } from 'next/server';
import { masterAuthOk } from '@/lib/film/guard';
import { drainFilmQueue } from '@/lib/film/queue';
import { onJobStartFailed } from '@/lib/film/render';

export const runtime = 'nodejs';

/** Called every minute by the watchdog Lambda with the master worker token: starts jobs waiting for a free worker. */
export async function POST(req: NextRequest) {
  if (!masterAuthOk(req)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const result = await drainFilmQueue(undefined, onJobStartFailed);
  return NextResponse.json(result);
}
