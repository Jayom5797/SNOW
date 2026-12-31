import { deleteObjectKey, getObjectJson, listObjectKeys, putObjectJson } from './storage';
import type { StudioJob } from './schemas';

function jobS3Key(id: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error('Invalid job ID');
  }
  return `jobs/${id}.json`;
}

export async function saveJobAsync(job: StudioJob): Promise<StudioJob> {
  const updated: StudioJob = {
    ...job,
    updatedAt: new Date().toISOString(),
  };
  await putObjectJson(jobS3Key(updated.id), updated);
  return updated;
}

export async function getJobAsync(id: string): Promise<StudioJob | null> {
  try {
    return await getObjectJson<StudioJob>(jobS3Key(id));
  } catch {
    return null;
  }
}

export async function listJobsAsync(limit = 40): Promise<StudioJob[]> {
  try {
    const keys = (await listObjectKeys('jobs/')).filter((k) => k.endsWith('.json'));
    const loaded = await Promise.all(keys.map((k) => getObjectJson<StudioJob>(k)));
    return loaded
      .filter((j): j is StudioJob => j !== null && Boolean(j.id))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function updateJobAsync(
  id: string,
  patch: Partial<StudioJob>
): Promise<StudioJob | null> {
  const existing = await getJobAsync(id);
  if (!existing) return null;
  return saveJobAsync({ ...existing, ...patch });
}

export async function deleteJobAsync(id: string): Promise<void> {
  await deleteObjectKey(jobS3Key(id));
}

// Keep legacy exports wired to safe wrappers where any module still imports them
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, getEnv } from './env';

function localJobFile(id: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Invalid job ID');
  const dir = getEnv().jobsDir;
  ensureDir(dir);
  return path.join(dir, `${id}.json`);
}

export function saveJob(job: StudioJob): StudioJob {
  const updated: StudioJob = { ...job, updatedAt: new Date().toISOString() };
  fs.writeFileSync(localJobFile(updated.id), JSON.stringify(updated, null, 2), 'utf8');
  return updated;
}

export function getJob(id: string): StudioJob | null {
  try {
    const file = localJobFile(id);
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as StudioJob;
  } catch {
    return null;
  }
}

export function listJobs(limit = 30): StudioJob[] {
  const dir = getEnv().jobsDir;
  ensureDir(dir);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        return JSON.parse(
          fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, '')
        ) as StudioJob;
      } catch {
        return null;
      }
    })
    .filter((x): x is StudioJob => x !== null)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    .slice(0, limit);
}

export function updateJob(id: string, patch: Partial<StudioJob>): StudioJob | null {
  const existing = getJob(id);
  if (!existing) return null;
  return saveJob({ ...existing, ...patch });
}
