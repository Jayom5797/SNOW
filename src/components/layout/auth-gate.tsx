'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { AppHeader } from '@/components/layout/app-header';

export function AuthGate({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const [checking, setChecking] = useState(true);
  const [authed, setAuthed] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d) => setAuthed(Boolean(d.user)))
      .catch(() => setAuthed(false))
      .finally(() => setChecking(false));
  }, []);

  if (checking) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <AppHeader />
        <div className="py-24 text-center text-sm text-[var(--fg-muted)]">
          Checking session...
        </div>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
        <AppHeader />
        <main className="mx-auto max-w-md px-4 py-20">
          <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-7 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
              <Lock className="h-5 w-5" />
            </div>
            <h1 className="font-display text-xl font-bold">{title}</h1>
            <p className="text-sm text-[var(--fg-muted)]">{description}</p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              <Link
                href="/login"
                className="rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-fg)]"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg border border-[var(--border)] px-5 py-2.5 text-sm font-medium hover:bg-[var(--surface-muted)]"
              >
                Sign up
              </Link>
            </div>
            <div className="pt-2 text-xs text-[var(--fg-muted)]">
              Want to explore first?{' '}
              <Link href="/snow-studio" className="text-[var(--accent)] underline">
                Open the public Sample Editor
              </Link>{' '}
              or{' '}
              <Link href="/gallery" className="text-[var(--accent)] underline">
                browse Public Gallery
              </Link>
              .
            </div>
          </div>
        </main>
      </div>
    );
  }

  return <>{children}</>;
}
