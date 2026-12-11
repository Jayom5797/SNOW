import { useEffect, useRef, useState } from "react";

// The web addresses of the pictures on a set of layers. `resolve(id)` gets one (for the owner it
// asks the API, for a visitor the public route) and answers { ok, url, release } like
// playableRecording. Each picture is fetched once, and freed when the page is left.
export default function useLayerImages(assetIds, resolve) {
  const key = assetIds.join(",");
  const [urls, setUrls] = useState(() => new Map());
  const releases = useRef(new Map());
  useEffect(() => {
    let stale = false;
    (async () => {
      for (const id of assetIds) {
        if (releases.current.has(id)) continue;
        releases.current.set(id, null);
        const answer = await resolve(id);
        if (stale) {
          if (answer.ok) answer.release();
          releases.current.delete(id);
          continue;
        }
        if (answer.ok) {
          releases.current.set(id, answer.release);
          setUrls((current) => new Map(current).set(id, { status: "ready", url: answer.url }));
        } else {
          setUrls((current) => new Map(current).set(id, { status: "error", message: answer.message }));
        }
      }
    })();
    return () => {
      stale = true;
    };
  }, [key]);
  useEffect(
    () => () => {
      for (const release of releases.current.values()) release?.();
      releases.current.clear();
    },
    [],
  );
  return urls;
}
