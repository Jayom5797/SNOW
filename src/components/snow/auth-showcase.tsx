'use client';

import { useEffect, useState } from 'react';

const SLIDES = [
  {
    title: 'Prompt or talk it through. We build the scenes.',
    text: 'Turn ideas, repos, and notes into narrated 30s to 90s videos with live editable components.',
    art: (
      <svg viewBox="0 0 480 300" role="img" aria-label="A prompt bar turning into storyboard scenes">
        <rect x="36" y="42" width="408" height="216" rx="16" className="art-frame" />
        <g className="art-box">
          <rect x="64" y="72" width="352" height="44" rx="10" className="art-box--on" />
        </g>
        <g className="art-wave">
          {Array.from({ length: 24 }).map((_, i) => {
            const h = 10 + ((i * 7) % 18);
            return (
              <rect key={i} x={92 + i * 12} y={94 - h / 2} width="4" height={h} rx="2" />
            );
          })}
        </g>
        <path d="M240 116v28" className="art-line" />
        <g className="art-box">
          <rect x="64" y="148" width="104" height="76" rx="10" className="art-box--on" />
          <rect x="188" y="148" width="104" height="76" rx="10" />
          <rect x="312" y="148" width="104" height="76" rx="10" />
        </g>
        <g className="art-text">
          <text x="116" y="191" textAnchor="middle">Scene 1</text>
          <text x="240" y="191" textAnchor="middle">Scene 2</text>
          <text x="364" y="191" textAnchor="middle">Scene 3</text>
        </g>
      </svg>
    ),
  },
  {
    title: 'Click any component to edit it live.',
    text: 'Highlight ships, waves, diagrams, typography, or React code and apply edits across all scenes.',
    art: (
      <svg viewBox="0 0 480 300" role="img" aria-label="A diagram node linked to highlighted lines of code">
        <g className="art-box">
          <rect x="36" y="110" width="120" height="64" rx="12" className="art-box--on" />
        </g>
        <g className="art-text">
          <text x="96" y="148" textAnchor="middle">Layer Props</text>
        </g>
        <path d="M156 142h56" className="art-line" />
        <g className="art-code">
          <rect x="212" y="52" width="236" height="196" rx="14" />
          <rect x="226" y="108" width="208" height="30" rx="6" className="art-code--hot" />
          <rect x="226" y="138" width="208" height="30" rx="6" className="art-code--hot" />
          {[74, 92, 118, 148, 190, 208, 226].map((y, i) => (
            <rect
              key={y}
              x="238"
              y={y - 5}
              width={[90, 130, 150, 120, 80, 110, 60][i]}
              height="9"
              rx="4.5"
              className={i === 2 || i === 3 ? 'art-code--hot' : 'art-box'}
            />
          ))}
        </g>
      </svg>
    ),
  },
  {
    title: 'Anyone can watch. No account needed.',
    text: 'Publish to the public Gallery or share a direct watch link with chapters, likes, and MP4 download.',
    art: (
      <svg viewBox="0 0 480 300" role="img" aria-label="A video player with a scene list and a code panel">
        <rect x="36" y="40" width="408" height="220" rx="16" className="art-frame" />
        <g className="art-box">
          <rect x="52" y="60" width="62" height="30" rx="8" className="art-box--on" />
          <rect x="52" y="100" width="62" height="30" rx="8" />
          <rect x="52" y="140" width="62" height="30" rx="8" />
        </g>
        <rect x="128" y="60" width="170" height="130" rx="10" className="art-stage" />
        <circle cx="213" cy="125" r="20" className="art-dot" />
        <path d="M207 115l16 10-16 10z" className="art-play" />
        <rect x="312" y="60" width="116" height="130" rx="10" className="art-code" />
        {[76, 92, 108, 124, 140, 156].map((y, i) => (
          <rect
            key={y}
            x="324"
            y={y}
            width={[70, 90, 60, 80, 50, 76][i]}
            height="8"
            rx="4"
            className={i === 2 || i === 3 ? 'art-code--hot' : 'art-box'}
          />
        ))}
        <rect x="52" y="212" width="376" height="8" rx="4" className="art-track" />
        <rect x="52" y="212" width="150" height="8" rx="4" className="art-track--done" />
      </svg>
    ),
  },
];

const INTERVAL_MS = 6500;

export function AuthShowcase() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = setInterval(
      () => setIndex((current) => (current + 1) % SLIDES.length),
      INTERVAL_MS
    );
    return () => clearInterval(timer);
  }, [paused]);

  return (
    <aside
      className="auth-showcase"
      aria-label="What SNOW does"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="auth-showcase__stage">
        {SLIDES.map((slide, i) => (
          <figure key={slide.title} className="auth-showcase__slide" hidden={i !== index}>
            <div className="auth-showcase__art">{slide.art}</div>
            <figcaption>
              <strong>{slide.title}</strong>
              <span>{slide.text}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="auth-showcase__dots" role="group" aria-label="Choose a slide">
        {SLIDES.map((slide, i) => (
          <button
            key={slide.title}
            type="button"
            onClick={() => setIndex(i)}
            aria-label={`Show slide ${i + 1}: ${slide.title}`}
            aria-current={i === index ? 'true' : undefined}
          />
        ))}
      </div>
    </aside>
  );
}
