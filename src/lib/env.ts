import path from 'node:path';
import fs from 'node:fs';

export function getEnv() {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  const textModel = process.env.GEMINI_TEXT_MODEL?.trim() || 'gemini-3.8-flash';
  const ttsModel = process.env.GEMINI_TTS_MODEL?.trim() || 'gemini-3.8-flash-tts';
  const ttsVoice = process.env.GEMINI_TTS_VOICE?.trim() || 'Kore';
  const videoModel = process.env.GEMINI_VIDEO_MODEL?.trim() || 'gemini-omni-1.2-flash';
  const snowRootDir = path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    process.env.SNOW_ROOT_DIR?.trim() || '..'
  );
  const isServerless = Boolean(
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.AWS_EXECUTION_ENV ||
      process.env.AMPLIFY_ENVIRONMENT ||
      process.env.VERCEL
  );
  const generatedDir = isServerless
    ? path.join('/tmp', 'snow-studio')
    : path.resolve(/*turbopackIgnore: true*/ process.cwd(), 'generated');

  return {
    apiKey,
    hasApiKey: apiKey.length > 10 && !apiKey.startsWith('YOUR_'),
    textModel,
    ttsModel,
    ttsVoice,
    videoModel,
    snowRootDir,
    generatedDir,
    uploadsDir: path.join(generatedDir, 'uploads'),
    audioDir: path.join(generatedDir, 'audio'),
    clipsDir: path.join(generatedDir, 'clips'),
    outputsDir: path.join(generatedDir, 'outputs'),
    jobsDir: path.join(generatedDir, 'jobs'),
  };
}

export function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function detectFfmpegPath(): string | null {
  const configured = process.env.FFMPEG_PATH?.trim();
  if (configured && fs.existsSync(configured)) return configured;

  const candidates: string[] = [];
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? '';
    const wingetPkgs = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(wingetPkgs)) {
      try {
        for (const entry of fs.readdirSync(wingetPkgs)) {
          if (entry.toLowerCase().includes('ffmpeg')) {
            const pkgDir = path.join(wingetPkgs, entry);
            for (const sub of fs.readdirSync(pkgDir)) {
              const bin = path.join(pkgDir, sub, 'bin', 'ffmpeg.exe');
              if (fs.existsSync(bin)) candidates.push(bin);
            }
          }
        }
      } catch {
        // ignore scan failure
      }
    }
    candidates.push('C:\\ffmpeg\\bin\\ffmpeg.exe');
  }

  const envPath = process.env.PATH ?? '';
  const sep = process.platform === 'win32' ? ';' : ':';
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  for (const segment of envPath.split(sep)) {
    if (!segment) continue;
    const p = path.join(segment.trim(), exe);
    if (fs.existsSync(p)) candidates.push(p);
  }

  return candidates[0] ?? null;
}
