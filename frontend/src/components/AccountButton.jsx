import { Link } from "react-router-dom";
import useSession from "../hooks/useSession.js";

export default function AccountButton() {
  const session = useSession();

  if (session.status === "unavailable") return null;

  if (session.status === "error") {
    return (
      <span className="account-controls" role="alert">
        <span className="account-controls__text">{session.error}</span>
        <button type="button" onClick={session.retry} className="btn-sm button-quiet whitespace-nowrap">
          <span className="relative">Try again</span>
        </button>
      </span>
    );
  }

  if (session.status === "signed-in") {
    const name = session.user?.name || session.user?.email || "Signed in";
    return (
      <span className="account-controls">
        <span className="account-controls__text" title={name}>
          {name}
        </span>
        <button type="button" onClick={session.signOut} className="btn-sm button-quiet whitespace-nowrap">
          <span className="relative">Sign out</span>
        </button>
      </span>
    );
  }

  return (
    <span className="account-controls" aria-busy={session.status === "loading"}>
      <Link to="/signin" className="btn-sm button-quiet whitespace-nowrap">
        <span className="relative">Sign in</span>
      </Link>
    </span>
  );
}
