// The Libraries.dev mood recognition kit and model may not be committed to a public repository, so a deployed build gets them in a
// private way: this machine packs the folder into text, and a build that can reach that text unpacks it before it builds. (Amplify
// variables cannot hold it: an environment's variables together are limited to 4,096 bytes.) Without the text the app has no mood help.
import { gunzipSync, gzipSync } from "node:zlib";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export const PART_SIZE = 4000;
export const PREFIX = "MOOD_KIT_PART_";
export const COUNT_NAME = "MOOD_KIT_PARTS";

function walk(root, dir = root) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(root, full) : [full];
  });
}

/** Packs every file of a folder into one string of base64 text. */
export function packFolder(folder) {
  const files = {};
  for (const file of walk(folder)) files[relative(folder, file).split(sep).join("/")] = readFileSync(file).toString("base64");
  return gzipSync(Buffer.from(JSON.stringify(files))).toString("base64");
}

/** Cuts the text into pieces that fit a variable. */
export const splitText = (text, size = PART_SIZE) => Array.from({ length: Math.ceil(text.length / size) }, (_, i) => text.slice(i * size, (i + 1) * size));

/** The variable names and values for a folder: the count first, then each part. */
export function variablesFor(folder) {
  const parts = splitText(packFolder(folder));
  return [[COUNT_NAME, String(parts.length)], ...parts.map((part, i) => [`${PREFIX}${String(i + 1).padStart(3, "0")}`, part])];
}

/** Writes the files back out under `target`. Refuses any name that would leave the folder. Returns the names written. */
export function unpackText(text, target) {
  const files = JSON.parse(gunzipSync(Buffer.from(text, "base64")).toString("utf8"));
  const root = resolve(target);
  const written = [];
  for (const [name, content] of Object.entries(files)) {
    const full = resolve(root, name);
    if (!full.startsWith(root + sep)) throw new Error(`The packed kit has a file outside its folder: ${name}`);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, Buffer.from(content, "base64"));
    written.push(name);
  }
  return written;
}

/** Rebuilds the text from environment variables, or null when they are not all there. */
export function textFromEnv(env) {
  const count = Number(env[COUNT_NAME]);
  if (!Number.isInteger(count) || count < 1) return null;
  let text = "";
  for (let i = 1; i <= count; i += 1) {
    const part = env[`${PREFIX}${String(i).padStart(3, "0")}`];
    if (typeof part !== "string" || part.length === 0) return null;
    text += part;
  }
  return text;
}