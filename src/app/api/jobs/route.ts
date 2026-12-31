import { NextResponse } from 'next/server';
import { listJobsAsync } from '@/lib/job-store';

export const runtime = 'nodejs';

export async function GET() {
  const jobs = await listJobsAsync(40);
  return NextResponse.json({ jobs });
}
