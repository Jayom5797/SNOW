import { NextResponse } from 'next/server';
import { canViewJob, toViewerJob } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { listJobsAsync } from '@/lib/job-store';

export const runtime = 'nodejs';

export async function GET() {
  const user = await getCurrentSessionUser();
  const jobs = (await listJobsAsync(100))
    .filter((job) => canViewJob(job, user))
    .slice(0, 40)
    .map((job) => toViewerJob(job, user));
  return NextResponse.json({ jobs });
}
