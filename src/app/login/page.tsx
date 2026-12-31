'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AlertCircle, CheckCircle2, MailCheck, RefreshCw } from 'lucide-react';
import { AuthLayout } from '@/components/snow/auth-layout';

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

const ERROR_MESSAGES: Record<string, string> = {
  github_not_configured:
    'GitHub OAuth Client ID is missing. Add GITHUB_CLIENT_ID in Amplify env vars or .env.local.',
  github_missing_secret:
    'GitHub OAuth Client Secret is not readable at runtime (the existing GITHUB_CLIENT_SECRET is in BACKEND scope). Set GITHUB_OAUTH_CLIENT_SECRET in ALL scope and redeploy.',
  github_missing_code:
    'GitHub did not return an authorization code. Check that the OAuth App callback URL matches this domain.',
  github_state_mismatch:
    'GitHub sign-in session check failed (state cookie missing or expired). Please try again.',
  github_oauth_failed: 'GitHub sign-in failed or was cancelled. Please try again.',
  github_token_failed:
    'Could not exchange the GitHub authorization code. Check your Client Secret and callback URL.',
};

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlError = searchParams.get('error');
  const verifiedParam = searchParams.get('verified') === '1';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    urlError ? ERROR_MESSAGES[urlError] || 'Sign-in error.' : null
  );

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
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();

      if (res.status === 403 && data.needsVerification) {
        setVerifyMode(data.verificationMode === 'otp' ? 'otp' : 'link');
        setVerifyEmail(data.email || email);
        setMailNote(data.note || null);
        setDevCode(data.devCode || null);
        return;
      }

      if (!res.ok) throw new Error(data.error || 'Login failed.');
      router.push('/dashboard');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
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

  const demoAccountsBox = (
    <div className="w-[min(400px,100%)] space-y-2 rounded-2xl border border-[var(--color-line)] bg-[var(--color-panel)]/70 p-4 text-xs">
      <div className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[var(--color-flame)]">
        Demo Accounts (Pre-verified · Click to Fill)
      </div>
      <div className="space-y-1.5">
        {[
          { name: 'Maya Lin', email: 'maya@snowstudio.dev', pass: 'snow1234' },
          { name: 'Kai Drake', email: 'kai@snowstudio.dev', pass: 'pirate123' },
          { name: 'Alex Mercer', email: 'alex@snowstudio.dev', pass: 'demo1234' },
        ].map((acc) => (
          <button
            key={acc.email}
            type="button"
            onClick={() => {
              setVerifyMode('none');
              setError(null);
              setEmail(acc.email);
              setPassword(acc.pass);
            }}
            className="flex w-full items-center justify-between rounded-lg border border-[var(--color-line)] bg-[var(--color-ink)] px-3 py-2 text-left transition-colors hover:border-[#ece4d455]"
          >
            <span className="font-medium text-[var(--color-text)]">{acc.name}</span>
            <span className="font-mono-code text-[11px] text-[var(--color-muted)]">
              {acc.email} / {acc.pass}
            </span>
          </button>
        ))}
      </div>
    </div>
  );

  if (verifyMode === 'link') {
    return (
      <AuthLayout
        title="Check your email"
        intro={`We sent a confirmation link to ${verifyEmail}. Open it to finish verifying your account, then sign in.`}
        footer={
          <button
            type="button"
            onClick={() => {
              setVerifyMode('none');
              setError(null);
              setResendMessage(null);
            }}
            className="auth-link"
          >
            Back to sign in
          </button>
        }
      >
        <div className="auth-form">
          <div className="flex items-center gap-2 text-xs text-[var(--color-flame)]">
            <MailCheck className="h-4 w-4 shrink-0" />
            <span>Sent by AWS Amplify Gen 3 Managed Auth</span>
          </div>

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
        </div>
      </AuthLayout>
    );
  }

  if (verifyMode === 'otp') {
    return (
      <AuthLayout
        title="Verify your email"
        intro={`Enter the 6-digit code sent to ${verifyEmail}.`}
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
            Back to sign in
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
            <label htmlFor="verify-code">6-digit code</label>
            <input
              id="verify-code"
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
            {busy ? 'Verifying...' : 'Verify & sign in'}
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
      title="Welcome back"
      intro="Sign in to your SNOW account."
      extra={demoAccountsBox}
      footer={
        <>
          New to SNOW? <Link href="/signup">Create an account</Link>
        </>
      }
    >
      {verifiedParam && (
        <div className="mt-5 flex items-center gap-2 rounded-lg border border-[#86efac]/35 bg-[#86efac]/10 px-3 py-2.5 text-xs text-[#86efac]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          Email verified! You can sign in now.
        </div>
      )}

      <a href="/api/auth/github" className="auth-button auth-button--ghost mt-6 w-full">
        <GithubMark className="h-4 w-4" /> Continue with GitHub
      </a>

      <div className="auth-divider">or</div>

      <form onSubmit={handleSubmit} className="auth-form !mt-0">
        <div className="auth-field">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </div>

        <div className="auth-field">
          <label htmlFor="login-password">Password</label>
          <div className="auth-field__control">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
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
          {busy ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </AuthLayout>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[#10100f] text-sm text-[var(--color-muted)]">
          Loading...
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
