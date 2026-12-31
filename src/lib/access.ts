import path from 'node:path';
import { NextResponse } from 'next/server';
import { getCurrentSessionUser, type PublicUser } from './auth';
import { getEnv } from './env';
import { getJobAsync } from './job-store';
import type { ResourceItem, StudioJob } from './schemas';

export function isJobOwner(job: StudioJob, user: PublicUser | null): boolean {
  if (!user) return false;
  if (job.ownerId && job.ownerId === user.id) return true;
  return Boolean(
    job.ownerEmail && user.email && job.ownerEmail.toLowerCase() === user.email.toLowerCase()
  );
}

export function canViewJob(job: StudioJob, user: PublicUser | null): boolean {
  return job.isPublic !== false || isJobOwner(job, user);
}

/** Strips owner email, server file paths and uploaded file contents for non-owners. */
export function toViewerJob(job: StudioJob, user: PublicUser | null): StudioJob {
  if (isJobOwner(job, user)) return job;
  const safe: StudioJob = {
    ...job,
    resources: (job.resources || []).map((r) => ({
      ...r,
      storedPath: '',
      textPreview: undefined,
    })),
  };
  delete safe.ownerEmail;
  delete safe.outputVideoPath;
  delete safe.narrationAudioPath;
  return safe;
}

export function loginRequired() {
  return NextResponse.json({ error: 'Log in to use this feature.' }, { status: 401 });
}

export function jobNotFound() {
  return NextResponse.json({ error: 'Job not found' }, { status: 404 });
}

/** Loads a job only if the signed-in user owns it; otherwise returns the error response. */
export async function requireOwnedJob(
  id: string
): Promise<
  | { job: StudioJob; user: PublicUser; denied?: never }
  | { denied: NextResponse; job?: never; user?: never }
> {
  const user = await getCurrentSessionUser();
  if (!user) return { denied: loginRequired() };
  const job = await getJobAsync(id);
  if (!job || !canViewJob(job, user)) return { denied: jobNotFound() };
  if (!isJobOwner(job, user)) {
    return {
      denied: NextResponse.json(
        { error: 'Only the creator of this video can do that.' },
        { status: 403 }
      ),
    };
  }
  return { job, user };
}

/**
 * Rebuilds resource paths on the server. Client-supplied paths are never read:
 * only the upload's file name is kept, and it must match the resource id.
 * Returns null if any resource is not a valid upload reference.
 */
export function sanitizeResources(resources: ResourceItem[]): ResourceItem[] | null {
  const uploadsDir = getEnv().uploadsDir;
  const clean: ResourceItem[] = [];
  for (const r of resources) {
    const file = r.storedPath.split(/[\\/]/).pop() || '';
    const match = /^(res-[a-z0-9]+-[a-z0-9]+)(\.[a-zA-Z0-9]*)?$/.exec(file);
    if (!match || match[1] !== r.id) return null;
    clean.push({
      ...r,
      storedPath: path.join(uploadsDir, file),
      publicUrl: `/api/media/uploads/${file}`,
    });
  }
  return clean;
}
