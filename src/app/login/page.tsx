'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AlertCircle, CheckCircle2, MailCheck, RefreshCw } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

const ERROR_MESSAGES: Record<string, string> = {
  github_not_configured:
    'GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Amplify env vars or .env.local.',
  github_oauth_failed: 'GitHub sign-in failed or was cancelled. Please try again.',
  github_token_failed: 'Could not exchange the GitHub authorization code. Check your Client Secret and callback URL.',
};

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlError = searchParams.get('error');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    urlError ? ERROR_MESSAGES[urlError] || 'Sign-in error.' : null
  );

  // Email verification OTP step
  const [verifyMode, setVerifyMode] = useState(false);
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
        setVerifyMode(true);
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
      if (!res.ok) throw new Error(data.error || 'Failed to resend code.');
      setMailNote(data.note || null);
      setDevCode(data.devCode || null);
      setResendMessage(
        data.deliveredViaSes
          ? 'A new 6-digit verification code was sent to your email.'
          : 'Generated a fresh 6-digit code (SES sandbox fallback shown below).'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex max-w-md flex-col justify-center px-4 py-16">
      {verifyMode ? (
        <form
          onSubmit={handleVerify}
          className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6"
        >
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-[var(--accent)]/15 p-2 text-[var(--accent)]">
              <MailCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold">Verify your email</h1>
              <p className="mt-1 text-xs text-[var(--fg-muted)]">
                Enter the 6-digit code sent to <span className="font-medium text-[var(--fg)]">{verifyEmail}</span>.
              </p>
            </div>
          </div>

          {mailNote && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--fg-muted)]">
              {mailNote}
            </div>
          )}

          {devCode && (
            <div className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-2 text-xs">
              <div className="font-medium text-[var(--accent)]">SES Sandbox / Dev Verification Code</div>
              <div className="mt-1 font-mono-code text-lg font-bold tracking-[0.25em] text-[var(--fg)]">
                {devCode}
              </div>
            </div>
          )}

          <label className="block space-y-1 text-sm">
            <span className="font-medium">6-digit code</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-center font-mono-code text-lg tracking-[0.3em]"
            />
          </label>

          {error && (
            <div className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}

          {resendMessage && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {resendMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || code.length !== 6}
            className="min-h-[44px] w-full rounded-lg bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-60"
          >
            {busy ? 'Verifying...' : 'Verify & sign in'}
          </button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={handleResend}
              disabled={busy}
              className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)] hover:underline disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Resend code
            </button>
            <button
              type="button"
              onClick={() => {
                setVerifyMode(false);
                setCode('');
                setError(null);
                setResendMessage(null);
              }}
              className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
            >
              Back to login
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6"
        >
          <div>
            <h1 className="font-display text-2xl font-bold">Log in to Snow Studio</h1>
            <p className="mt-1 text-sm text-[var(--fg-muted)]">
              Access your dashboard, private drafts, and published gallery videos.
            </p>
          </div>

          <a
            href="/api/auth/github"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] py-2.5 text-sm font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)]"
          >
            <GithubMark className="h-4 w-4" /> Continue with GitHub
          </a>

          <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-[var(--fg-muted)]">
            <div className="h-px flex-1 bg-[var(--border)]" />
            or email
            <div className="h-px flex-1 bg-[var(--border)]" />
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-medium">Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm"
            />
          </label>

          <label className="block space-y-1 text-sm">
            <span className="font-medium">Password</span>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm"
            />
          </label>

          {error && (
            <div className="flex items-center gap-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] w-full rounded-lg bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-60"
          >
            {busy ? 'Signing in...' : 'Log in'}
          </button>

          <p className="text-center text-xs text-[var(--fg-muted)]">
            New here?{' '}
            <Link href="/signup" className="font-medium text-[var(--accent)] hover:underline">
              Create an account
            </Link>
          </p>
        </form>
      )}

      {/* Demo Accounts quick-fill box */}
      <div className="mt-4 space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs">
        <div className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
          Demo Accounts (Pre-verified, Click to Fill)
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
                setVerifyMode(false);
                setError(null);
                setEmail(acc.email);
                setPassword(acc.pass);
              }}
              className="flex w-full items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left transition-colors hover:border-[var(--accent)]"
            >
              <span className="font-medium text-[var(--fg)]">{acc.name}</span>
              <span className="font-mono-code text-[11px] text-[var(--fg-muted)]">
                {acc.email} / {acc.pass}
              </span>
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
      <AppHeader />
      <Suspense fallback={<div className="p-12 text-center text-sm text-[var(--fg-muted)]">Loading...</div>}>
        <LoginContent />
      </Suspense>
    </div>
  );
}
