import { NextRequest, NextResponse } from 'next/server';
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
        deliveredViaSes: mail.deliveredViaSes,
        note: mail.note,
        devCode: mail.deliveredViaSes ? undefined : issued.code,
      });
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
