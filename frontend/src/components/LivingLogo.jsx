import { useId } from "react";

export default function LivingLogo({ className = "", mono = false }) {
  const id = useId().replace(/:/g, "");
  const fill = mono ? "currentColor" : `url(#${id}-fill)`;

  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`overflow-visible ${mono ? "" : "drop-shadow-[0_0_6px_color-mix(in_srgb,var(--color-ember)_45%,transparent)]"} ${className}`}
    >
      <defs>
        <linearGradient id={`${id}-fill`} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--color-core)" />
          <stop offset="0.45" stopColor="var(--color-flame)" />
          <stop offset="1" stopColor="var(--color-ember)" />
        </linearGradient>
        <filter id={`${id}-goo`} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.05" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -12"
            result="mask"
          />
          <feComposite in="SourceGraphic" in2="mask" operator="atop" result="sharp" />
          <feBlend in="sharp" in2="mask" />
        </filter>
      </defs>
      <g filter={`url(#${id}-goo)`} fill={fill}>
        <rect x="2.5" y="10.5" width="10" height="10" rx="2.4" />
        <rect x="11.5" y="3.5" width="10" height="10" rx="2.4" />
      </g>
    </svg>
  );
}
