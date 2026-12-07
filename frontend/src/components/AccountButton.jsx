import useSession from "../hooks/useSession.js";

export default function AccountButton() {
  const session = useSession();

  if (session.status === "unavailable") return null;

  if (session.status === "error") {
    return (
      <span className="flex items-center gap-2" role="alert">
        <span className="hidden text-xs text-muted md:inline">{session.error}</span>
        <button type="button" onClick={session.retry} className="btn-sm button-quiet whitespace-nowrap">
          <span className="relative">Retry sign-in</span>
        </button>
      </span>
    );
  }

  if (session.status === "signed-in") {
    const name = session.user?.name || session.user?.email || "Signed in";
    return (
      <span className="flex items-center gap-2">
        <span className="hidden max-w-40 truncate text-sm text-muted md:inline" title={name}>
          {name}
        </span>
        <button type="button" onClick={session.signOut} className="btn-sm button-quiet whitespace-nowrap">
          <span className="relative">Sign out</span>
        </button>
      </span>
    );
  }

  const busy = session.status === "loading";
  return (
    <button
      type="button"
      onClick={session.signIn}
      disabled={busy}
      aria-busy={busy}
      className="btn-sm button-quiet whitespace-nowrap disabled:opacity-60"
    >
      <span className="relative">{busy ? "Checking…" : "Sign in with GitHub"}</span>
    </button>
  );
}
