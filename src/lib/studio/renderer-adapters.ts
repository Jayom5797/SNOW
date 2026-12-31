import type { Storyboard } from '../schemas';
import { renderStoryboardFrame } from '../scene-renderer';

/** Seam for alternative render lanes. Only the Snow canvas renderer is implemented. */
export interface RendererAdapter {
  id: 'snow-canvas' | 'hyperframes' | 'blender-3d-asset';
  label: string;
  available: boolean;
  renderFrame?: (ctx: CanvasRenderingContext2D, storyboard: Storyboard, timeSec: number, width: number, height: number) => void;
}

export const RENDERERS: RendererAdapter[] = [
  {
    id: 'snow-canvas',
    label: 'Snow Canvas',
    available: true,
    renderFrame: (ctx, storyboard, currentTimeSec, width, height) =>
      renderStoryboardFrame({ ctx, storyboard, currentTimeSec, width, height }),
  },
  { id: 'hyperframes', label: 'HyperFrames HTML/CSS (not implemented)', available: false },
  { id: 'blender-3d-asset', label: 'Blender 3D assets (not implemented)', available: false },
];
