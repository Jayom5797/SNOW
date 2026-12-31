import { execFileSync } from 'node:child_process';

/**
 * Snow Studio Exporter container Lambda (ECR + FFmpeg).
 * Ready for async S3 frame-sequence -> H.264 MP4 muxing & ffprobe validation.
 */
export async function handler(event) {
  const versionLine = execFileSync('/usr/local/bin/ffmpeg', ['-version'], {
    encoding: 'utf8',
  }).split('\n')[0];

  return {
    ok: true,
    stage: process.env.STAGE || 'preview',
    ffmpeg: versionLine,
    receivedAction: event?.action || 'ping',
  };
}
