import type { Storyboard, StoryboardScene } from '../schemas';
import { resolveAtmosphere, resolveEffectiveTheme } from '../scene-renderer';
import { resolveStylePack } from './settings';

export interface QaIssue {
  id: 'static-hold' | 'repeat-transition' | 'contrast' | 'headline' | 'narration';
  level: 'warn' | 'fail';
  message: string;
}

export interface QaResult {
  sceneId: string;
  score: number;
  status: 'pass' | 'warn' | 'fail';
  issues: QaIssue[];
}

function luminance(hex: string): number {
  const c = [0, 2, 4].map((i) => {
    const v = parseInt(hex.replace('#', '').slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text and background colors as the renderer will actually draw them. */
function textColors(storyboard: Storyboard) {
  const pack = resolveStylePack(storyboard);
  if (pack === 'paper-cut') return { bg: '#243447', text: '#F3F7FC', muted: '#D6E0EA' };
  if (pack === 'cel-boil') return { bg: '#F1E4CC', text: '#2B1E17', muted: '#5C4A3E' };
  if (pack === 'arena-fps') return { bg: '#060B16', text: '#FFFFFF', muted: '#C8D8EC' };
  const layers = (storyboard.studio?.layers || {}) as { titleText?: { color?: string; sublineColor?: string }; background?: { skyMid?: string } };
  const atmosphere = resolveAtmosphere(storyboard);
  const theme = resolveEffectiveTheme(storyboard, atmosphere);
  return {
    bg: (atmosphere === 'night-sea' && layers.background?.skyMid) || theme.bg,
    text: layers.titleText?.color || theme.text,
    muted: layers.titleText?.sublineColor || theme.muted,
  };
}

export function runQa(storyboard: Storyboard): QaResult[] {
  const colors = textColors(storyboard);
  const ratio = Math.min(contrastRatio(colors.text, colors.bg), contrastRatio(colors.muted, colors.bg));
  const animated = resolveStylePack(storyboard) === 'arena-fps';

  return storyboard.scenes.map((scene, i) => {
    const issues: QaIssue[] = [];
    const recipe = storyboard.studio?.recipes?.[scene.id];
    const still = recipe ? recipe === 'locked-editorial' : scene.cameraMove === 'hold';
    if (!animated && still && scene.durationSec > 4) {
      issues.push({ id: 'static-hold', level: 'warn', message: `Camera holds still for ${scene.durationSec}s.` });
    }
    if (i && scene.transition === storyboard.scenes[i - 1].transition) {
      issues.push({ id: 'repeat-transition', level: 'warn', message: `Same "${scene.transition}" transition as the previous scene.` });
    }
    if (ratio < 4.5) {
      issues.push({ id: 'contrast', level: 'fail', message: `Text contrast is ${ratio.toFixed(1)}:1 (needs 4.5:1).` });
    }
    const headline = scene.headline.trim().split(/\s+/).length;
    if (headline > 7) issues.push({ id: 'headline', level: 'warn', message: `Headline has ${headline} words (7 or fewer reads better).` });
    const words = scene.narration.trim().split(/\s+/).filter(Boolean).length;
    if (!words) issues.push({ id: 'narration', level: 'warn', message: 'No narration.' });
    else if (words / scene.durationSec > 2.9) {
      issues.push({ id: 'narration', level: 'fail', message: `Narration runs ${(words / scene.durationSec).toFixed(1)} words/sec (max 2.9).` });
    }
    const score = Math.max(0, 100 - issues.reduce((sum, x) => sum + (x.level === 'fail' ? 30 : 12), 0));
    const status = issues.some((x) => x.level === 'fail') ? 'fail' : issues.length ? 'warn' : 'pass';
    return { sceneId: scene.id, score, status, issues };
  });
}

/** One-click fix for every issue on a scene. */
export function repairScene(storyboard: Storyboard, sceneId: string): Storyboard {
  const index = storyboard.scenes.findIndex((s) => s.id === sceneId);
  if (index < 0) return storyboard;
  const result = runQa(storyboard)[index];
  const scene: StoryboardScene = { ...storyboard.scenes[index] };
  const studio = { ...storyboard.studio };

  for (const issue of result.issues) {
    if (issue.id === 'static-hold') {
      scene.cameraMove = 'push-in';
      studio.recipes = { ...studio.recipes, [scene.id]: 'push-in-reveal' };
    } else if (issue.id === 'repeat-transition') {
      const near = [storyboard.scenes[index - 1]?.transition, storyboard.scenes[index + 1]?.transition];
      scene.transition = (['crossfade', 'slide-left', 'wipe-up', 'iris'] as const).find((t) => !near.includes(t)) ?? 'crossfade';
    } else if (issue.id === 'contrast') {
      studio.layers = { ...studio.layers, titleText: { ...(studio.layers?.titleText as object), color: '#FFFFFF', sublineColor: '#D5E2F0' } };
    } else if (issue.id === 'headline') {
      scene.headline = scene.headline.trim().split(/\s+/).slice(0, 7).join(' ');
    } else if (issue.id === 'narration') {
      const words = scene.narration.trim().split(/\s+/).filter(Boolean);
      if (!words.length) scene.narration = scene.subline || scene.headline;
      else {
        scene.durationSec = Math.min(15, Math.ceil(words.length / 2.6));
        // Still too long at the maximum duration: keep whole sentences that fit.
        const max = Math.floor(scene.durationSec * 2.9);
        if (words.length > max) {
          const cut = words.slice(0, max).join(' ');
          const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
          scene.narration = end > 0 ? cut.slice(0, end + 1) : `${cut}.`;
        }
      }
    }
  }
  return { ...storyboard, studio, scenes: storyboard.scenes.map((s, i) => (i === index ? scene : s)) };
}
