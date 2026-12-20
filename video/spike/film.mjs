// The parts of "a model writes a whole video" that do not depend on which model it is: reading a picture's size, a harness that draws one
// scene alone (for the checks and a look at it), and the film that joins the scenes with fades and renders ONE MP4.
import { mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";

export const here = dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = join(here, "public");
export const TRANSITION_FRAMES = 15;

/** Width and height of a PNG, JPEG or WebP file from its first bytes. Null when the format is not one of those. */
export function imageSize(buffer) {
  if (buffer.length > 24 && buffer.readUInt32BE(0) === 0x89504e47) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let at = 2;
    while (at + 9 < buffer.length) {
      if (buffer[at] !== 0xff) { at += 1; continue; }
      const marker = buffer[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buffer.readUInt16BE(at + 5), width: buffer.readUInt16BE(at + 7) };
      at += 2 + buffer.readUInt16BE(at + 2);
    }
  }
  if (buffer.length > 30 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    const kind = buffer.toString("ascii", 12, 16);
    if (kind === "VP8X") return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
    if (kind === "VP8 ") return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
  }
  return null;
}

const tsconfig = { extends: "../../../tsconfig.json", include: ["./*.tsx", "../../../src/kit/*.tsx", "./images.json"] };

/** One scene alone in a folder: Scene.tsx, an entry that draws it in the film's own wrapper, and the pictures it may use. */
export function writeSceneHarness(dir, code, { frames, index, count, images }) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "Scene.tsx"), code);
  writeFileSync(join(dir, "images.json"), JSON.stringify(images, null, 2));
  writeFileSync(
    join(dir, "entry.tsx"),
    [
      'import React from "react";',
      'import { Composition, registerRoot, staticFile } from "remotion";',
      'import { SceneInfo } from "../../../src/kit";',
      'import { loadVideoFonts } from "../../../src/fonts";',
      'import { Scene } from "./Scene";',
      'import images from "./images.json";',
      "loadVideoFonts();",
      "const made = Object.fromEntries(Object.entries(images as Record<string, { file: string; aspect: number }>).map(([path, item]) => [path, { url: staticFile(item.file), aspect: item.aspect }]));",
      `const Wrapper: React.FC = () => (<SceneInfo.Provider value={{ index: ${index}, count: ${count}, frames: ${frames} }}><Scene images={made} /></SceneInfo.Provider>);`,
      `const Root: React.FC = () => <Composition id="SpikeScene" component={Wrapper} durationInFrames={${frames}} fps={30} width={1920} height={1080} />;`,
      "registerRoot(Root);",
      "",
    ].join("\n"),
  );
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(tsconfig, null, 2));
}

/** Stills of one scene at the given frames. Returns the browser errors seen while drawing. */
export async function renderSceneStills(dir, frames) {
  const logs = [];
  const serveUrl = await bundle({ entryPoint: join(dir, "entry.tsx"), publicDir: PUBLIC_DIR });
  const composition = await selectComposition({ serveUrl, id: "SpikeScene", onBrowserLog: (log) => log.type === "error" && logs.push(log.text) });
  for (const frame of frames) {
    await renderStill({ composition, serveUrl, frame: Math.min(frame, composition.durationInFrames - 1), output: join(dir, `still-${String(frame).padStart(3, "0")}.png`), imageFormat: "png", onBrowserLog: (log) => log.type === "error" && logs.push(log.text) });
  }
  return [...new Set(logs)].slice(0, 5);
}

/** The whole film: every scene file in order, joined with a fade, as one composition. `scenes` is [{ file (path of a Scene tsx), frames }]. */
export function writeFilm(dir, scenes, images) {
  mkdirSync(join(dir, "scenes"), { recursive: true });
  scenes.forEach((scene, i) => copyFileSync(scene.file, join(dir, "scenes", `Scene${i + 1}.tsx`)));
  writeFileSync(join(dir, "images.json"), JSON.stringify(images, null, 2));
  const total = scenes.reduce((sum, scene) => sum + scene.frames, 0) - (scenes.length - 1) * TRANSITION_FRAMES;
  const lines = [
    'import React from "react";',
    'import { AbsoluteFill, Composition, registerRoot, staticFile } from "remotion";',
    'import { TransitionSeries, linearTiming } from "@remotion/transitions";',
    'import { fade } from "@remotion/transitions/fade";',
    'import { SceneInfo } from "../../../src/kit";',
    'import { loadVideoFonts } from "../../../src/fonts";',
    'import images from "./images.json";',
    ...scenes.map((_, i) => `import { Scene as Scene${i + 1} } from "./scenes/Scene${i + 1}";`),
    "loadVideoFonts();",
    "const made = Object.fromEntries(Object.entries(images as Record<string, { file: string; aspect: number }>).map(([path, item]) => [path, { url: staticFile(item.file), aspect: item.aspect }]));",
    `const parts = [${scenes.map((scene, i) => `{ Scene: Scene${i + 1}, frames: ${scene.frames} }`).join(", ")}];`,
    "const Film: React.FC = () => (",
    "  <AbsoluteFill style={{ background: '#070b11' }}>",
    "    <TransitionSeries>",
    "      {parts.flatMap((part, i) => [",
    "        <TransitionSeries.Sequence key={`s${i}`} durationInFrames={part.frames}>",
    "          <SceneInfo.Provider value={{ index: i + 1, count: parts.length, frames: part.frames }}><part.Scene images={made} /></SceneInfo.Provider>",
    "        </TransitionSeries.Sequence>,",
    `        ...(i < parts.length - 1 ? [<TransitionSeries.Transition key={\`t\${i}\`} presentation={fade()} timing={linearTiming({ durationInFrames: ${TRANSITION_FRAMES} })} />] : []),`,
    "      ])}",
    "    </TransitionSeries>",
    "  </AbsoluteFill>",
    ");",
    `const Root: React.FC = () => <Composition id="Film" component={Film} durationInFrames={${total}} fps={30} width={1920} height={1080} />;`,
    "registerRoot(Root);",
    "",
  ];
  writeFileSync(join(dir, "film.tsx"), lines.join("\n"));
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ extends: "../../../tsconfig.json", include: ["./*.tsx", "./scenes/*.tsx", "../../../src/kit/*.tsx", "./images.json"] }, null, 2));
  return total;
}

/** Renders the film to an MP4 (H.264, 30 fps, 1920 x 1080, no sound). */
export async function renderFilm(dir, output, { onProgress, concurrency = 2 } = {}) {
  const serveUrl = await bundle({ entryPoint: join(dir, "film.tsx"), publicDir: PUBLIC_DIR });
  const composition = await selectComposition({ serveUrl, id: "Film" });
  await renderMedia({ composition, serveUrl, codec: "h264", outputLocation: output, concurrency, crf: 20, onProgress: onProgress ? (progress) => onProgress(progress.progress) : undefined });
  return composition.durationInFrames;
}

export const resolveHere = (...parts) => resolve(here, ...parts);
