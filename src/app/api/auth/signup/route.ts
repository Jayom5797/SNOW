import { NextRequest, NextResponse } from 'next/server';
import { createUserAccount } from '@/lib/auth';
import { sendVerificationEmail } from '@/lib/mailer';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');

    if (name.length < 2) {
      return NextResponse.json({ error: 'Enter your name (at least 2 characters).' }, { status: 400 });
    }
    if (!email.includes('@')) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters.' }, { status: 400 });
    }

    const { user, verificationCode } = await createUserAccount(name, email, password);
    const mail = await sendVerificationEmail({
      toEmail: user.email,
      name: user.name,
      code: verificationCode,
    });

    return NextResponse.json({
      needsVerification: true,
      email: user.email,
      deliveredViaSes: mail.deliveredViaSes,
      note: mail.note,
      devCode: mail.deliveredViaSes ? undefined : verificationCode,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Signup failed.' },
      { status: 400 }
    );
  }
}
