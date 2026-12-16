import { highlight } from "@code-hike/lighter";
import type { Highlighter } from "./prepare";

// Code Hike's highlighter (MIT), for the renderer, which runs in Node and reads the grammar files from disk. The browser build of
// lighter fetches grammars from a third-party server, so the Player does not use it (it uses the built-in colouring).
const THEME = "github-dark" as const;

export const lighterHighlighter: Highlighter = async (text, language) => {
  const result = await highlight(text, language as never, THEME);
  return result.lines.map((line) =>
    line.map((token) => ({
      content: token.content,
      ...(token.style.color ? { color: token.style.color } : {}),
      ...(token.style.fontStyle === "italic" ? { italic: true } : {}),
      ...(token.style.fontWeight === "bold" ? { bold: true } : {}),
    })),
  );
};
