import { Link } from "react-router-dom";
import AccountButton from "./AccountButton.jsx";
import BrandMark from "./BrandMark.jsx";

export default function Header() {
  return (
    <header className="sticky top-0 z-50 isolate overflow-x-clip">
      <div className="flex h-16 items-center justify-between px-4 md:px-8">
        <Link
          to="/"
          className="relative flex items-center gap-2.5 whitespace-nowrap text-[15px] font-semibold text-white"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -z-10 opacity-0 transition-opacity duration-500 ease-out in-data-scrolled:opacity-100 bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--color-ink)_78%,transparent),color-mix(in_srgb,var(--color-ink)_40%,transparent)_60%,transparent)] backdrop-blur-md [mask-image:radial-gradient(closest-side,black_40%,transparent)] -inset-x-14 -inset-y-7"
          />
          <BrandMark />
          CodeTrail
        </Link>

        <nav className="relative flex items-center gap-1 text-sm" aria-label="Primary">
          <AccountButton />
          <a
            href="https://github.com/Utsav-Singh-35/CodeTrail"
            target="_blank"
            rel="noreferrer"
            className="btn-sm button-cream header-github ml-2 whitespace-nowrap"
          >
            <span className="relative">View on GitHub</span>
          </a>
        </nav>
      </div>
    </header>
  );
}