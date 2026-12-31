import { NextRequest, NextResponse } from 'next/server';
import {
  getAmplifyBackendClient,
  getPublicAppOrigin,
  isAmplifyAuthEnabled,
} from '@/lib/amplify-auth';
import {
  issueNewVerificationCode,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_OPTIONS,
  signSessionToken,
  verifyUserEmailCode,
} from '@/lib/auth';
import { sendVerificationEmail } from '@/lib/mailer';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    const action = String(body.action || 'verify');

    if (!email.includes('@')) {
      return NextResponse.json({ error: 'Valid email is required.' }, { status: 400 });
    }

    if (action === 'resend') {
      if (isAmplifyAuthEnabled()) {
        const origin = getPublicAppOrigin(req.nextUrl.origin);
        const backend = getAmplifyBackendClient();
        const { error } = await backend.auth.resendVerificationEmail({
          email,
          callbackURL: `${origin}/login?verified=1`,
        });
        if (error) {
          return NextResponse.json(
            { error: error.message || 'Could not resend confirmation email.' },
            { status: error.code === 'over_request_rate_limit' ? 429 : 400 }
          );
        }
        return NextResponse.json({
          ok: true,
          verificationMode: 'link',
          provider: 'amplify',
          deliveredViaAmplify: true,
          note: `Confirmation link resent to ${email}. (Note: Amplify sends at most 1 email per minute per address.)`,
        });
      }

      const issued = await issueNewVerificationCode(email);
      if (!issued) {
        return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
      }
      const mail = await sendVerificationEmail({
        toEmail: email,
        name: issued.user.name,
        code: issued.code,
      });
      return NextResponse.json({
        ok: true,
        verificationMode: 'otp',
        deliveredViaSes: mail.deliveredViaSes,
        note: mail.note,
        devCode:
          mail.deliveredViaSes || process.env.NODE_ENV === 'production' ? undefined : issued.code,
      });
    }

    // OTP verification (local fallback mode)
    if (isAmplifyAuthEnabled()) {
      return NextResponse.json(
        { error: 'Open the confirmation link we emailed you, then sign in.' },
        { status: 400 }
      );
    }
    const code = String(body.code || '').trim();
    if (code.length !== 6) {
      return NextResponse.json({ error: 'Enter the 6-digit verification code.' }, { status: 400 });
    }

    const user = await verifyUserEmailCode(email, code);
    if (!user) {
      return NextResponse.json({ error: 'Invalid verification code.' }, { status: 400 });
    }

    const token = signSessionToken(user);
    const res = NextResponse.json({ user });
    res.cookies.set(SESSION_COOKIE_NAME, token, SESSION_COOKIE_OPTIONS);
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Verification failed.' },
      { status: 400 }
    );
  }
}
