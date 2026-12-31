import { NextRequest, NextResponse } from 'next/server';
import { getCurrentSessionUser } from '@/lib/auth';
import { listJobsAsync } from '@/lib/job-store';

export const runtime = 'nodejs';

/**
 * Common public gallery API returning videos marked public by creators.
 * Treats legacy jobs with undefined `isPublic` as public so existing creations appear automatically.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = (sp.get('q') || '').trim().toLowerCase();
  const theme = (sp.get('theme') || '').trim().toLowerCase();
  const mineOnly = sp.get('scope') === 'mine';
  const user = await getCurrentSessionUser();

  const all = await listJobsAsync(100);
  const filtered = all.filter((job) => {
    const isPublic = job.isPublic !== false;
    if (mineOnly) {
      if (!user) return false;
      const matchesId = job.ownerId === user.id;
      const matchesEmail =
        Boolean(user.email) &&
        Boolean(job.ownerEmail) &&
        job.ownerEmail?.toLowerCase() === user.email.toLowerCase();
      return matchesId || matchesEmail;
    }
    if (!isPublic) return false;
    if (theme && !job.storyboard.selectedThemeTitle.toLowerCase().includes(theme)) return false;
    if (q) {
      const hay = `${job.storyboard.projectTitle} ${job.prompt} ${job.storyboard.selectedThemeTitle} ${job.storyboard.selectedType} ${job.ownerName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return NextResponse.json({
    jobs: filtered.map((j) => ({
      id: j.id,
      title: j.storyboard.projectTitle,
      summary: j.storyboard.summary || j.prompt,
      themeId: j.storyboard.selectedThemeId,
      themeTitle: j.storyboard.selectedThemeTitle,
      videoType: j.storyboard.selectedType,
      durationSec: j.storyboard.totalDurationSec,
      aspectRatio: j.storyboard.aspectRatio,
      palette: j.storyboard.palette,
      status: j.status,
      isPublic: j.isPublic !== false,
      ownerName: j.ownerName || 'Snow Creator',
      ownerId: j.ownerId || null,
      views: j.views || 0,
      likes: j.likes || 0,
      commentCount: (j.comments || []).length,
      outputVideoUrl: j.outputVideoUrl || null,
      hasAudio: Boolean(j.narrationAudioUrl),
      createdAt: j.createdAt,
    })),
  });
}
