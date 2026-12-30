import { Link } from "react-router-dom";

const WAYS = [
  { id: "describe", to: "/describe", label: "Illustrated film", text: "Write an idea, or base it on a repository you imported. The director designs the look and every scene is drawn as a picture. Best for a film that feels made." },
  { id: "create", to: "/create", label: "Step by step", text: "The helper proposes the scenes. You change them and confirm, and each scene is built on its own. Best when you want to approve the plan." },
  { id: "make", to: "/make", label: "In one go", text: "The helper plans the whole video and can add the voices. Best for a first try." },
];

/**
 * There are three ways to make a video, and a person should be able to see all of them and move between them: an illustrated film from an idea or
 * a repository (Describe), the step-by-step builder (Create) and the plan in one go (Make). The page you are on is marked.
 */
export default function ModeChoice({ current }) {
  return (
    <nav className="mode-choice" aria-label="Ways to make a video" data-testid="mode-choice">
      {WAYS.map((way) => (
        <Link key={way.id} to={way.to} aria-current={way.id === current ? "page" : undefined} className="mode-choice__way" data-active={way.id === current ? "true" : "false"}>
          <strong>{way.label}</strong>
          <span>{way.text}</span>
        </Link>
      ))}
    </nav>
  );
}