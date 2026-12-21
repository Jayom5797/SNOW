// Checks the scene harness and the film assembly with two hand-written scenes, no model involved. Run before a model run.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runTsc, staticProblems } from "./run.mjs";
import { here, renderFilm, renderSceneStills, writeFilm, writeSceneHarness, PUBLIC_DIR } from "./film.mjs";

mkdirSync(join(PUBLIC_DIR, "repo"), { recursive: true });
copyFileSync(join(PUBLIC_DIR, "glioma_sample.jpg"), join(PUBLIC_DIR, "repo", "glioma_sample.jpg"));
const images = { "data/samples/glioma_sample.jpg": { file: "repo/glioma_sample.jpg", aspect: 0.8009 } };
const code = (title) => `import React from "react";
import { Heading, Picture, Reveal, Screen, Tag } from "../../../src/kit";
export const Scene: React.FC<{ images: Record<string, { url: string; aspect: number }> }> = ({ images }) => {
  const scan = images["data/samples/glioma_sample.jpg"];
  return (
    <Screen kicker="Preflight">
      <Picture src={scan.url} aspect={scan.aspect} tag="INPUT: glioma_sample.jpg" style={{ position: "absolute", left: 0, top: 0, width: 520 }} />
      <Reveal at={0.4} style={{ position: "absolute", left: 640, top: 120 }}>
        <Tag>${title}</Tag>
        <Heading size="title" at={0.6}>Harness check</Heading>
      </Reveal>
    </Screen>
  );
};
`;
const scenes = [];
for (const [i, title] of ["first", "second"].entries()) {
  const dir = join(here, "runs", `preflight-scene-${i + 1}`);
  writeSceneHarness(dir, code(title), { frames: 90, index: i + 1, count: 2, images });
  console.log(`scene ${i + 1}: static`, staticProblems(code(title)), "tsc", runTsc(dir), "browser", await renderSceneStills(dir, [10, 60, 89]));
  const file = join(here, "runs", `preflight-final-${i + 1}.tsx`);
  writeFileSync(file, code(title).replace(/\.\.\/\.\.\/\.\.\/src\/kit/g, "../../../../src/kit"));
  scenes.push({ file, frames: 90 });
}
const filmDir = join(here, "runs", "film-preflight");
mkdirSync(filmDir, { recursive: true });
const total = writeFilm(filmDir, scenes, images);
console.log("film frames", total);
const out = join(here, "runs", "preflight.mp4");
await renderFilm(filmDir, out);
console.log("mp4 bytes", readFileSync(out).length);
