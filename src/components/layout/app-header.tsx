'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogOut, Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';

interface StatusInfo {
  hasApiKey: boolean;
  textModel: string;
}

interface SessionUser {
  id: string;
  name: string;
  email: string;
}

export function AppHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [dark, setDark] = useState(true);
  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem('snow-theme');
    const isDark = saved ? saved === 'dark' : true;
    setDark(isDark);
    document.documentElement.classList.toggle('dark', isDark);

    fetch('/api/status')
      .then((r) => r.json())
      .then((d: StatusInfo) => setStatus(d))
      .catch(() => undefined);

    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d: { user: SessionUser | null }) => setUser(d.user))
      .catch(() => undefined);
  }, [pathname]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('snow-theme', next ? 'dark' : 'light');
  };

  const handleSignOut = async () => {
    await fetch('/api/auth/me', { method: 'POST' });
    setUser(null);
    router.refresh();
  };

  const links = user
    ? [
        { href: '/studio', label: 'Create' },
        { href: '/snow-studio', label: 'Snow Studio' },
        { href: '/gallery', label: 'Gallery' },
        { href: '/dashboard', label: 'My Gallery' },
        { href: '/library', label: 'Skills' },
      ]
    : [
        { href: '/snow-studio', label: 'Sample Editor' },
        { href: '/gallery', label: 'Gallery' },
        { href: '/library', label: 'Skills' },
      ];

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2.5 text-[var(--fg)]">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)] font-mono-code text-xs font-semibold text-[var(--accent)]"
              aria-hidden="true"
            >
              S
            </span>
            <span className="font-wordmark text-lg font-bold tracking-tight">
              Snow Studio
            </span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            {links.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--fg)]'
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {status && (
            <span
              className={cn(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium lg:inline-flex',
                status.hasApiKey
                  ? 'border-[var(--ok)]/30 bg-[var(--ok-soft)] text-[var(--ok)]'
                  : 'border-[var(--warn)]/30 bg-[var(--warn-soft)] text-[var(--warn)]'
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  status.hasApiKey ? 'bg-[var(--ok)]' : 'bg-[var(--warn)]'
                )}
              />
              {status.hasApiKey ? `${status.textModel}` : 'Add API key'}
            </span>
          )}

          {user ? (
            <div className="flex items-center gap-2">
              <Link
                href="/dashboard"
                className="flex h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--fg)] hover:bg-[var(--surface-muted)]"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-[10px] font-bold text-[var(--accent-fg)]">
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span className="hidden sm:inline">{user.name}</span>
              </Link>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                aria-label="Sign out"
                title="Sign out"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--danger)]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="hidden items-center gap-1.5 sm:flex">
              <Link
                href="/login"
                className="rounded-lg px-3 py-2 text-xs font-medium text-[var(--fg-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--fg)]"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:opacity-90"
              >
                Sign up
              </Link>
            </div>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] transition-colors hover:bg-[var(--surface-muted)]"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile nav strip */}
      <nav
        aria-label="Mobile primary"
        className="flex items-center gap-1 overflow-x-auto border-t border-[var(--border)] px-3 py-2 md:hidden"
      >
        {links.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--fg-muted)]'
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
