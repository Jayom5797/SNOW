// The Libraries.dev mood recognition kit and model may not be committed to a public repository. This tool turns the private folder
// frontend/src/mood-recognition into ONE text file (kept outside git, for example in a private store) and back, so a build can fetch
// it and unpack it before building. A build with no file unpacks nothing and the app simply has no mood help.
//   node scripts/mood-kit.mjs pack <file>      on a developer machine: folder -> file
//   node scripts/mood-kit.mjs unpack <file>    in the build: file -> folder (never fails the build)
// Amplify variables cannot carry it: all variables of an environment together may hold only 4,096 bytes.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { packFolder, unpackText } from "./mood-kit-lib.mjs";
const folder = resolve(import.meta.dirname, "../frontend/src/mood-recognition");
const [mode, file] = process.argv.slice(2);
if (mode === "pack" && file) {
  if (!existsSync(folder)) throw new Error("There is no frontend/src/mood-recognition folder to pack.");
  writeFileSync(resolve(file), packFolder(folder));
  console.log(`mood kit: packed the folder into ${file}. Keep it private and out of git.`);
} else if (mode === "unpack" && file) {
  if (!existsSync(resolve(file))) {
    console.log("mood kit: no packed file to unpack (the app builds without mood help).");
  } else {
    try {
      const written = unpackText(readFileSync(resolve(file), "utf8"), folder);
      console.log(`mood kit: unpacked ${written.length} files into frontend/src/mood-recognition.`);
    } catch (error) {
      console.log(`mood kit: could not unpack (${error.message}). The app builds without mood help.`);
    }
  }
} else {
  console.log("usage: node scripts/mood-kit.mjs pack <file> | unpack <file>");
}