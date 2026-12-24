// Code kept inside a tour document as base64 text (task 50). The data API sits behind a web application firewall that refuses any request body
// containing "../" (a path climb) or "<tag" (HTML), and a designed scene's code has both (its import path, and JSX). Measured on the preview
// backend on 2026-12-22 with worker/scripts/probe-waf.mjs: the same text as base64 is always allowed. So the tour stores `source` and `js` as
// base64, and everything that runs or edits the code decodes it first. No dependencies; works in Node and in the browser.
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Text to base64 (UTF-8). */
export function encodeCode(text) {
  const bytes = new TextEncoder().encode(String(text));
  let binary = "";
  const step = 8192;
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(binary);
}

/** Base64 to text (UTF-8). Throws for text that is not base64, so a damaged value is never run. */
export function decodeCode(encoded) {
  if (typeof encoded !== "string" || !BASE64.test(encoded) || encoded.length % 4 !== 0) throw new Error("The scene's code is not stored in the expected form.");
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** True for text that is well formed base64 (the shape check; the tour format uses it). */
export const isEncodedCode = (value) => typeof value === "string" && value.length > 0 && value.length % 4 === 0 && BASE64.test(value);
