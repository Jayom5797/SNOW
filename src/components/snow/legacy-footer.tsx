import Link from 'next/link';
import { BrandMark } from './brand-mark';

export function LegacyFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <Link href="/" className="site-footer__logo">
            <BrandMark />
            <span>SNOW</span>
          </Link>
          <p>
            Editable code-rendered videos, component timelines, and spoken walkthroughs —
            deployed on AWS Amplify Gen 3 &amp; Amazon S3.
          </p>
        </div>

        <div className="site-footer__column">
          <h2>Explore</h2>
          <Link href="/">Home</Link>
          <Link href="/#docs">Docs</Link>
          <Link href="/snow-studio">Snow Studio (Sample)</Link>
          <Link href="/gallery">Public Gallery</Link>
          <Link href="/library">Skills Library</Link>
        </div>

        <div className="site-footer__column">
          <h2>Stack</h2>
          <span>Next.js 16 &amp; React</span>
          <span>Google AI Studio</span>
          <span>AWS Amplify Gen 3</span>
          <span>Amazon S3</span>
        </div>
      </div>

      <div className="site-footer__bottom">
        <span>© {year} SNOW</span>
        <span>Built by Utsav Singh</span>
      </div>
    </footer>
  );
}
