'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AlertCircle, CheckCircle2, MailCheck, RefreshCw } from 'lucide-react';
import { AuthLayout } from '@/components/snow/auth-layout';

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Verification step (Amplify confirmation link or local OTP fallback)
  const [verifyMode, setVerifyMode] = useState<'none' | 'link' | 'otp'>('none');
  const [verifyEmail, setVerifyEmail] = useState('');
  const [code, setCode] = useState('');
  const [mailNote, setMailNote] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResendMessage(null);
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Signup failed.');

      if (data.needsVerification) {
        setVerifyMode(data.verificationMode === 'otp' ? 'otp' : 'link');
        setVerifyEmail(data.email || email);
        setMailNote(data.note || null);
        setDevCode(data.devCode || null);
        return;
      }

      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Signup failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResendMessage(null);
    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: verifyEmail, code: code.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verification failed.');
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    setBusy(true);
    setError(null);
    setResendMessage(null);
    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: verifyEmail, action: 'resend' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to resend email.');
      setMailNote(data.note || null);
      setDevCode(data.devCode || null);
      setResendMessage(
        data.deliveredViaAmplify
          ? `We sent a new confirmation link to ${verifyEmail}.`
          : data.deliveredViaSes
            ? 'A new 6-digit verification code was sent to your email.'
            : 'Generated a fresh verification code.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend.');
    } finally {
      setBusy(false);
    }
  };

  if (verifyMode === 'link') {
    return (
      <AuthLayout
        title="Check your email"
        intro={`We sent a confirmation link to ${verifyEmail}. Open it to finish creating your account.`}
        footer={<Link href="/login">Back to sign in</Link>}
      >
        <div className="auth-form">
          <div className="flex items-center gap-2 text-xs text-[var(--color-flame)]">
            <MailCheck className="h-4 w-4 shrink-0" />
            <span>Sent by AWS Amplify Gen 3 Managed Auth</span>
          </div>

          <p className="text-xs leading-relaxed text-[var(--color-muted)]">
            Nothing after a few minutes? Check your spam folder. If you already have an account
            with this address, no email is sent —{' '}
            <Link href="/login" className="text-[var(--color-flame)] underline">
              sign in instead
            </Link>
            .
          </p>

          {mailNote && (
            <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-ink)] px-3 py-2 text-xs text-[var(--color-muted)]">
              {mailNote}
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-[#f87171]/35 bg-[#f87171]/10 px-3 py-2 text-xs text-[#fecaca]">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}

          {resendMessage && (
            <div className="flex items-center gap-2 rounded-lg border border-[#86efac]/35 bg-[#86efac]/10 px-3 py-2 text-xs text-[#86efac]">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {resendMessage}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleResend()}
            disabled={busy}
            className="auth-button auth-button--ghost w-full text-sm"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Resend confirmation link
          </button>

          <button
            type="button"
            onClick={() => {
              setVerifyMode('none');
              setError(null);
              setResendMessage(null);
            }}
            className="auth-link self-center text-xs"
          >
            Use a different email
          </button>
        </div>
      </AuthLayout>
    );
  }

  if (verifyMode === 'otp') {
    return (
      <AuthLayout
        title="Verify your email"
        intro={`We created your account. Enter the 6-digit code sent to ${verifyEmail}.`}
        footer={
          <button
            type="button"
            onClick={() => {
              setVerifyMode('none');
              setCode('');
              setError(null);
              setResendMessage(null);
            }}
            className="auth-link"
          >
            Use a different email
          </button>
        }
      >
        <form onSubmit={handleVerify} className="auth-form">
          {mailNote && (
            <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-ink)] px-3 py-2 text-xs text-[var(--color-muted)]">
              {mailNote}
            </div>
          )}

          {devCode && (
            <div className="rounded-lg border border-[var(--color-flame)]/40 bg-[var(--color-flame)]/10 px-3 py-2.5 text-xs">
              <div className="font-medium text-[var(--color-flame)]">Dev Verification Code</div>
              <div className="mt-1 font-mono-code text-lg font-bold tracking-[0.25em] text-[var(--color-core)]">
                {devCode}
              </div>
            </div>
          )}

          <div className="auth-field">
            <label htmlFor="signup-verify-code">6-digit code</label>
            <input
              id="signup-verify-code"
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="text-center font-mono-code text-lg tracking-[0.3em]"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-[#f87171]/35 bg-[#f87171]/10 px-3 py-2 text-xs text-[#fecaca]">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}

          {resendMessage && (
            <div className="flex items-center gap-2 rounded-lg border border-[#86efac]/35 bg-[#86efac]/10 px-3 py-2 text-xs text-[#86efac]">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {resendMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || code.length !== 6}
            className="auth-button auth-button--primary w-full"
          >
            {busy ? 'Verifying...' : 'Verify & continue'}
          </button>

          <button
            type="button"
            onClick={() => void handleResend()}
            disabled={busy}
            className="auth-button auth-button--ghost w-full text-sm"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Resend verification code
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account"
      intro="Start turning prompts and code into editable videos."
      footer={
        <>
          Already have an account? <Link href="/login">Sign in</Link>
        </>
      }
    >
      <a href="/api/auth/github" className="auth-button auth-button--ghost mt-6 w-full">
        <GithubMark className="h-4 w-4" /> Continue with GitHub
      </a>

      <div className="auth-divider">or</div>

      <form onSubmit={handleSubmit} className="auth-form !mt-0">
        <div className="auth-field">
          <label htmlFor="signup-name">Name</label>
          <input
            id="signup-name"
            type="text"
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex Mercer"
          />
        </div>

        <div className="auth-field">
          <label htmlFor="signup-email">Email</label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </div>

        <div className="auth-field">
          <label htmlFor="signup-password">Password</label>
          <div className="auth-field__control">
            <input
              id="signup-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 10 characters"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="auth-field__toggle"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-[#f87171]/35 bg-[#f87171]/10 px-3 py-2 text-xs text-[#fecaca]">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="auth-button auth-button--primary w-full"
        >
          {busy ? 'Creating account...' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  );
}
