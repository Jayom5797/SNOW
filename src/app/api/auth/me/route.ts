import { NextResponse } from 'next/server';
import { getCurrentSessionUser, SESSION_COOKIE_NAME } from '@/lib/auth';

export const runtime = 'nodejs';

export async function GET() {
  const user = await getCurrentSessionUser();
  return NextResponse.json({ user });
}

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
  return res;
}
