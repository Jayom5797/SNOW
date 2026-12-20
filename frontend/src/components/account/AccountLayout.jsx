import { NavLink, Navigate, useLocation } from "react-router-dom";
import useDocumentTitle from "../../hooks/useDocumentTitle.js";
import useSession from "../../hooks/useSession.js";
import { backend } from "../../lib/backend.js";
import { AuthUnavailable } from "../auth/AuthLayout.jsx";
import PageShell from "../PageShell.jsx";

const LINKS = [
  { to: "/dashboard", label: "Dashboard" },
  { to: "/library", label: "Library" },
  { to: "/make", label: "Make a video" },
  { to: "/tours", label: "Tours" },
  { to: "/diagrams", label: "Diagrams" },
  { to: "/profile", label: "Profile", secondary: true },
  { to: "/settings", label: "Settings", secondary: true },
  { to: "/help", label: "Help", secondary: true },
];

export function AccountNav() {
  return (
    <nav className="acct-nav" aria-label="Account">
      {LINKS.map((link) => (
        <NavLink key={link.to} to={link.to} className={`acct-nav__link${link.secondary ? " acct-nav__link--secondary" : ""}`}>
          {link.label}
        </NavLink>
      ))}
    </nav>
  );
}

// Wraps a page that needs a signed-in user. `children` is a function that
// receives the user once the session is known, so a page never renders with a
// missing user.
export default function AccountLayout({ title, intro, children, wide = false }) {
  useDocumentTitle(title);
  const session = useSession();
  const location = useLocation();

  if (!backend) return <AuthUnavailable />;
  if (session.status === "signed-out") {
    return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  }

  let body;
  if (session.status === "signed-in") {
    body = children(session.user);
  } else if (session.status === "error") {
    body = (
      <div className="acct-notice" role="alert">
        <p>{session.error}</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={session.retry}>
          Try again
        </button>
      </div>
    );
  } else {
    body = (
      <p className="acct-notice" role="status">
        Checking your sign-in…
      </p>
    );
  }

  return (
    <PageShell>
      <main className={wide ? "acct acct--wide" : "acct"}>
        <AccountNav />
        <div className="acct__main">
          <h1 className="acct__title">{title}</h1>
          {intro ? <p className="acct__intro">{intro}</p> : null}
          {body}
        </div>
      </main>
    </PageShell>
  );
}
