import type { RenderEngine, Resolution } from './schemas';

const OMNI_RATE_PER_SEC: Record<Resolution, number> = {
  '360p': 0.023,
  '720p': 0.07,
  '1080p': 0.104,
};

export interface CostEstimate {
  engineLabel: string;
  tierLabel: string;
  totalUsd: number;
  ratePerSecLabel: string;
  sceneCount: number;
  clipLengthRange: string;
}

export function estimateGenerationCost(
  durationSec: number,
  renderEngine: RenderEngine,
  resolution: Resolution
): CostEstimate {
  if (renderEngine === 'free-motion') {
    const sceneCount = Math.max(3, Math.ceil(durationSec / 11));
    return {
      engineLabel: 'Free Studio Renderer (Snow Motion + FFmpeg)',
      tierLabel: 'Free Tier ($0.00)',
      totalUsd: 0,
      ratePerSecLabel: '$0.00 / sec',
      sceneCount,
      clipLengthRange: `${Math.round(durationSec / sceneCount)}s avg`,
    };
  }

  const rate = OMNI_RATE_PER_SEC[resolution];
  const sceneCount = Math.max(2, Math.ceil(durationSec / 15));
  return {
    engineLabel: 'Gemini Omni 1.2 Flash (Interactions API)',
    tierLabel: 'Paid Tier Required',
    totalUsd: Number((durationSec * rate).toFixed(2)),
    ratePerSecLabel: `$${rate.toFixed(3)} / sec (${resolution})`,
    sceneCount,
    clipLengthRange: '10s to 15s clips',
  };
}
