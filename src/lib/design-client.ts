import type { Storyboard } from './schemas';
import { generationLabel } from './generation-label';
import { drawComponents, type ArtComponent } from './studio/scene-art';
import { randomTemplate, templateComponents } from './studio/templates';

export interface DesignInfo {
  model: string;
  modelIndex: number;
  keyNumber: number;
}

export type SceneArt = Record<string, { components: ArtComponent[] }>;

/** Models the server can be asked for, by position (see designModels, then the Bedrock fallback). */
const MODEL_SLOTS = 3;
/** Two at a time stays within one key's limits. */
const PARALLEL = 2;

interface Ask {
  instruction?: string;
  component?: string;
  attempt: number;
  save: boolean;
  onInfo?: (info: DesignInfo) => void;
}

async function post(jobId: string, sceneId: string, ask: Ask): Promise<ArtComponent[]> {
  const { instruction, component, attempt, save } = ask;
  const res = await fetch(`/api/jobs/${jobId}/design`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sceneId, instruction, component, attempt, save }),
  });
  const data = await res.json().catch(() => ({ error: 'The request was cut off. Try again.' }));
  if (!res.ok || data.error) throw new Error(data.error || 'Scene design failed.');
  ask.onInfo?.(data as DesignInfo);
  return data.components as ArtComponent[];
}

/** Draws a few frames off screen and returns the names of components that throw. */
function broken(components: ArtComponent[], storyboard: Storyboard, sceneId: string): string[] {
  const scene = storyboard.scenes.find((s) => s.id === sceneId);
  if (!scene || typeof document === 'undefined') return [];
  const [w, h] = storyboard.aspectRatio === '9:16' ? [360, 640] : [640, 360];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  const names = new Set<string>();
  for (const t of [0, 0.5, scene.durationSec / 2, scene.durationSec - 0.05]) {
    drawComponents(ctx, components, scene, storyboard.palette, w, h, t).forEach((n) => names.add(n));
  }
  return [...names];
}

/** One model, two tries. Code that throws while drawing counts as a failed try. */
async function designWith(jobId: string, storyboard: Storyboard, sceneId: string, ask: Ask): Promise<ArtComponent[]> {
  let instruction = ask.instruction;
  for (let n = 1; ; n++) {
    try {
      const components = await post(jobId, sceneId, { ...ask, instruction });
      const drawn = ask.component ? components.filter((c) => c.name === ask.component) : components;
      const failed = broken(drawn, storyboard, sceneId);
      if (!failed.length) return components;
      instruction = `${ask.instruction ? `${ask.instruction}. ` : ''}These components threw errors while drawing, avoid that: ${failed.join(', ')}`;
      throw new Error(`Drawing code failed: ${failed.join(', ')}`);
    } catch (err) {
      if (n >= 2) throw err;
    }
  }
}

/** A single scene or component: falls back to the next model if one cannot do it. */
export async function requestSceneDesign(
  jobId: string,
  storyboard: Storyboard,
  sceneId: string,
  instruction?: string,
  onInfo?: (info: DesignInfo) => void,
  component?: string
): Promise<ArtComponent[]> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await designWith(jobId, storyboard, sceneId, { instruction, component, attempt, save: true, onInfo });
    } catch (err) {
      if (attempt >= MODEL_SLOTS - 1) throw err;
    }
  }
}

/**
 * A whole video with one model (the server keeps it on the video's key). If that model cannot
 * finish a scene, every scene is redrawn with the next model so the style stays consistent.
 * Nothing is saved here; the caller saves the result once.
 */
export async function designVideo(
  jobId: string,
  storyboard: Storyboard,
  sceneIds: string[],
  instruction: string | undefined,
  onProgress: (line: string) => void
): Promise<{ art: SceneArt; missing: number }> {
  let best: SceneArt = {};
  const number = (sceneId: string) => storyboard.scenes.findIndex((s) => s.id === sceneId) + 1;

  for (let attempt = 0; attempt < MODEL_SLOTS; attempt++) {
    const last = attempt === MODEL_SLOTS - 1;
    const art: SceneArt = {};
    let next = 0;
    let gaveUp = false;
    let failure = '';
    await Promise.all(
      Array.from({ length: PARALLEL }, async () => {
        while (next < sceneIds.length && !(gaveUp && !last)) {
          const sceneId = sceneIds[next++];
          try {
            let used = '';
            const components = await designWith(jobId, storyboard, sceneId, {
              instruction,
              attempt,
              save: false,
              onInfo: (info) => (used = generationLabel(info)),
            });
            art[sceneId] = { components };
            onProgress(`Scene ${number(sceneId)}: ${used}`);
          } catch (err) {
            gaveUp = true;
            failure = err instanceof Error ? err.message : 'failed';
            onProgress(`Scene ${number(sceneId)}: ${failure}`);
          }
        }
      })
    );
    if (Object.keys(art).length > Object.keys(best).length) best = art;
    if (!gaveUp) return { art, missing: 0 };
    if (!last) onProgress('Redrawing every scene with the next model so they match.');
  }
  const missing = sceneIds.filter((id) => !best[id]);
  // Scenes with no design at all get a built-in one; scenes that already had art keep it.
  const bare = missing.filter((id) => !storyboard.studio?.art?.[id]);
  if (bare.length) {
    const template = randomTemplate();
    for (const id of bare) best[id] = { components: templateComponents(template) };
    onProgress(`${bare.length} scene(s) use the built-in "${template}" template.`);
  }
  return { art: best, missing: missing.length };
}
