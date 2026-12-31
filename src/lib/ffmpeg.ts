import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { detectFfmpegPath, ensureDir } from './env';

export function runFfmpeg(args: string[]): Promise<{ stdout: string; stderr: string }> {
  const bin = detectFfmpegPath();
  if (!bin) {
    return Promise.reject(
      new Error('FFmpeg was not found. Install FFmpeg or set FFMPEG_PATH in .env.local.')
    );
  }

  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-800)}`));
    });
  });
}

export async function encodeFramesToMp4(options: {
  framesDir: string;
  fps: number;
  audioPath?: string;
  outputPath: string;
  totalDurationSec?: number;
}): Promise<void> {
  ensureDir(path.dirname(options.outputPath));
  const pattern = path.join(options.framesDir, 'frame_%05d.jpg');

  const args = [
    '-y',
    '-framerate',
    String(options.fps),
    '-i',
    pattern,
  ];

  const hasAudio = Boolean(options.audioPath && fs.existsSync(options.audioPath));
  if (hasAudio && options.audioPath) {
    args.push('-i', options.audioPath);
  } else {
    // Add silent stereo audio track so MP4 players always show clean audio metadata
    args.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100');
  }

  if (hasAudio) args.push('-af', 'loudnorm=I=-15:TP=-1.5:LRA=11', '-ar', '44100');

  args.push(
    '-c:v',
    'libx264',
    '-preset',
    // Deployments have little CPU and a tight request limit.
    process.env.AMPLIFY_ENVIRONMENT || process.env.AWS_EXECUTION_ENV ? 'veryfast' : 'medium',
    '-crf',
    '21',
    '-pix_fmt',
    'yuv420p',
    '-vf',
    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-movflags',
    '+faststart',
    '-shortest'
  );

  if (options.totalDurationSec) {
    args.push('-t', String(options.totalDurationSec));
  }

  args.push(options.outputPath);
  await runFfmpeg(args);
}

export async function concatVideoClips(options: {
  clipPaths: string[];
  outputPath: string;
  audioPath?: string;
  tempDir: string;
}): Promise<void> {
  ensureDir(options.tempDir);
  ensureDir(path.dirname(options.outputPath));
  const listFile = path.join(options.tempDir, 'concat.txt');
  const lines = options.clipPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`);
  fs.writeFileSync(listFile, lines.join('\n'), 'utf8');

  const args = ['-y', '-f', 'concat', '-safe', '0', '-i', listFile];
  if (options.audioPath && fs.existsSync(options.audioPath)) {
    args.push('-i', options.audioPath, '-map', '0:v:0', '-map', '1:a:0', '-shortest');
  }
  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '21',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-movflags',
    '+faststart',
    options.outputPath
  );
  await runFfmpeg(args);
}

export async function extractLastFramePng(
  videoPath: string,
  outputPngPath: string
): Promise<void> {
  ensureDir(path.dirname(outputPngPath));
  await runFfmpeg([
    '-y',
    '-sseof',
    '-0.15',
    '-i',
    videoPath,
    '-frames:v',
    '1',
    '-update',
    '1',
    outputPngPath,
  ]);
}

export async function concatWavFiles(
  wavPaths: string[],
  outputWavPath: string,
  tempDir: string
): Promise<void> {
  ensureDir(tempDir);
  ensureDir(path.dirname(outputWavPath));
  const listFile = path.join(tempDir, 'audio_concat.txt');
  const lines = wavPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`);
  fs.writeFileSync(listFile, lines.join('\n'), 'utf8');
  await runFfmpeg([
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    listFile,
    '-c',
    'copy',
    outputWavPath,
  ]);
}

export function normalizeWavDuration(
  inputWavPath: string,
  targetDurationSec: number,
  outputWavPath: string
): Promise<void> {
  ensureDir(path.dirname(outputWavPath));
  return runFfmpeg([
    '-y',
    '-i',
    inputWavPath,
    '-af',
    `apad=whole_dur=${targetDurationSec.toFixed(2)}`,
    '-t',
    targetDurationSec.toFixed(2),
    '-ar',
    '24000',
    '-ac',
    '1',
    outputWavPath,
  ]).then(() => undefined);
}
