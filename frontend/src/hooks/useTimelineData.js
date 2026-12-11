import { useEffect, useRef, useState } from "react";
import { backend } from "../lib/backend.js";
import { playableRecording } from "../lib/recordings.js";
import { computePeaks } from "../lib/waveform.js";

const MAX_BYTES = 12 * 1024 * 1024; // a bigger file (a long camera take) is not decoded just to draw a picture

// What the timeline's extra tracks draw: each recording's transcript lines, and a picture of the
// loudness of its sound. The sound is fetched and decoded in the browser, one recording at a time,
// and only for recordings small enough; a recording that can't be drawn simply has a flat lane.
export default function useTimelineData(recordingIds) {
  const key = recordingIds.join(",");
  const [segments, setSegments] = useState(() => new Map());
  const [peaks, setPeaks] = useState(() => new Map());
  const done = useRef(new Set());

  useEffect(() => {
    if (recordingIds.length === 0) return undefined;
    let stale = false;
    backend.from("transcripts").select("recording_id,segments").in("recording_id", recordingIds).then(({ data }) => {
      if (!stale && data) setSegments(new Map(data.map((row) => [row.recording_id, row.segments ?? []])));
    });
    return () => {
      stale = true;
    };
  }, [key]);

  useEffect(() => {
    let stale = false;
    (async () => {
      for (const id of recordingIds) {
        if (stale || done.current.has(id)) continue;
        done.current.add(id);
        let drawn = null;
        try {
          const loaded = await playableRecording(id);
          if (loaded.ok) {
            try {
              const response = await fetch(loaded.url);
              const bytes = await response.arrayBuffer();
              if (bytes.byteLength <= MAX_BYTES) {
                const context = new (window.AudioContext || window.webkitAudioContext)();
                try {
                  const audio = await context.decodeAudioData(bytes);
                  drawn = computePeaks(audio.getChannelData(0), 600);
                } finally {
                  context.close?.();
                }
              }
            } finally {
              loaded.release();
            }
          }
        } catch {
          drawn = null;
        }
        if (!stale) setPeaks((current) => new Map(current).set(id, drawn));
      }
    })();
    return () => {
      stale = true;
      // A recording whose turn was cut short is tried again next time.
      for (const id of recordingIds) if (!peaks.has(id)) done.current.delete(id);
    };
  }, [key]);

  return { segments, peaks };
}
