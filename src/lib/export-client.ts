import type { StudioJob } from './schemas';

/**
 * Asks the server to encode the uploaded frames. Encoding can outlast the request limit on a
 * deployment while the server keeps working, so a cut-off response falls back to polling the job.
 */
export async function finalizeExport(
  jobId: string,
  body: { fps: number; totalDurationSec: number }
): Promise<{ videoUrl: string; job: StudioJob }> {
  const startedAt = Date.now();
  let data: { videoUrl?: string; job?: StudioJob; error?: string } | null = null;
  try {
    const res = await fetch(`/api/jobs/${jobId}/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'finalize', ...body }),
    });
    data = await res.json();
  } catch {
    data = null; // gateway cut the response; poll below
  }
  if (data?.error) throw new Error(data.error);
  if (data?.videoUrl && data.job) return { videoUrl: data.videoUrl, job: data.job };

  while (Date.now() - startedAt < 8 * 60 * 1000) {
    await new Promise((r) => setTimeout(r, 5000));
    const res = await fetch(`/api/jobs/${jobId}`, { cache: 'no-store' });
    if (!res.ok) continue;
    const { job } = (await res.json()) as { job: StudioJob };
    if (job.status === 'failed') throw new Error(job.error || 'MP4 export failed.');
    // Allow for clock differences between browser and server.
    if (job.status === 'completed' && job.outputVideoUrl && Date.parse(job.updatedAt) > startedAt - 30_000) {
      return { videoUrl: job.outputVideoUrl, job };
    }
  }
  throw new Error('MP4 export is taking too long. Check the watch page in a few minutes.');
}
