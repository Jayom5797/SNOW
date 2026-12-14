import { useEffect } from "react";

export default function useDocumentTitle(title) {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} | SNOW`;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
