import Link from 'next/link';
import type { ReactNode } from 'react';
import { AuthShowcase } from './auth-showcase';
import { BrandMark } from './brand-mark';

export function AuthLayout({
  title,
  intro,
  children,
  footer,
  extra,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
  footer?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <main id="main" tabIndex={-1} className="auth-page">
      <div className="auth-page__glow" aria-hidden="true" />
      <Link href="/" className="auth-page__brand">
        <BrandMark />
        SNOW
      </Link>
      <div className="auth-page__side">
        <section className="auth-card" aria-labelledby="auth-title">
          <h1 id="auth-title">{title}</h1>
          {intro ? <p className="auth-card__intro">{intro}</p> : null}
          {children}
        </section>
        {extra}
        {footer ? <p className="auth-page__footer">{footer}</p> : null}
      </div>
      <AuthShowcase />
    </main>
  );
}
