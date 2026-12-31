import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import {
  canViewJob,
  isJobOwner,
  loginRequired,
  requireOwnedJob,
  toViewerJob,
} from '@/lib/access';
import { keepAliveJson } from '@/lib/keep-alive';
import { getCurrentSessionUser } from '@/lib/auth';
import { getEnv } from '@/lib/env';
import { generateStoryboardWithGemini } from '@/lib/gemini-director';
import { getJobAsync, listJobsAsync, saveJobAsync } from '@/lib/job-store';
import {
  generateEditableVideoCode,
  generateRemotionReactExport,
} from '@/lib/react-video-codegen';
import { type StudioJob } from '@/lib/schemas';
import { warmSnowCatalogFromS3 } from '@/lib/snow-catalog';
import { getObjectBuffer, putObjectBuffer } from '@/lib/storage';
import { safeId } from '@/lib/utils';

export const runtime = 'nodejs';

function codeS3Key(jobId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(jobId)) {
    throw new Error('Invalid job ID');
  }
  return `code/${jobId}.tsx`;
}

async function readSavedCode(job: StudioJob): Promise<string> {
  const buf = await getObjectBuffer(codeS3Key(job.id));
  if (buf) return buf.toString('utf8');
  return generateEditableVideoCode(job);
}

async function saveCode(jobId: string, code: string): Promise<void> {
  await putObjectBuffer(
    codeS3Key(jobId),
    Buffer.from(code, 'utf8'),
    'text/plain; charset=utf-8'
  );
}

export async function GET(req: NextRequest) {
  const user = await getCurrentSessionUser();
  const jobs = (await listJobsAsync(100)).filter((j) => canViewJob(j, user)).slice(0, 30);
  const requestedId = req.nextUrl.searchParams.get('jobId');
  const requested = requestedId ? await getJobAsync(requestedId) : jobs[0];
  const activeJob = requested && canViewJob(requested, user) ? requested : null;

  if (!activeJob) {
    return NextResponse.json({
      jobs: [],
      activeJob: null,
      code: '',
      remotionCode: '',
    });
  }

  return NextResponse.json({
    jobs: jobs.map((j) => ({
      id: j.id,
      title: j.storyboard.projectTitle,
      theme: j.storyboard.selectedThemeTitle,
      durationSec: j.storyboard.totalDurationSec,
      aspectRatio: j.storyboard.aspectRatio,
      hasAudio: Boolean(j.narrationAudioUrl),
    })),
    activeJob: toViewerJob(activeJob, user),
    // Saved code runs in the browser, so only its author ever receives it.
    code: isJobOwner(activeJob, user)
      ? await readSavedCode(activeJob)
      : generateEditableVideoCode(activeJob),
    remotionCode: generateRemotionReactExport(activeJob.storyboard),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body.action || 'generate');

    // 1. Save edited code directly to storage (S3 or local fallback)
    if (action === 'save') {
      const jobId = String(body.jobId || '');
      const code = String(body.code || '');
      if (!jobId || !code) {
        return NextResponse.json({ error: 'Missing jobId or code.' }, { status: 400 });
      }
      const { job, denied } = await requireOwnedJob(jobId);
      if (denied) return denied;
      await saveCode(job.id, code);
      if (body.storyboard) {
        job.storyboard = body.storyboard;
        await saveJobAsync(job);
      }
      return NextResponse.json({ ok: true, savedAt: new Date().toISOString() });
    }

    // 2. AI-edit existing React/Canvas video code using Free Tier gemini-3.8-flash
    if (action === 'ai-edit') {
      const { job: ownedJob, denied } = await requireOwnedJob(String(body.jobId || ''));
      if (denied) return denied;
      const env = getEnv();
      const currentCode = String(body.currentCode || '');
      const instruction = String(body.instruction || '').trim();
      if (!currentCode || !instruction) {
        return NextResponse.json(
          { error: 'Please provide both current code and an edit instruction.' },
          { status: 400 }
        );
      }
      if (!env.hasApiKey) {
        return NextResponse.json(
          { error: 'Add GEMINI_API_KEY in video-studio/.env.local to use AI code editing.' },
          { status: 400 }
        );
      }

      return keepAliveJson(async () => {
      const ai = new GoogleGenAI({ apiKey: env.apiKey });
      const prompt = `You are a creative motion-graphics engineer editing a Snow Studio live video file.
Update the JavaScript/TSX file below according to the user's instruction.

RULES:
1. Keep ALL three exports intact: \`export const VIDEO_CONFIG = ...\`, \`export const SCENES = ...\`, and \`export function drawOverlay(ctx, state) { ... }\`.
2. Ensure \`VIDEO_CONFIG\` and \`SCENES\` stay valid JavaScript objects/arrays with no TypeScript type annotations or imports.
3. Keep \`drawOverlay(ctx, state)\` safe, pure Canvas 2D code using \`state = { width, height, timeSec, progress, sceneIndex, scene, palette, isNightSea }\`.
4. Return ONLY the raw updated code (no markdown fences, no commentary).

USER INSTRUCTION:
${instruction}

CURRENT CODE:
${currentCode}`;

      const resp = await ai.models.generateContent({
        model: env.textModel,
        contents: prompt,
      });
      const updatedCode = (resp.text || '')
        .replace(/^```(?:tsx|ts|jsx|js)?\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();

      if (!updatedCode.includes('VIDEO_CONFIG') || !updatedCode.includes('SCENES')) {
        return { error: 'Gemini did not return valid VIDEO_CONFIG and SCENES exports. Try rephrasing.' };
      }

      await saveCode(ownedJob.id, updatedCode);

      return { ok: true, code: updatedCode };
      });
    }

    // 3. Generate a brand-new video + editable React code from a prompt
    if (action === 'new-from-prompt') {
      const user = await getCurrentSessionUser();
      if (!user) return loginRequired();
      const prompt = String(body.prompt || '').trim();
      if (prompt.length < 3) {
        return NextResponse.json({ error: 'Enter a video prompt first.' }, { status: 400 });
      }
      const durationSec = Math.max(30, Math.min(90, Number(body.durationSec) || 45));
      const aspectRatio = body.aspectRatio === '9:16' ? '9:16' : '16:9';
      const themeId = String(body.themeId || 'auto');

      return keepAliveJson(async () => {
      await warmSnowCatalogFromS3();

      const { storyboard, usedFallbackPlanner, notice } =
        await generateStoryboardWithGemini({
          prompt,
          resources: [],
          videoType: 'auto',
          themeId,
          durationSec,
          aspectRatio,
          renderEngine: 'free-motion',
          resolution: '720p',
          includeNarration: true,
          ttsVoice: 'Charon',
        });

      const now = new Date().toISOString();
      const newJob: StudioJob = {
        id: safeId('job'),
        createdAt: now,
        updatedAt: now,
        status: 'planned',
        stageMessage: 'Generated for Code Studio.',
        progress: 100,
        renderEngine: 'free-motion',
        resolution: '720p',
        includeNarration: true,
        ttsVoice: 'Charon',
        prompt,
        resources: [],
        storyboard,
        usedFallbackPlanner,
        ownerId: user.id,
        ownerName: user.name,
        ownerEmail: user.email,
      };
      await saveJobAsync(newJob);

      const code = generateEditableVideoCode(newJob);
      await saveCode(newJob.id, code);

      return {
        ok: true,
        job: newJob,
        code,
        remotionCode: generateRemotionReactExport(newJob.storyboard),
        notice,
      };
      });
    }

    // 4. Reset code back to freshly generated from storyboard
    if (action === 'reset' && body.jobId) {
      const { job, denied } = await requireOwnedJob(String(body.jobId));
      if (denied) return denied;
      const code = generateEditableVideoCode(job);
      await saveCode(job.id, code);
      return NextResponse.json({
        ok: true,
        code,
        remotionCode: generateRemotionReactExport(job.storyboard),
      });
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  } catch (err) {
    if ((err as { status?: number }).status === 429) {
      return NextResponse.json(
        { error: 'Gemini quota is used up. Try again after it resets.' },
        { status: 429 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Code Studio error.' },
      { status: 500 }
    );
  }
}
