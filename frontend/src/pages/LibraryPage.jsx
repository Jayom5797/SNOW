import { useCallback, useMemo } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AuthUnavailable } from "../components/auth/AuthLayout.jsx";
import LibraryView from "../components/library/LibraryView.jsx";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import useLibrary from "../hooks/useLibrary.js";
import useSession from "../hooks/useSession.js";
import { backend } from "../lib/backend.js";
import { buildFolders, buildItems, readScope, writeScope } from "../lib/library.js";
import "../styles/library.css";

// Everything the person has made, in one place. Like the studio it fills the window and has no site header; the folder, kind, tag and
// search live in the address, so a view can be bookmarked and the Back button works.
function Library({ user, onSignOut }) {
  const data = useLibrary();
  const [params, setParams] = useSearchParams();
  useDocumentTitle("Library");
  const folders = useMemo(() => buildFolders(data.repositories, buildItems(data)), [data]);
  // Until the folders are known a repository in the address cannot be checked, so it is kept as it is.
  const scope = useMemo(() => {
    const read = readScope(params.toString(), folders);
    const repo = params.get("repo");
    return data.status === "loading" && repo ? { ...read, repositoryId: repo } : read;
  }, [params, folders, data.status]);
  const onScope = useCallback(
    (next) => {
      setParams(new URLSearchParams(writeScope(next)), { replace: true });
    },
    [setParams],
  );
  return <LibraryView data={data} scope={scope} onScope={onScope} user={user} onSignOut={onSignOut} />;
}

export default function LibraryPage() {
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  if (!backend) return <AuthUnavailable />;
  if (session.status === "signed-out") return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  if (session.status === "error") {
    return (
      <div className="lib-app lib-app--message">
        <p role="alert">{session.error}</p>
        <button type="button" className="lib-btn lib-btn--primary" onClick={session.retry}>Try again</button>
      </div>
    );
  }
  if (session.status !== "signed-in") {
    return (
      <div className="lib-app lib-app--message">
        <p role="status">Checking your sign-in…</p>
      </div>
    );
  }
  return (
    <Library
      user={session.user}
      onSignOut={async () => {
        await session.signOut();
        navigate("/");
      }}
    />
  );
}
