// Says out loud when a made voice (not the creator's own) is in a video. The interactive player says it per scene; the video the export
// draws has no room for a caption per scene, so the page around it says it once, for the whole video.
/** The sentence for the scenes of a video, or null when every voice is the creator's own. */
export function aiVoiceLabel(scenes) {
  const made = (scenes ?? []).filter((scene) => scene?.voice);
  if (made.length === 0) return null;
  const names = [...new Set(made.map((scene) => scene.voice.name).filter((name) => typeof name === "string" && name))];
  return names.length ? `The voice in this video is made by AI (${names.join(", ")}).` : "The voice in this video is made by AI.";
}
