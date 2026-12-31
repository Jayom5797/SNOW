import fs from 'node:fs';
import { getEnv } from './env';
import {
  getSnowProductionById,
  getSnowStyleById,
  loadSnowGuide,
  paletteFromSnowStyle,
  selectCandidateSkillsForPrompt,
} from './snow-catalog';
import {
  type PlanRequest,
  type Storyboard,
  type StoryboardScene,
  StoryboardSchema,
} from './schemas';
import { AllKeysSpentError, withGemini } from './gemini-keys';
import { designModels, requestTimeoutMs, thinkingLevelFor } from './gemini-limits';
import { loadPlanGuides, planSkillsWithNova } from './skill-planner';
import { safeId } from './utils';

const RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    projectTitle: { type: 'string' },
    summary: { type: 'string' },
    selectedType: { type: 'string' },
    selectedTypeReason: { type: 'string' },
    selectedThemeId: { type: 'string' },
    selectedThemeTitle: { type: 'string' },
    selectedThemeReason: { type: 'string' },
    selectedLook: { type: 'string', enum: ['calm', 'lively', 'punchy'] },
    selectedProductionSkillIds: {
      type: 'array',
      items: { type: 'string' },
    },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          kicker: { type: 'string' },
          durationSec: { type: 'number' },
          layout: {
            type: 'string',
            enum: [
              'title-card',
              'key-points',
              'diagram-flow',
              'comparison',
              'code-focus',
              'quote-stat',
              'image-showcase',
              'closing-cta',
            ],
          },
          headline: { type: 'string' },
          subline: { type: 'string' },
          narration: { type: 'string' },
          bullets: { type: 'array', items: { type: 'string' } },
          codeSnippet: { type: 'string' },
          codeHighlightLine: { type: 'number' },
          comparisonLeft: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              points: { type: 'array', items: { type: 'string' } },
            },
            required: ['label', 'points'],
          },
          comparisonRight: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              points: { type: 'array', items: { type: 'string' } },
            },
            required: ['label', 'points'],
          },
          statValue: { type: 'string' },
          statLabel: { type: 'string' },
          diagramNodes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                label: { type: 'string' },
                sublabel: { type: 'string' },
                kind: {
                  type: 'string',
                  enum: ['source', 'process', 'store', 'output', 'highlight'],
                },
              },
              required: ['id', 'label'],
            },
          },
          diagramEdges: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                from: { type: 'string' },
                to: { type: 'string' },
                label: { type: 'string' },
              },
              required: ['from', 'to'],
            },
          },
          imageResourceId: { type: 'string' },
          cameraMove: {
            type: 'string',
            enum: ['push-in', 'pan-left', 'pan-right', 'hold', 'zoom-out'],
          },
          transition: {
            type: 'string',
            enum: ['crossfade', 'slide-left', 'wipe-up', 'iris', 'cut'],
          },
          visualPrompt: { type: 'string' },
          snowCueAction: { type: 'string' },
        },
        required: [
          'title',
          'kicker',
          'durationSec',
          'layout',
          'headline',
          'subline',
          'narration',
          'cameraMove',
          'transition',
          'visualPrompt',
          'snowCueAction',
        ],
      },
    },
  },
  required: [
    'projectTitle',
    'summary',
    'selectedType',
    'selectedTypeReason',
    'selectedThemeId',
    'selectedThemeTitle',
    'selectedThemeReason',
    'selectedLook',
    'selectedProductionSkillIds',
    'scenes',
  ],
};

function rescaleSceneDurations(
  scenes: StoryboardScene[],
  targetTotalSec: number
): StoryboardScene[] {
  const clampedTarget = Math.max(30, Math.min(90, Math.round(targetTotalSec)));
  const rawTotal = scenes.reduce((acc, s) => acc + Math.max(4, s.durationSec), 0) || 1;
  const scaled = scenes.map((s) =>
    Math.max(5, Math.min(15, Math.round((Math.max(4, s.durationSec) / rawTotal) * clampedTarget)))
  );

  let diff = clampedTarget - scaled.reduce((a, b) => a + b, 0);
  let cursor = 0;
  let guard = 0;
  while (diff !== 0 && guard < 200) {
    const idx = cursor % scaled.length;
    if (diff > 0 && scaled[idx] < 15) {
      scaled[idx] += 1;
      diff -= 1;
    } else if (diff < 0 && scaled[idx] > 5) {
      scaled[idx] -= 1;
      diff += 1;
    }
    cursor += 1;
    guard += 1;
  }

  return scenes.map((s, i) => ({
    ...s,
    id: s.id || safeId('scene'),
    index: i,
    durationSec: scaled[i],
  }));
}

function buildInstructionPrompt(
  req: PlanRequest,
  candidateStyles: ReturnType<typeof selectCandidateSkillsForPrompt>['styles'],
  candidateProd: ReturnType<typeof selectCandidateSkillsForPrompt>['production'],
  guides: string,
  plannerPlan: string
): string {
  const targetScenes =
    req.durationSec <= 35 ? 4 : req.durationSec <= 55 ? 5 : req.durationSec <= 75 ? 6 : 7;

  const styleList = candidateStyles
    .map(
      (s) =>
        `- ${s.id} | "${s.title}" | collection=${s.collection} | look=${s.look} | technique=${s.technique} | direction: ${s.direction}`
    )
    .join('\n');

  const prodList = candidateProd
    .map(
      (p) =>
        `- ${p.id} | "${p.title}" | ${p.category} (${p.kind}) | brief: ${p.brief}`
    )
    .join('\n');

  const resourceSummary = req.resources
    .map((r) => {
      const preview = r.textPreview ? `\n  content excerpt: ${r.textPreview.slice(0, 1200)}` : '';
      return `- [${r.kind}] id=${r.id} name="${r.name}"${preview}`;
    })
    .join('\n');

  return `You are Snow Studio's video director. Create a cohesive, high-craft ${req.durationSec}-second motion-graphics video storyboard in JSON.

USER PROMPT:
${req.prompt}

${req.pastedContext ? `ADDITIONAL USER CONTEXT:\n${req.pastedContext.slice(0, 4000)}\n` : ''}
UPLOADED RESOURCES:
${resourceSummary || '(none uploaded)'}

USER PREFERENCES:
- Target Total Duration: ${req.durationSec} seconds (MUST be 30 to 90s; produce ${targetScenes} scenes whose durationSec sum to ${req.durationSec}, each between 5 and 15 seconds)
- Aspect Ratio: ${req.aspectRatio}
- Video Type: ${req.videoType === 'auto' ? 'AUTO (pick the best type: explainer, product-launch, architecture-walkthrough, data-story, news-brief, or visual-narrative)' : req.videoType}
- Visual Theme (Snow Style ID): ${req.themeId === 'auto' ? 'AUTO (pick the SINGLE best style ID from the candidate list below)' : req.themeId}

${plannerPlan ? `PLAN FROM THE PLANNER (follow it unless it conflicts with the rules below):\n${plannerPlan}\n` : ''}
${guides ? `SELECTED SKILL GUIDES (apply their visual design and motion direction):\n${guides}\n` : ''}
CANDIDATE SNOW VISUAL STYLES (choose one exact id):
${styleList}

CANDIDATE SNOW PRODUCTION SKILLS (choose 2 to 4 exact ids):
${prodList}

STORYBOARD DESIGN RULES (COMPONENT & MOTION FIRST):
1. Prioritize visual components and motion over heavy text: keep headlines 2 to 5 words, sublines under 10 words, bullet labels 3 to 5 words, and diagram node labels 2 to 3 words.
2. Never invent fake statistics or testimonials. Only use numbers from the user prompt or resources.
3. Include at least one "diagram-flow" scene with 3 to 4 crisp diagramNodes and short 1 to 2 word diagramEdges (so labels render cleanly in motion pills).
4. Include a "comparison" scene with short punchy comparisonLeft/comparisonRight labels (rendered as animated versus power meters) whenever contrasting ideas, factions, states, or approaches.
5. Include a "code-focus" scene only if the prompt or resources contain code or technical config.
6. Include an "image-showcase" scene using imageResourceId if the user uploaded an image resource.
7. Scene 1 must use "title-card" and the final scene must use "closing-cta".
8. Keep narration natural, crisp, and speakable within each scene's duration (~2.1 words per second).
9. Return strict JSON matching the schema only.`;
}

function buildFallbackStoryboard(
  req: PlanRequest,
  reason: 'no-key' | 'quota' | 'busy' = 'no-key'
): Storyboard {
  const { styles, production } = selectCandidateSkillsForPrompt(
    req.prompt,
    req.videoType,
    req.themeId
  );
  const chosenStyle =
    (req.themeId !== 'auto' ? getSnowStyleById(req.themeId) : null) ?? styles[0];
  const palette = paletteFromSnowStyle(chosenStyle ?? null);

  const imageRes = req.resources.find((r) => r.kind === 'image');
  const codeRes = req.resources.find((r) => r.kind === 'code' || r.kind === 'json');

  const inferredType =
    req.videoType !== 'auto'
      ? req.videoType
      : /api|arch|system|code|repo|server|pipeline|db|database/i.test(req.prompt)
        ? 'architecture-walkthrough'
        : /launch|product|feature|app|release/i.test(req.prompt)
          ? 'product-launch'
          : /data|report|metric|growth|chart/i.test(req.prompt)
            ? 'data-story'
            : 'explainer';

  const cleanTopic = req.prompt.trim().replace(/\s+/g, ' ');
  const shortTitle =
    cleanTopic.split(' ').slice(0, 5).join(' ').replace(/[.,;:]+$/, '') || 'Visual Story';

  const rawScenes: StoryboardScene[] = [
    {
      id: safeId('scene'),
      index: 0,
      title: 'Opening Frame',
      kicker: '01 / INTRO',
      durationSec: 8,
      layout: 'title-card',
      headline: shortTitle,
      subline: 'A focused visual briefing built from your prompt and resources.',
      narration: `Here is a quick walkthrough of ${shortTitle}, structured step by step for clarity.`,
      cameraMove: 'push-in',
      transition: 'crossfade',
      visualPrompt: `Minimal editorial title card introducing ${shortTitle} with ${chosenStyle?.title ?? 'clean motion'}.`,
      snowCueAction: chosenStyle?.cues[0]?.action ?? 'Seat title inside safe margin.',
    },
    {
      id: safeId('scene'),
      index: 1,
      title: 'Core Context',
      kicker: '02 / OVERVIEW',
      durationSec: 10,
      layout: 'key-points',
      headline: 'What matters most',
      subline: cleanTopic.slice(0, 96),
      narration:
        'Start by grounding the core objective so every detail that follows connects cleanly to the outcome.',
      bullets: [
        req.resources.length > 0
          ? `Built directly from ${req.resources.length} uploaded resource${req.resources.length > 1 ? 's' : ''}`
          : 'Structured from your creative brief',
        `Visual direction: ${chosenStyle?.title ?? 'Studio Motion'}`,
        'Consistent pacing across each chapter',
      ],
      cameraMove: 'pan-right',
      transition: 'slide-left',
      visualPrompt: 'Editorial key points panel sliding in sequentially.',
      snowCueAction: chosenStyle?.cues[1]?.action ?? 'Reveal supporting elements in reading order.',
    },
    {
      id: safeId('scene'),
      index: 2,
      title: 'System Flow',
      kicker: '03 / FLOW',
      durationSec: 11,
      layout: 'diagram-flow',
      headline: 'How the pieces connect',
      subline: 'From raw input and context to a clear, reviewable result.',
      narration:
        'Each stage hands off clean context to the next, moving from source inputs through processing into the finished output.',
      diagramNodes: [
        { id: 'in', label: 'Inputs', sublabel: 'Prompt & files', kind: 'source' },
        { id: 'dir', label: 'Direct', sublabel: 'Snow style match', kind: 'process' },
        { id: 'syn', label: 'Compose', sublabel: 'Timed scenes', kind: 'store' },
        { id: 'out', label: 'Output', sublabel: 'Exported MP4', kind: 'output' },
      ],
      diagramEdges: [
        { from: 'in', to: 'dir', label: 'context' },
        { from: 'dir', to: 'syn', label: 'cues' },
        { from: 'syn', to: 'out', label: 'render' },
      ],
      cameraMove: 'hold',
      transition: 'wipe-up',
      visualPrompt: 'Clean editorial SVG diagram revealing connected nodes left to right.',
      snowCueAction: 'Trace connecting edges before holding the resolved diagram.',
    },
    codeRes
      ? {
          id: safeId('scene'),
          index: 3,
          title: 'Source Detail',
          kicker: '04 / SOURCE',
          durationSec: 9,
          layout: 'code-focus',
          headline: codeRes.name,
          subline: 'Focused excerpt highlighted directly from your uploaded resource.',
          narration: `Looking closer at ${codeRes.name}, the highlighted line drives the main behavior.`,
          codeSnippet: (codeRes.textPreview ?? '// Uploaded source excerpt').slice(0, 340),
          codeHighlightLine: 1,
          cameraMove: 'push-in',
          transition: 'crossfade',
          visualPrompt: 'Clean syntax panel with one moving highlight bar.',
          snowCueAction: 'Move a single highlight onto the referenced line.',
        }
      : imageRes
        ? {
            id: safeId('scene'),
            index: 3,
            title: 'Visual Evidence',
            kicker: '04 / VISUAL',
            durationSec: 9,
            layout: 'image-showcase',
            headline: imageRes.name,
            subline: 'Uploaded visual framed with a gentle camera push.',
            narration: `Here is ${imageRes.name}, framed cleanly so key details stay readable.`,
            imageResourceId: imageRes.id,
            cameraMove: 'push-in',
            transition: 'crossfade',
            visualPrompt: 'Framed image showcase with slow push-in.',
            snowCueAction: 'Hold the resolved capture inside camera margins.',
          }
        : {
            id: safeId('scene'),
            index: 3,
            title: 'Key Contrast',
            kicker: '04 / CONTRAST',
            durationSec: 9,
            layout: 'comparison',
            headline: 'Before vs. after focus',
            subline: 'Why structure turns scattered notes into clear storytelling.',
            narration:
              'Instead of raw notes competing for attention, each beat isolates one clear idea.',
            comparisonLeft: {
              label: 'Raw Input',
              points: ['Unordered notes', 'Dense blocks of text', 'No visual pacing'],
            },
            comparisonRight: {
              label: 'Directed Cut',
              points: ['Clear scene beats', 'Consistent palette', 'Timed narration'],
            },
            cameraMove: 'pan-left',
            transition: 'slide-left',
            visualPrompt: 'Split screen editorial comparison resolving left to right.',
            snowCueAction: 'Compare both states along a shared baseline.',
          },
    {
      id: safeId('scene'),
      index: 4,
      title: 'Closing Frame',
      kicker: '05 / SUMMARY',
      durationSec: 7,
      layout: 'closing-cta',
      headline: 'Ready to refine or export',
      subline: 'Edit any scene, then export your video.',
      narration: 'That wraps this preview. Refine any scene, then export when you are ready.',
      cameraMove: 'zoom-out',
      transition: 'iris',
      visualPrompt: 'Calm closing slate holding the main takeaway.',
      snowCueAction: chosenStyle?.cues[3]?.action ?? 'Hold final frame for reading.',
    },
  ];

  const scenes = rescaleSceneDurations(rawScenes, req.durationSec);

  return {
    projectTitle: shortTitle,
    summary: `Template storyboard built without Gemini because ${
      reason === 'quota'
        ? 'the Gemini quota is used up'
        : reason === 'busy'
          ? 'Gemini is busy'
          : 'GEMINI_API_KEY is not set'
    }. Theme: ${chosenStyle?.title ?? 'Studio Default'}.`,
    selectedType: inferredType,
    selectedTypeReason:
      req.videoType === 'auto'
        ? 'Matched automatically from keywords in your prompt.'
        : 'Selected by you.',
    selectedThemeId: chosenStyle?.id ?? 'snow-aurora',
    selectedThemeTitle: chosenStyle?.title ?? 'Aurora Glass',
    selectedThemeReason:
      req.themeId === 'auto'
        ? 'Matched from the local Snow style catalog.'
        : 'Selected by you.',
    selectedLook: chosenStyle?.look ?? 'lively',
    selectedProductionSkillIds: production.slice(0, 3).map((p) => p.id),
    totalDurationSec: req.durationSec,
    aspectRatio: req.aspectRatio,
    palette,
    scenes,
  };
}


export interface Generator {
  model: string;
  modelIndex: number;
  keyNumber: number;
}

function applyApproved(template: Storyboard, req: PlanRequest): Storyboard {
  const approved = req.direction;
  if (!approved) return template;
  const outline = approved.outline.length >= 2 ? approved.outline : null;
  const scenes = outline
    ? rescaleSceneDurations(
        outline.map((o, i) => ({
          id: safeId('scene'),
          index: i,
          title: o.title,
          kicker: `${String(i + 1).padStart(2, '0')} / ${i === 0 ? 'INTRO' : i === outline.length - 1 ? 'FINALE' : 'BEAT'}`,
          durationSec: 8,
          layout: i === 0 ? 'title-card' : i === outline.length - 1 ? 'closing-cta' : 'key-points',
          headline: o.title,
          subline: o.idea.slice(0, 90),
          narration: o.idea || o.title,
          cameraMove: (['push-in', 'pan-right', 'zoom-out', 'pan-left'] as const)[i % 4],
          transition: (['crossfade', 'slide-left', 'wipe-up', 'iris'] as const)[i % 4],
          visualPrompt: o.idea,
          snowCueAction: 'Reveal in reading order.',
        })),
        req.durationSec
      )
    : template.scenes;
  return { ...template, scenes, palette: approved.palette, projectTitle: approved.title || template.projectTitle };
}

export async function generateStoryboardWithGemini(
  request: PlanRequest
): Promise<{ storyboard: Storyboard; usedFallbackPlanner: boolean; notice?: string; generator?: Generator }> {
  const env = getEnv();

  const deadline = Date.now() + requestTimeoutMs();

  // Step 1: Nova picks the skills. Its style then drives the palette and the prompt.
  const approved = request.direction;
  const plan = approved
    ? {
        styleId: approved.themeId,
        productionIds: approved.productionIds,
        reason: approved.reason || 'Approved by you.',
        plan: [
          `Title: ${approved.title}`,
          `Tone: ${approved.tone}. Audience: ${approved.audience}.`,
          `Use exactly these ${approved.outline.length} scenes in order:`,
          ...approved.outline.map((o, i) => `${i + 1}. ${o.title}: ${o.idea}`),
        ].join('\n'),
      }
    : await planSkillsWithNova(request);
  const req = plan ? { ...request, themeId: plan.styleId } : request;
  if (!env.hasApiKey) {
    return {
      storyboard: buildFallbackStoryboard(req),
      usedFallbackPlanner: true,
      notice:
        'Preview mode: GEMINI_API_KEY is empty in video-studio/.env.local. Showing a local Snow storyboard so you can explore the full player and MP4 exporter right away.',
    };
  }

  const candidates = selectCandidateSkillsForPrompt(req.prompt, req.videoType, req.themeId);
  const styles = plan ? [getSnowStyleById(plan.styleId)!] : candidates.styles;
  const planned = (plan?.productionIds ?? []).flatMap((id) => getSnowProductionById(id) ?? []);
  const production = planned.length ? planned : candidates.production;

  // Step 2: Gemini writes the storyboard from the full guides of the picked skills.
  const guides = plan
    ? await loadPlanGuides(plan)
    : request.themeId !== 'auto'
      ? ((await loadSnowGuide('style', request.themeId)) ?? '')
      : '';
  const instructionText = buildInstructionPrompt(
    req,
    styles,
    production,
    guides,
    plan?.plan ?? ''
  );

  // Instruction text plus small uploaded images/PDFs inline.
  const contents: Array<Record<string, unknown>> = [{ text: instructionText }];
  for (const res of req.resources.slice(0, 4)) {
    if (
      (res.kind === 'image' || res.kind === 'pdf') &&
      res.storedPath &&
      fs.existsSync(res.storedPath) &&
      res.size < 4 * 1024 * 1024
    ) {
      contents.push({
        inlineData: {
          mimeType: res.mimeType,
          data: fs.readFileSync(res.storedPath).toString('base64'),
        },
      });
    }
  }

  // The preferred model is often overloaded or out of free quota, so try the others in turn.
  const models = designModels();
  let jsonText = '';
  let reason: 'quota' | 'busy' = 'busy';
  let generator: Generator | undefined;
  const spent: AllKeysSpentError[] = [];
  for (const [i, model] of models.entries()) {
    // One request gets all the time. Another model is asked only if this one refuses quickly.
    const remaining = deadline - Date.now();
    if (remaining < 15_000) break;
    const timeout = remaining;
    try {
      let keyNumber = 0;
      const resp = await withGemini(
        model,
        (ai) =>
          ai.models.generateContent({
            model,
            contents,
            config: {
              responseMimeType: 'application/json',
              responseJsonSchema: RESPONSE_JSON_SCHEMA,
              thinkingConfig: { thinkingLevel: thinkingLevelFor(model) as never },
              abortSignal: AbortSignal.timeout(timeout),
            },
          }),
        undefined,
        { retries: 0, onKey: (n) => (keyNumber = n) }
      );
      jsonText = resp.text ?? '';
      if (jsonText) {
        generator = { model, modelIndex: i, keyNumber };
        break;
      }
    } catch (err) {
      const { status, name } = err as { status?: number; name?: string };
      if (err instanceof AllKeysSpentError) spent.push(err);
      if (status === 429) reason = 'quota';
      else if (status !== 500 && status !== 503 && status !== 504 && status !== 404 && name !== 'AbortError' && name !== 'TimeoutError') throw err;
      console.error(`Storyboard model ${model} unavailable (${status ?? name}).`);
    }
  }
  // Every key is out of quota for every model: say so instead of returning a template.
  if (!jsonText && spent.length === models.length) {
    throw spent.reduce((a, b) => (a.earliest < b.earliest ? a : b));
  }
  if (!jsonText) {
    const template = applyApproved(buildFallbackStoryboard(req, reason), req);
    if (plan) {
      template.selectedThemeReason = plan.reason;
      if (plan.productionIds.length) template.selectedProductionSkillIds = plan.productionIds;
    }
    return {
      storyboard: template,
      usedFallbackPlanner: true,
      notice:
        reason === 'quota'
          ? 'Gemini quota is used up, so this is a template storyboard. Try again after the quota resets.'
          : 'Gemini is busy right now, so this is a template storyboard. Try again in a few minutes.',
    };
  }

  const cleaned = jsonText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const parsedRaw = JSON.parse(cleaned) as Record<string, unknown>;
  const chosenThemeId =
    req.themeId !== 'auto'
      ? req.themeId
      : String(parsedRaw.selectedThemeId || styles[0]?.id || 'snow-aurora');

  const snowStyle = getSnowStyleById(chosenThemeId) ?? styles[0] ?? null;
  const palette = paletteFromSnowStyle(snowStyle);

  const rawScenes = Array.isArray(parsedRaw.scenes) ? parsedRaw.scenes : [];
  const normalizedScenes = rescaleSceneDurations(
    rawScenes.map((s: Record<string, unknown>, idx: number) => {
      const hasDiagram = Array.isArray(s.diagramNodes) && s.diagramNodes.length >= 2;
      const inferredLayout: StoryboardScene['layout'] =
        (s.layout as StoryboardScene['layout']) ||
        (idx === 0
          ? 'title-card'
          : idx === rawScenes.length - 1
            ? 'closing-cta'
            : hasDiagram
              ? 'diagram-flow'
              : s.comparisonLeft && s.comparisonRight
                ? 'comparison'
                : s.codeSnippet
                  ? 'code-focus'
                  : 'key-points');
      const inferredHeadline = String(s.headline || s.title || `Beat ${idx + 1}`);
      const inferredTitle = String(s.title || inferredHeadline);
      const inferredKicker = String(
        s.kicker ||
          `${String(idx + 1).padStart(2, '0')} / ${idx === 0 ? 'INTRO' : idx === rawScenes.length - 1 ? 'FINALE' : hasDiagram ? 'FLOW' : 'BEAT'}`
      );
      const defaultTransitions: StoryboardScene['transition'][] = [
        'crossfade',
        'slide-left',
        'wipe-up',
        'slide-left',
        'iris',
      ];
      const defaultMoves: StoryboardScene['cameraMove'][] = [
        'push-in',
        'pan-right',
        'hold',
        'pan-left',
        'zoom-out',
      ];

      return {
        id: safeId('scene'),
        index: idx,
        title: inferredTitle,
        kicker: inferredKicker,
        durationSec: Number(s.durationSec) || 10,
        layout: inferredLayout,
        headline: inferredHeadline,
        subline: String(s.subline || ''),
        narration: String(s.narration || ''),
        bullets: Array.isArray(s.bullets) ? s.bullets.slice(0, 4).map(String) : undefined,
        codeSnippet: s.codeSnippet ? String(s.codeSnippet) : undefined,
        codeHighlightLine:
          typeof s.codeHighlightLine === 'number' ? s.codeHighlightLine : undefined,
        comparisonLeft: s.comparisonLeft as StoryboardScene['comparisonLeft'],
        comparisonRight: s.comparisonRight as StoryboardScene['comparisonRight'],
        statValue: s.statValue ? String(s.statValue) : undefined,
        statLabel: s.statLabel ? String(s.statLabel) : undefined,
        diagramNodes: Array.isArray(s.diagramNodes)
          ? (s.diagramNodes as StoryboardScene['diagramNodes'])?.slice(0, 6)
          : undefined,
        diagramEdges: Array.isArray(s.diagramEdges)
          ? (s.diagramEdges as StoryboardScene['diagramEdges'])?.slice(0, 8)
          : undefined,
        imageResourceId: s.imageResourceId ? String(s.imageResourceId) : undefined,
        cameraMove:
          (s.cameraMove as StoryboardScene['cameraMove']) ||
          defaultMoves[idx % defaultMoves.length],
        transition:
          (s.transition as StoryboardScene['transition']) ||
          defaultTransitions[idx % defaultTransitions.length],
        visualPrompt: String(s.visualPrompt || ''),
        snowCueAction: String(
          s.snowCueAction || snowStyle?.cues[Math.min(idx, 3)]?.action || 'Hold clearly.'
        ),
      };
    }),
    req.durationSec
  );

  const storyboard = StoryboardSchema.parse({
    projectTitle: String(
      parsedRaw.projectTitle || normalizedScenes[0]?.headline || 'Snow Studio Video'
    ),
    summary: String(parsedRaw.summary || ''),
    selectedType: String(parsedRaw.selectedType || req.videoType || 'explainer'),
    selectedTypeReason: String(
      parsedRaw.selectedTypeReason || 'Selected based on prompt content.'
    ),
    selectedThemeId: snowStyle?.id ?? chosenThemeId,
    selectedThemeTitle: snowStyle?.title ?? String(parsedRaw.selectedThemeTitle || 'Aurora Glass'),
    selectedThemeReason:
      plan?.reason ||
      String(parsedRaw.selectedThemeReason || 'Matched from the Snow style library.'),
    selectedLook: (parsedRaw.selectedLook as Storyboard['selectedLook']) || snowStyle?.look || 'lively',
    selectedProductionSkillIds: planned.length
      ? planned.map((p) => p.id)
      : Array.isArray(parsedRaw.selectedProductionSkillIds)
      ? parsedRaw.selectedProductionSkillIds.slice(0, 5).map(String)
      : production.slice(0, 3).map((p) => p.id),
    totalDurationSec: req.durationSec,
    aspectRatio: req.aspectRatio,
    palette,
    scenes: normalizedScenes,
  });

  // Colors and title chosen on the review step win over the model's own.
  const reviewed = approved
    ? { ...storyboard, palette: approved.palette, projectTitle: approved.title || storyboard.projectTitle }
    : storyboard;
  return { storyboard: reviewed, usedFallbackPlanner: false, generator };
}
