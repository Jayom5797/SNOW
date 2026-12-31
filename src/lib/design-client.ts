import type { Storyboard } from './schemas';
import { drawComponents, type ArtComponent } from './studio/scene-art';

export interface DesignInfo {
  model: string;
  modelIndex: number;
  keyNumber: number;
}

async function post(
  jobId: string,
  sceneId: string,
  instruction?: string,
  onInfo?: (info: DesignInfo) => void,
  component?: string
): Promise<ArtComponent[]> {
  const res = await fetch(`/api/jobs/${jobId}/design`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sceneId, instruction, component }),
  });
  const data = await res.json().catch(() => ({ error: 'The request was cut off. Try again.' }));
  if (!res.ok || data.error) throw new Error(data.error || 'Scene design failed.');
  onInfo?.(data as DesignInfo);
  return data.components as ArtComponent[];
}

/** Draws a few frames off screen and returns the names of components that throw. */
function broken(components: ArtComponent[], storyboard: Storyboard, sceneId: string): string[] {
  const scene = storyboard.scenes.find((s) => s.id === sceneId);
  const [w, h] = storyboard.aspectRatio === '9:16' ? [360, 640] : [640, 360];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx || !scene) return [];
  const names = new Set<string>();
  for (const t of [0, 0.5, scene.durationSec / 2, scene.durationSec - 0.05]) {
    drawComponents(ctx, components, scene, storyboard.palette, w, h, t).forEach((n) => names.add(n));
  }
  return [...names];
}

export async function requestSceneDesign(
  jobId: string,
  storyboard: Storyboard,
  sceneId: string,
  instruction?: string,
  onInfo?: (info: DesignInfo) => void,
  component?: string
): Promise<ArtComponent[]> {
  // Busy models often succeed on a second try.
  const components = await post(jobId, sceneId, instruction, onInfo, component).catch(() => post(jobId, sceneId, instruction, onInfo, component));
  const failed = broken(component ? components.filter((c) => c.name === component) : components, storyboard, sceneId);
  if (!failed.length) return components;
  // One repair pass: the server now holds these components as the current ones.
  const repaired = await post(
    jobId,
    sceneId,
    `${instruction ? `${instruction}. ` : ''}These components threw errors while drawing, rewrite them: ${failed.join(', ')}`,
    onInfo,
    component
  );
  return repaired;
}
