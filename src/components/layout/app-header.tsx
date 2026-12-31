'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogOut, Moon, Sun } from 'lucide-react';
import { BrandMark } from '@/components/snow/brand-mark';
import { cn } from '@/lib/utils';

interface SessionUser {
  id: string;
  name: string;
  email: string;
}

export function AppHeader({ variant = 'site' }: { variant?: 'site' | 'hero' }) {
  const pathname = usePathname();
  const router = useRouter();
  const [dark, setDark] = useState(true);
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem('snow-theme');
    const isDark = saved ? saved === 'dark' : true;
    setDark(isDark);
    document.documentElement.classList.toggle('dark', isDark);

    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d: { user: SessionUser | null }) => setUser(d.user))
      .catch(() => undefined);
  }, [pathname]);

  useEffect(() => {
    const root = document.documentElement;
    const update = () => root.toggleAttribute('data-scrolled', window.scrollY > 8);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
      root.removeAttribute('data-scrolled');
    };
  }, []);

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
        { href: '/#docs', label: 'Docs' },
        { href: '/studio', label: 'Create' },
        { href: '/snow-studio', label: 'Snow Studio' },
        { href: '/gallery', label: 'Gallery' },
        { href: '/dashboard', label: 'My Gallery' },
        { href: '/library', label: 'Skills' },
      ]
    : [
        { href: '/#docs', label: 'Docs' },
        { href: '/snow-studio', label: 'Sample Editor' },
        { href: '/gallery', label: 'Gallery' },
        { href: '/library', label: 'Skills' },
      ];

  const isHero = variant === 'hero';

  return (
    <header
      className={cn(
        'sticky top-0 z-50 isolate overflow-x-clip',
        isHero
          ? 'bg-transparent'
          : 'border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur-md'
      )}
    >
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 md:px-8">
        <Link
          href="/"
          className={cn(
            'relative flex items-center gap-2.5 whitespace-nowrap text-[15px] font-semibold',
            isHero ? 'text-white' : 'text-[var(--fg)]'
          )}
        >
          {isHero && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-14 -inset-y-7 -z-10 bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--color-ink)_78%,transparent),color-mix(in_srgb,var(--color-ink)_40%,transparent)_60%,transparent)] opacity-0 backdrop-blur-md transition-opacity duration-500 ease-out [mask-image:radial-gradient(closest-side,black_40%,transparent)] in-data-scrolled:opacity-100"
            />
          )}
          <BrandMark />
          <span>SNOW</span>
        </Link>

        <nav
          className="header-nav relative hidden items-center gap-1 text-sm md:flex"
          aria-label="Primary"
        >
          {links.map((item) => {
            const active =
              item.href !== '/#docs' &&
              (pathname === item.href || pathname.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                data-active={active ? 'true' : undefined}
                className="nav-link"
              >
                {item.label}
              </Link>
            );
          })}

          {user ? (
            <div className="ml-2 flex items-center gap-2">
              <Link
                href="/dashboard"
                className="flex h-10 items-center gap-2 rounded-lg border border-[var(--color-line)] bg-[var(--color-panel)]/85 px-2.5 text-xs font-medium text-[var(--color-text)] hover:border-[#ece4d433]"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--color-flame)] text-[11px] font-bold text-[var(--color-ink)]">
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span className="max-w-[120px] truncate">{user.name}</span>
              </Link>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                aria-label="Sign out"
                title="Sign out"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--color-line)] bg-[var(--color-panel)]/85 text-[var(--color-muted)] hover:text-[#ffb4a0]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="ml-2 flex items-center gap-2">
              <Link href="/login" className="nav-link">
                Sign in
              </Link>
              <Link href="/signup" className="btn-sm button-cream whitespace-nowrap !min-h-[38px]">
                <span className="relative">Sign up</span>
              </Link>
            </div>
          )}

          {!isHero && (
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="ml-1 flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--fg)] transition-colors hover:bg-[var(--surface-muted)]"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          )}
        </nav>

        {/* Mobile auth/menu button */}
        <div className="flex items-center gap-2 md:hidden">
          {user ? (
            <Link
              href="/dashboard"
              className="flex h-9 items-center gap-1.5 rounded-lg border border-[var(--color-line)] bg-[var(--color-panel)]/85 px-2.5 text-xs font-medium text-[var(--color-text)]"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--color-flame)] text-[10px] font-bold text-[var(--color-ink)]">
                {user.name.charAt(0).toUpperCase()}
              </span>
              {user.name.split(' ')[0]}
            </Link>
          ) : (
            <Link href="/login" className="btn-sm button-cream !min-h-[36px] !px-3.5 text-xs">
              <span className="relative">Sign in</span>
            </Link>
          )}
        </div>
      </div>

      {/* Mobile nav strip */}
      <nav
        aria-label="Mobile primary"
        className={cn(
          'flex items-center gap-1 overflow-x-auto px-3 py-1.5 md:hidden',
          isHero ? 'bg-[#10100f]/45 backdrop-blur-sm' : 'border-t border-[var(--border)]'
        )}
      >
        {links.map((item) => {
          const active =
            item.href !== '/#docs' &&
            (pathname === item.href || pathname.startsWith(`${item.href}/`));
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                active ? 'text-[var(--color-flame)]' : 'text-[var(--color-muted)]'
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
