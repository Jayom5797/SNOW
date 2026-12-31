import { NextRequest, NextResponse } from 'next/server';
import {
  getAmplifyBackendClient,
  getPublicAppOrigin,
  isAmplifyAuthEnabled,
} from '@/lib/amplify-auth';
import {
  authenticateUser,
  issueNewVerificationCode,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_OPTIONS,
  signSessionToken,
  type PublicUser,
} from '@/lib/auth';
import { sendVerificationEmail } from '@/lib/mailer';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    // 1. Try Amplify Gen 3 Managed Auth when configured on the deployment
    if (isAmplifyAuthEnabled()) {
      const backend = getAmplifyBackendClient();
      const { data, error } = await backend.auth.signIn.email({ email, password });

      if (!error && data?.user) {
        const user: PublicUser = {
          id: data.user.id,
          name: data.user.name || email.split('@')[0],
          email: data.user.email || email,
          emailVerified: Boolean(data.user.emailVerified ?? true),
          githubConnected: false,
          createdAt: String(data.user.created_at || new Date().toISOString()),
        };
        const token = signSessionToken(user);
        const res = NextResponse.json({ user, provider: 'amplify' });
        res.cookies.set(SESSION_COOKIE_NAME, token, SESSION_COOKIE_OPTIONS);
        return res;
      }

      if (error?.code === 'EMAIL_NOT_VERIFIED') {
        const origin = getPublicAppOrigin(req.nextUrl.origin);
        await backend.auth
          .resendVerificationEmail({ email, callbackURL: `${origin}/login?verified=1` })
          .catch(() => undefined);
        return NextResponse.json(
          {
            needsVerification: true,
            verificationMode: 'link',
            provider: 'amplify',
            email,
            note: 'Please open the confirmation link we emailed you before signing in.',
          },
          { status: 403 }
        );
      }

      // Check existing S3/demo accounts cleanly while transitioning off demo users
      const legacy = await authenticateUser(email, password).catch(() => null);
      if (legacy && !legacy.needsVerification) {
        const token = signSessionToken(legacy.user);
        const res = NextResponse.json({ user: legacy.user, provider: 'local' });
        res.cookies.set(SESSION_COOKIE_NAME, token, SESSION_COOKIE_OPTIONS);
        return res;
      }

      return NextResponse.json(
        { error: 'Invalid email or password.' },
        { status: 401 }
      );
    }

    // 2. Local offline fallback
    const result = await authenticateUser(email, password);
    if (!result) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    if (result.needsVerification) {
      const issued = await issueNewVerificationCode(email);
      let mailNote: string | undefined;
      let devCode: string | undefined;
      if (issued) {
        const mail = await sendVerificationEmail({
          toEmail: email,
          name: issued.user.name,
          code: issued.code,
        });
        mailNote = mail.note;
        if (!mail.deliveredViaSes) devCode = issued.code;
      }
      return NextResponse.json(
        {
          needsVerification: true,
          verificationMode: 'otp',
          email: result.user.email,
          note: mailNote,
          devCode,
        },
        { status: 403 }
      );
    }

    const token = signSessionToken(result.user);
    const res = NextResponse.json({ user: result.user });
    res.cookies.set(SESSION_COOKIE_NAME, token, SESSION_COOKIE_OPTIONS);
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Login failed.' },
      { status: 500 }
    );
  }
}
