import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import fs from 'node:fs';
import { bundledBinary, detectFfmpegPath } from './env';
import type { ExportReport } from './schemas';

/** Verifies an exported MP4 against what was requested. Returns null if ffprobe is missing. */
export async function probeExport(
  file: string,
  expected: { durationSec: number; width: number; height: number; fps: number }
): Promise<ExportReport | null> {
  const ffmpeg = detectFfmpegPath();
  if (!ffmpeg) return null;
  const sibling = path.join(path.dirname(ffmpeg), path.basename(ffmpeg).replace('ffmpeg', 'ffprobe'));
  const ffprobe = fs.existsSync(sibling) ? sibling : bundledBinary('ffprobe');
  if (!ffprobe) return null;
  try {
    const { stdout } = await promisify(execFile)(ffprobe, ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file], { windowsHide: true });
    const data = JSON.parse(stdout) as {
      streams: Array<{ codec_type: string; codec_name: string; width?: number; height?: number; r_frame_rate?: string; duration?: string }>;
      format: { duration?: string; size?: string };
    };
    const video = data.streams.find((s) => s.codec_type === 'video');
    const audio = data.streams.find((s) => s.codec_type === 'audio');
    const [n, d] = (video?.r_frame_rate || '0/1').split('/').map(Number);
    const durationSec = Number(data.format.duration || 0);
    const report = {
      width: video?.width || 0,
      height: video?.height || 0,
      videoCodec: video?.codec_name || 'none',
      audioCodec: audio?.codec_name || 'none',
      fps: d ? n / d : 0,
      durationSec,
      audioDurationSec: Number(audio?.duration || 0),
      sizeBytes: Number(data.format.size || 0),
    };
    const problems: string[] = [];
    if (report.width !== expected.width || report.height !== expected.height) problems.push(`Resolution ${report.width}x${report.height}`);
    if (report.videoCodec !== 'h264') problems.push(`Video codec ${report.videoCodec}`);
    if (report.audioCodec !== 'aac') problems.push('Audio stream missing or not AAC');
    if (Math.abs(report.fps - expected.fps) > 0.1) problems.push(`Frame rate ${report.fps}`);
    if (Math.abs(durationSec - expected.durationSec) > 0.25) problems.push(`Duration ${durationSec.toFixed(2)}s vs ${expected.durationSec}s`);
    if (audio && Math.abs(report.audioDurationSec - durationSec) > 0.25) problems.push('Audio and video lengths differ');
    return { ...report, status: problems.length ? 'warn' : 'pass', problems };
  } catch (err) {
    console.error('ffprobe failed:', err instanceof Error ? err.message : err);
    return null;
  }
}
