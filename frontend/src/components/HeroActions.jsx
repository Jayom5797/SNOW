import { Link } from "react-router-dom";

export default function HeroActions() {
  return (
    <nav
      aria-label="Project links"
      className="relative z-10 mt-8 flex flex-wrap items-center justify-center gap-3 px-6"
    >
      <a
        href="https://github.com/Utsav-Singh-35/CodeTrail"
        target="_blank"
        rel="noreferrer"
        className="btn-sm button-cream whitespace-nowrap"
      >
        <span className="relative">View the repository</span>
      </a>
      <Link to="/404" className="btn-sm button-quiet whitespace-nowrap">
        <span className="relative">See the 404</span>
      </Link>
    </nav>
  );
}