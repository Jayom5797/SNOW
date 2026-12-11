import { useEffect, useState } from "react";

// The picture beside the sign-in and sign-up forms: three short slides about what CodeTrail does,
// each with a small drawing made for it. No numbers or quotes, only what the product does. The
// slides turn by themselves unless the visitor prefers less motion, and stop while the pointer or
// keyboard focus is on them.
const SLIDES = [
  {
    title: "Talk through your code once.",
    text: "Record a short walkthrough over a diagram of how the parts fit together.",
    art: (
      <svg viewBox="0 0 480 300" role="img" aria-label="A diagram of three connected boxes above a sound wave">
        <g className="art-line">
          <path d="M150 92h60M290 92h60" />
          <path d="M240 118v34" strokeDasharray="4 6" />
        </g>
        <g className="art-box">
          <rect x="50" y="62" width="100" height="60" rx="12" />
          <rect x="190" y="62" width="100" height="60" rx="12" className="art-box--on" />
          <rect x="330" y="62" width="100" height="60" rx="12" />
        </g>
        <g className="art-text">
          <text x="100" y="98" textAnchor="middle">Upload</text>
          <text x="240" y="98" textAnchor="middle">Cleaner</text>
          <text x="380" y="98" textAnchor="middle">Report</text>
        </g>
        <g className="art-wave">
          {[10, 26, 40, 22, 52, 34, 16, 46, 28, 12, 38, 24, 48, 30, 14].map((h, i) => (
            <rect key={i} x={90 + i * 20} y={218 - h / 2} width="8" height={h} rx="4" />
          ))}
        </g>
        <circle cx="62" cy="218" r="16" className="art-dot" />
        <path d="M57 210l12 8-12 8z" className="art-play" />
      </svg>
    ),
  },
  {
    title: "Every box points at real lines.",
    text: "Viewers click a part of the diagram and read the exact code you mean.",
    art: (
      <svg viewBox="0 0 480 300" role="img" aria-label="A box in a diagram linked to highlighted lines of code">
        <g className="art-box">
          <rect x="36" y="110" width="120" height="64" rx="12" className="art-box--on" />
        </g>
        <g className="art-text">
          <text x="96" y="148" textAnchor="middle">Upload API</text>
        </g>
        <path d="M156 142h56" className="art-line" />
        <g className="art-code">
          <rect x="212" y="52" width="236" height="196" rx="14" />
          <rect x="226" y="108" width="208" height="30" rx="6" className="art-code--hot" />
          <rect x="226" y="138" width="208" height="30" rx="6" className="art-code--hot" />
          {[74, 92, 118, 148, 190, 208, 226].map((y, i) => (
            <rect key={y} x="238" y={y - 5} width={[90, 130, 150, 120, 80, 110, 60][i]} height="9" rx="4.5" className="art-code__line" />
          ))}
        </g>
      </svg>
    ),
  },
  {
    title: "Anyone can watch. No account needed.",
    text: "Share a link. Your viewers watch, pause, and read along with the code.",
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
          <rect key={y} x="324" y={y} width={[70, 90, 60, 80, 50, 76][i]} height="8" rx="4" className={i === 2 || i === 3 ? "art-code--hot" : "art-code__line"} />
        ))}
        <rect x="52" y="212" width="376" height="8" rx="4" className="art-track" />
        <rect x="52" y="212" width="150" height="8" rx="4" className="art-track--done" />
      </svg>
    ),
  },
];
const INTERVAL_MS = 6500;

export default function AuthShowcase() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  useEffect(() => {
    if (paused || reduced) return undefined;
    const timer = setInterval(() => setIndex((current) => (current + 1) % SLIDES.length), INTERVAL_MS);
    return () => clearInterval(timer);
  }, [paused, reduced]);

  return (
    <aside className="auth-showcase" aria-label="What CodeTrail does" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="auth-showcase__stage">
        {SLIDES.map((slide, i) => (
          <figure key={slide.title} className="auth-showcase__slide" hidden={i !== index} data-testid="auth-slide">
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
          <button key={slide.title} type="button" onClick={() => setIndex(i)} aria-label={`Show slide ${i + 1}: ${slide.title}`} aria-current={i === index ? "true" : undefined} />
        ))}
      </div>
    </aside>
  );
}
