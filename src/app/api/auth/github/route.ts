import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim() || '';
  if (!clientId) {
    return NextResponse.redirect(
      new URL('/login?error=github_not_configured', req.url)
    );
  }

  const origin = process.env.APP_URL?.trim() || req.nextUrl.origin;
  const redirectUri = `${origin.replace(/\/+$/, '')}/api/auth/github/callback`;
  const state = crypto.randomBytes(16).toString('hex');

  const githubUrl = new URL('https://github.com/login/oauth/authorize');
  githubUrl.searchParams.set('client_id', clientId);
  githubUrl.searchParams.set('redirect_uri', redirectUri);
  githubUrl.searchParams.set('scope', 'read:user user:email');
  githubUrl.searchParams.set('state', state);

  const res = NextResponse.redirect(githubUrl);
  res.cookies.set('snow_gh_state', state, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
    secure: process.env.NODE_ENV === 'production',
  });
  return res;
}
