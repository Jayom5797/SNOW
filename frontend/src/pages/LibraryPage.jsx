import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import LibraryView from "../components/library/LibraryView.jsx";
import PastExports from "../components/library/PastExports.jsx";
import useLibrary from "../hooks/useLibrary.js";
import { buildFolders, buildItems, readScope, writeScope } from "../lib/library.js";
import "../styles/library.css";

// Everything the person has made, in one place, in the same frame as the other signed-in pages. The repository, kind, tag and search live in
// the address, so a view can be bookmarked and the Back button works.
function Library() {
  const data = useLibrary();
  const [params, setParams] = useSearchParams();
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
  return (
    <>
      <LibraryView data={data} scope={scope} onScope={onScope} />
      <PastExports />
    </>
  );
}

export default function LibraryPage() {
  return (
    <AccountLayout title="Library" intro="Your tours, diagrams, pictures and recordings, grouped by the repository they come from.">
      {() => <Library />}
    </AccountLayout>
  );
}
