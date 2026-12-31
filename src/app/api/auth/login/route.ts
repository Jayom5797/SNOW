import { NextRequest, NextResponse } from 'next/server';
import {
  authenticateUser,
  issueNewVerificationCode,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_OPTIONS,
  signSessionToken,
} from '@/lib/auth';
import { sendVerificationEmail } from '@/lib/mailer';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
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
