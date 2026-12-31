import Link from 'next/link';
import { Clouds } from '@/components/snow/clouds';
import { BrandMark } from '@/components/snow/brand-mark';

export default function NotFound() {
  return (
    <main
      id="main"
      data-sky="true"
      className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[#10100f] px-6 text-center text-[var(--color-text)]"
    >
      <Link href="/" className="auth-page__brand">
        <BrandMark />
        SNOW
      </Link>
      <Clouds />
      <div className="relative z-10 max-w-xl">
        <div className="font-mono-code text-xs uppercase tracking-[0.22em] text-[var(--color-flame)]">
          404 · Lost in the clouds
        </div>
        <h1 className="mt-4 text-[min(64px,16vw)] font-medium leading-none tracking-[-0.04em]">
          <span className="glow-text" data-glow="404">
            404
          </span>
        </h1>
        <p className="hero-lead mt-4 text-base leading-7">
          This page drifted out of the sky. Head back home or open the Snow Studio sample editor.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link href="/" className="btn-sm button-cream">
            <span className="relative">Back to home</span>
          </Link>
          <Link href="/snow-studio" className="btn-sm button-quiet">
            <span className="relative">Try Snow Studio</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
