import { Link } from "react-router-dom";

const WAYS = [
  { id: "create", to: "/create", label: "Step by step", text: "The helper proposes the scenes. You change them and confirm, and each scene is built on its own. Best when you want to approve the plan." },
  { id: "make", to: "/make", label: "In one go", text: "The helper plans the whole video and can add the voices. Best for a first try." },
];

/**
 * There are two ways to make a video, and a person should be able to see both and move between them: the step-by-step builder (Create) and
 * the plan in one go (Make). The page you are on is marked.
 */
export default function ModeChoice({ current }) {
  return (
    <nav className="mode-choice" aria-label="Two ways to make a video" data-testid="mode-choice">
      {WAYS.map((way) => (
        <Link key={way.id} to={way.to} aria-current={way.id === current ? "page" : undefined} className="mode-choice__way" data-active={way.id === current ? "true" : "false"}>
          <strong>{way.label}</strong>
          <span>{way.text}</span>
        </Link>
      ))}
    </nav>
  );
}