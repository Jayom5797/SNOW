import { useEffect, useRef } from "react";

export default function NotFoundPage() {
  const frameRef = useRef(null);
  const observerRef = useRef(null);

  useEffect(() => {
    return () => observerRef.current?.disconnect();
  }, []);

  function handleLoad() {
    const document = frameRef.current?.contentDocument;
    if (!document) return;

    const retargetLinks = () => {
      document.querySelectorAll("a[href]").forEach((anchor) => {
        anchor.target = "_top";
      });
    };

    retargetLinks();
    observerRef.current?.disconnect();
    observerRef.current = new MutationObserver(retargetLinks);
    observerRef.current.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  return (
    <main id="main" tabIndex={-1} className="original-404">
      <iframe
        ref={frameRef}
        src="/404.html"
        title="404: This page sank"
        onLoad={handleLoad}
      />
    </main>
  );
}
