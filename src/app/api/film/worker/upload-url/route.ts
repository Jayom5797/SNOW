import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { workerAuthOk } from '@/lib/film/guard';
import { getFilmJob, updateFilmJob } from '@/lib/film/jobs';
import { presignPutUrl } from '@/lib/storage';

export const runtime = 'nodejs';

const TYPES: Record<string, string> = {
  json: 'application/json',
  jpg: 'image/jpeg',
  png: 'image/png',
  zip: 'application/zip',
  txt: 'text/plain',
  mp3: 'audio/mpeg',
  webp: 'image/webp',
  glb: 'model/gltf-binary',
  mp4: 'video/mp4',
  wav: 'audio/wav',
};

const Body = z.object({
  jobId: z.string().max(64),
  files: z.array(z.object({ name: z.string().max(120), type: z.string().max(60) })).min(1).max(50),
});

// A name is 1 to 4 path pieces of letters, digits, dot, dash or underscore. No ".." and no leading dot.
const NAME = /^(?!\.)[A-Za-z0-9._-]+(?:\/(?!\.)[A-Za-z0-9._-]+){0,3}$/;
const MAX_LINKS_PER_JOB = 800;

/**
 * The task holds no AWS credentials. It asks here for short-lived upload links into its own job folder,
 * films/<jobId>/..., and can write nowhere else.
 */
export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  const { jobId, files } = parsed.data;
  if (!workerAuthOk(req, jobId)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const job = await getFilmJob(jobId);
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  if ((job.uploadLinks ?? 0) + files.length > MAX_LINKS_PER_JOB) {
    return NextResponse.json({ error: 'Too many uploads for this job.' }, { status: 429 });
  }

  for (const file of files) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!NAME.test(file.name) || file.name.includes('..') || TYPES[ext] !== file.type) {
      return NextResponse.json({ error: `File not allowed: ${file.name.slice(0, 60)}` }, { status: 400 });
    }
  }

  const uploads = await Promise.all(
    files.map(async (file) => ({
      name: file.name,
      contentType: file.type,
      url: await presignPutUrl(`films/${jobId}/${file.name}`, file.type, 600),
    }))
  );
  await updateFilmJob(jobId, (j) => {
    j.uploadLinks = (j.uploadLinks ?? 0) + files.length;
  });
  return NextResponse.json({ uploads });
}
