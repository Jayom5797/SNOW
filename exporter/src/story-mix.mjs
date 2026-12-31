// Puts the look's background music under the narration of a story video, after it has been drawn. A tour with no story is left alone.
// Music is a nicety: if it cannot be added, the video is kept as it is and the reason is logged.
import { execFile } from "node:child_process";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { musicFilter } from "./export-plan.mjs";
import { TRACKS, writeMusic } from "./story-music.mjs";

const run = (command, args) => new Promise((resolve, reject) => execFile(command, args, { maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => (error ? reject(new Error(String(stderr || error.message).slice(-400))) : resolve(stdout))));

/** The look of the published version's story, or null. */
export async function storyVibe({ client, ownerId, slug, version }) {
  const tour = await client.from("tours").select("id").eq("slug", slug).eq("owner_id", ownerId).maybeSingle();
  if (!tour.data) return null;
  const published = await client.from("tour_versions").select("content").eq("tour_id", tour.data.id).eq("version", version).maybeSingle();
  const vibe = published.data?.content?.tour?.story?.vibe;
  return Object.hasOwn(TRACKS, vibe ?? "") ? vibe : null;
}

/** Mixes the music into `video` (replacing the file). The picture is not re-encoded. Returns true when it was added. */
export async function addStoryMusic({ client, ownerId, slug, version, video, work, durationMs, ffmpeg = "ffmpeg", volume = 0.12, log = () => {}, exec = run }) {
  try {
    const vibe = await storyVibe({ client, ownerId, slug, version });
    if (!vibe) return false;
    const music = writeMusic(join(work, "music.wav"), vibe);
    const mixed = join(work, "with-music.mp4");
    // With narration the music ducks under it. A video drawn without any sound track has no [0:a], so then the music plays alone.
    const args = (hasNarration) => ["-y", "-i", video, "-stream_loop", "-1", "-i", music, "-filter_complex", musicFilter({ hasNarration, durationMs, volume }).replaceAll("\n", ""), "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-t", String(Math.max(durationMs / 1000, 0.5)), "-movflags", "+faststart", mixed];
    await exec(ffmpeg, args(true)).catch(() => exec(ffmpeg, args(false)));
    renameSync(mixed, video);
    log(`Music added: ${vibe}`);
    return true;
  } catch (error) {
    log(`Music could not be added: ${String(error?.message ?? error).slice(0, 200)}`);
    return false;
  }
}