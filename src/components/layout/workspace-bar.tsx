'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, Moon, Sun } from 'lucide-react';

/** Slim replacement for the site navbar inside full-screen workspaces. */
export function WorkspaceBar({ title }: { title: string }) {
  const [name, setName] = useState<string | null>(null);
  const [dark, setDark] = useState(true);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d: { user: { name: string } | null }) => {
        setDark(localStorage.getItem('snow-theme') !== 'light');
        document.documentElement.classList.toggle('dark', localStorage.getItem('snow-theme') !== 'light');
        setName(d.user?.name ?? null);
      })
      .catch(() => undefined);
  }, []);

  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('snow-theme', next ? 'dark' : 'light');
  };

  return (
    <div className="flex h-11 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-3 text-[var(--fg)]">
      <div className="flex items-center gap-3">
        <Link
          href={name ? '/dashboard' : '/'}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium hover:bg-[var(--surface-muted)]"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </Link>
        <span className="text-xs text-[var(--fg-muted)]">{title}</span>
      </div>
      <div className="flex items-center gap-3 text-xs text-[var(--fg-muted)]">
        <span>{name ?? 'Sample mode'}</span>
        <button type="button" onClick={toggle} aria-label="Toggle theme" className="rounded-md p-1.5 hover:bg-[var(--surface-muted)]">
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
