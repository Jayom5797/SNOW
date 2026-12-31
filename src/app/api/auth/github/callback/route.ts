import { NextRequest, NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_OPTIONS,
  signSessionToken,
  upsertGithubUser,
} from '@/lib/auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const origin = (process.env.APP_URL?.trim() || req.nextUrl.origin).replace(/\/+$/, '');
  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  const expectedState = req.cookies.get('snow_gh_state')?.value;

  const clientId = process.env.GITHUB_CLIENT_ID?.trim() || '';
  const clientSecret =
    process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim() ||
    process.env.GITHUB_CLIENT_SECRET?.trim() ||
    '';

  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL('/login?error=github_missing_secret', origin));
  }
  if (!code) {
    return NextResponse.redirect(new URL('/login?error=github_missing_code', origin));
  }
  if (!state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(new URL('/login?error=github_state_mismatch', origin));
  }

  try {
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: `${origin}/api/auth/github/callback`,
      }),
    });
    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      return NextResponse.redirect(new URL('/login?error=github_token_failed', origin));
    }

    const headers = {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'SnowStudio',
    };

    const userRes = await fetch('https://api.github.com/user', { headers });
    const ghUser = (await userRes.json()) as {
      id?: number;
      login?: string;
      name?: string;
      email?: string | null;
      avatar_url?: string;
    };

    let email = ghUser.email || '';
    if (!email) {
      const emailsRes = await fetch('https://api.github.com/user/emails', { headers });
      const emails = (await emailsRes.json()) as Array<{
        email: string;
        primary: boolean;
        verified: boolean;
      }>;
      const best = emails.find((e) => e.primary && e.verified) || emails.find((e) => e.verified) || emails[0];
      email = best?.email || `${ghUser.login || 'user'}@users.noreply.github.com`;
    }

    const user = await upsertGithubUser({
      githubId: String(ghUser.id || ghUser.login),
      email,
      name: ghUser.name || ghUser.login || 'GitHub Creator',
      avatarUrl: ghUser.avatar_url,
    });

    const sessionToken = signSessionToken(user);
    const res = NextResponse.redirect(new URL('/dashboard', origin));
    res.cookies.set('snow_gh_state', '', { path: '/', maxAge: 0 });
    res.cookies.set(SESSION_COOKIE_NAME, sessionToken, SESSION_COOKIE_OPTIONS);
    return res;
  } catch {
    return NextResponse.redirect(new URL('/login?error=github_oauth_failed', origin));
  }
}
