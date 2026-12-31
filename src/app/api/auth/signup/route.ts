import { NextRequest, NextResponse } from 'next/server';
import {
  getAmplifyBackendClient,
  getPublicAppOrigin,
  isAmplifyAuthEnabled,
} from '@/lib/amplify-auth';
import { createUserAccount } from '@/lib/auth';
import { sendVerificationEmail } from '@/lib/mailer';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (name.length < 2) {
      return NextResponse.json(
        { error: 'Enter your name (at least 2 characters).' },
        { status: 400 }
      );
    }
    if (!email.includes('@')) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }

    // Primary path: AWS Amplify Gen 3 Managed Auth (delivers real verification emails to ANY inbox, zero SES Sandbox!)
    if (isAmplifyAuthEnabled()) {
      if (password.length < 10) {
        return NextResponse.json(
          { error: 'Password must be at least 10 characters.' },
          { status: 400 }
        );
      }

      const origin = getPublicAppOrigin(req.nextUrl.origin);
      const callbackURL = `${origin}/login?verified=1`;
      const backend = getAmplifyBackendClient();
      const { error } = await backend.auth.signUp.email({
        name,
        email,
        password,
        callbackURL,
      });

      if (error) {
        const msg =
          error.code === 'PASSWORD_TOO_SHORT'
            ? 'Password must be at least 10 characters.'
            : error.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL'
              ? 'An account with this email already exists. Try signing in.'
              : error.message || 'Could not create account.';
        return NextResponse.json({ error: msg, code: error.code }, { status: 400 });
      }

      return NextResponse.json({
        needsVerification: true,
        verificationMode: 'link',
        provider: 'amplify',
        email,
        note: 'We sent a real confirmation link from Amplify Auth to your inbox. Click it, then sign in.',
      });
    }

    // Offline local development fallback (when AMPLIFY_BACKEND_URL is not set)
    if (password.length < 6) {
      return NextResponse.json(
        { error: 'Password must be at least 6 characters.' },
        { status: 400 }
      );
    }

    const { user, verificationCode } = await createUserAccount(name, email, password);
    const mail = await sendVerificationEmail({
      toEmail: user.email,
      name: user.name,
      code: verificationCode,
    });

    return NextResponse.json({
      needsVerification: true,
      verificationMode: 'otp',
      provider: 'local',
      email: user.email,
      deliveredViaSes: mail.deliveredViaSes,
      note: mail.note,
      devCode:
        mail.deliveredViaSes || process.env.NODE_ENV === 'production'
          ? undefined
          : verificationCode,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Signup failed.' },
      { status: 400 }
    );
  }
}
