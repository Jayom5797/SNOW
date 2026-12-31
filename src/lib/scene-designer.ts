/** Asks an AI model to write the drawing components for one scene, guided by its SKILL.md files. */
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { getEnv } from './env';
import { AllKeysSpentError, withGemini } from './gemini-keys';
import { textModels } from './gemini-limits';
import type { Storyboard } from './schemas';
import { loadSnowGuide } from './snow-catalog';
import { compileDraw } from './studio/sandbox';
import type { ArtComponent } from './studio/scene-art';

const RULES = `You are a senior motion-graphics artist. Write the Canvas 2D drawing code for ONE video scene.

Return ONLY JSON: {"components":[{"name":"PascalCaseName","code":"..."}]}

COMPONENTS
- 5 to 8 components, under 190 lines of code in total. Every distinct object the viewer would want to move or resize on its own (a laptop, a person, a bee, a chart, the title) is its OWN component. Drawn in array order: first the full-frame background, then scenery, then the main subject, then text.
- Name each one after what it draws for THIS topic (for example Honeycomb, WorkerBee, FlowerMeadow, Title). Never generic names like Layer1.
- Draw the actual subject of the scene with real shapes: people, objects, creatures, places, charts. Rich and specific, with depth, gradients, light and continuous motion. No plain boxes of text as the main visual.

CODE FORMAT
- "code" is the BODY of function(ctx, s). Plain JavaScript statements. You may declare helper functions inside it.
- ctx is a Canvas 2D context (paths, fills, strokes, gradients, transforms, shadows). Always ctx.save()/ctx.restore() around transforms.
- s has: w, h (frame size in px), t (seconds since scene start), d (scene length), p (0..1), headline, subline, kicker, bullets[], stat, statLabel, nodes[{label,sublabel}], left{label,points}, right{label,points}, palette{bg,surface,text,muted,accent,accentAlt}.
- Helpers: s.clamp(v), s.lerp(a,b,t), s.easeOut(t), s.easeInOut(t), s.spring(t), s.rand(seed) for stable randomness.
- ALL text must be drawn with s.text(string, x, y, {size, maxWidth, maxLines, align, color, weight, alpha}); it wraps to fit and returns its height. Use s.headline, s.subline, s.bullets etc. so edits to the text show up. Never hard-code the headline.
- Sizes and positions must be relative to s.w and s.h. Keep text inside a 6% margin and keep the bottom 18% free of text (captions go there).
- Artwork must never cover text: give text its own area of the frame and keep shapes out of it.
- Animate with s.t. Elements enter in the first second and keep moving afterwards.

NOT AVAILABLE (the code is rejected if used): window, document, images, fetch, timers, Date, Math.random (use s.rand), new, this, class, async, regex, try, throw, Array(), Object, JSON, String(), Number().`;

export class DesignError extends Error {}

/**
 * Rejects code outside the sandbox subset. The server only parses it and never runs it;
 * the browser does the trial run and asks for a repair if it throws.
 */
function validate(components: ArtComponent[]) {
  for (const component of components) {
    try {
      compileDraw(component.code);
    } catch (err) {
      throw new DesignError(`${component.name}: ${err instanceof Error ? err.message : 'invalid'}`);
    }
  }
}

function parseComponents(raw: string): ArtComponent[] {
  const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
  let parsed: { components?: Array<{ name?: unknown; code?: unknown }> };
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new DesignError('The reply was not valid JSON.');
  }
  const components = (parsed.components || [])
    .slice(0, 8)
    .map((c) => ({ name: String(c.name || 'Component').replace(/[^A-Za-z0-9]/g, '').slice(0, 30), code: String(c.code || '') }))
    .filter((c) => c.code);
  if (!components.length) throw new DesignError('No components were returned.');
  return components;
}

async function askGemini(model: string, prompt: string, timeout: number, onKey: (n: number) => void): Promise<string> {
  const resp = await withGemini(
    model,
    (ai) =>
      ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          // Long reasoning does not fit the request limit.
          thinkingConfig: { thinkingLevel: 'LOW' as never },
          abortSignal: AbortSignal.timeout(timeout),
        },
      }),
    undefined,
    { retries: 1, deadline: Date.now() + timeout, onKey }
  );
  return resp.text ?? '';
}

async function askBedrock(model: string, prompt: string, timeout: number): Promise<string> {
  const client = new BedrockRuntimeClient({ region: process.env.BEDROCK_REGION?.trim() || 'us-east-1' });
  const resp = await client.send(
    new ConverseCommand({
      modelId: model,
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: 9000, temperature: 0.4 },
    }),
    { abortSignal: AbortSignal.timeout(timeout) }
  );
  return resp.output?.message?.content?.map((c) => c.text || '').join('') ?? '';
}

export async function designScene(options: {
  storyboard: Storyboard;
  sceneIndex: number;
  prompt: string;
  instruction?: string;
  current?: ArtComponent[];
  /** Rewrite only this component. */
  only?: string;
}): Promise<{ components: ArtComponent[]; model: string; modelIndex: number; keyNumber: number }> {
  const { storyboard, sceneIndex, instruction, current, only } = options;
  const scene = storyboard.scenes[sceneIndex];
  const deadline = Date.now() + 52_000;

  const guides = (
    await Promise.all(
      [
        { type: 'style' as const, id: storyboard.selectedThemeId },
        ...storyboard.selectedProductionSkillIds.slice(0, 3).map((id) => ({ type: 'production' as const, id })),
      ].map(async ({ type, id }) => {
        const md = await loadSnowGuide(type, id);
        return md ? `--- SKILL ${id} ---\n${md.slice(0, 3500)}` : '';
      })
    )
  )
    .filter(Boolean)
    .join('\n\n');

  const request = `${RULES}

SKILL GUIDES (follow their visual design and motion direction):
${guides || '(none)'}

VIDEO: ${storyboard.projectTitle} — ${options.prompt.slice(0, 1200)}
PALETTE: ${JSON.stringify(storyboard.palette)}
FRAME: ${storyboard.aspectRatio}
All scenes (keep one consistent art style): ${storyboard.scenes.map((s, i) => `${i + 1}. ${s.headline}`).join(' | ')}

THIS SCENE (${sceneIndex + 1} of ${storyboard.scenes.length}, ${scene.durationSec}s):
${JSON.stringify({ layout: scene.layout, headline: scene.headline, subline: scene.subline, bullets: scene.bullets, stat: scene.statValue, nodes: scene.diagramNodes, narration: scene.narration, visualIdea: scene.visualPrompt })}
${current?.length && instruction ? `\nCURRENT COMPONENTS (change them as the user asks, keep what they did not mention):\n${JSON.stringify(current)}` : ''}
${instruction ? `\nUSER EDIT REQUEST (most important):\n${instruction.slice(0, 1000)}` : ''}${only ? `\n\nREWRITE ONLY the component "${only}". Return JSON with exactly ONE component named "${only}". The others stay as they are, so match their style and do not redraw what they draw. Keep it in the same area unless asked to move it.` : ''}`;

  const env = getEnv();
  let keyNumber = 0;
  const attempts: Array<{ name: string; run: (p: string, ms: number) => Promise<string>; max: number }> = [];
  const models = env.hasApiKey ? textModels(env.textModel) : [];
  const limits = [40_000, 30_000, 25_000];
  for (const [i, model] of models.entries()) {
    attempts.push({ name: model, max: limits[i] ?? 25_000, run: (p, ms) => askGemini(model, p, ms, (n) => (keyNumber = n)) });
  }
  const nova = process.env.BEDROCK_MODEL_ID?.trim();
  if (nova) attempts.push({ name: nova, max: 30_000, run: (p, ms) => askBedrock(nova, p, ms) });
  if (!attempts.length) throw new Error('No AI model is configured.');

  let lastProblem = 'the models did not answer';
  let feedback = '';
  const spent: AllKeysSpentError[] = [];
  for (const [i, attempt] of attempts.entries()) {
    const remaining = deadline - Date.now();
    if (remaining < 8_000) break;
    // Keep time back so the last model still gets a turn.
    const reserve = i < attempts.length - 1 ? 18_000 : 0;
    try {
      const raw = await attempt.run(request + feedback, Math.min(attempt.max, Math.max(10_000, remaining - reserve)));
      const components = parseComponents(raw);
      validate(components);
      if (only && components.length !== 1) throw new DesignError(`Return exactly one component named ${only}.`);
      // Models are numbered M0, M1, ...; only Gemini calls use a numbered key.
      return { components, model: attempt.name, modelIndex: i, keyNumber: i < models.length ? keyNumber : 0 };
    } catch (err) {
      if (err instanceof AllKeysSpentError) spent.push(err);
      lastProblem = err instanceof Error ? err.message.slice(0, 200) : 'failed';
      if (err instanceof DesignError) feedback = `\n\nA previous attempt was rejected: ${lastProblem}. Fix that.`;
      console.error(`Scene design with ${attempt.name} failed: ${lastProblem}`);
    }
  }
  if (spent.length && spent.length === models.length) throw spent[0];
  throw new Error(`Could not design this scene (${lastProblem}). Try again.`);
}
