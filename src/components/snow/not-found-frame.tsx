'use client';

import { useEffect, useRef } from 'react';

export function NotFoundFrame() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const observerRef = useRef<MutationObserver | null>(null);

  useEffect(() => {
    return () => observerRef.current?.disconnect();
  }, []);

  function handleLoad() {
    const doc = frameRef.current?.contentDocument;
    if (!doc) return;

    const retargetLinks = () => {
      doc.querySelectorAll('a[href]').forEach((anchor) => {
        anchor.setAttribute('target', '_top');
      });
    };

    retargetLinks();
    observerRef.current?.disconnect();
    observerRef.current = new MutationObserver(retargetLinks);
    observerRef.current.observe(doc.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  return (
    <main id="main" tabIndex={-1} className="fixed inset-0 z-[100] bg-[#03131a]">
      <iframe
        ref={frameRef}
        src="/404.html"
        title="404: This page sank"
        onLoad={handleLoad}
        className="block h-full w-full border-0"
      />
    </main>
  );
}
