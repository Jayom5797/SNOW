import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { loginRequired, sanitizeResources } from '@/lib/access';
import { getCurrentSessionUser } from '@/lib/auth';
import { suggestDirection } from '@/lib/brief';
import { keepAliveJson } from '@/lib/keep-alive';
import { AspectRatioSchema, ResourceItemSchema } from '@/lib/schemas';
import { warmSnowCatalogFromS3 } from '@/lib/snow-catalog';

export const runtime = 'nodejs';

const Body = z.object({
  prompt: z.string().min(3, 'Please describe the video you want to create.').max(8000),
  resources: z.array(ResourceItemSchema).max(16).default([]),
  links: z.array(z.string().max(300)).max(3).default([]),
  durationSec: z.number().int().min(30).max(90).default(45),
  aspectRatio: AspectRatioSchema.default('16:9'),
});

export async function POST(req: NextRequest) {
  if (!(await getCurrentSessionUser())) return loginRequired();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid request.' }, { status: 400 });
  }
  const resources = sanitizeResources(parsed.data.resources);
  if (!resources) return NextResponse.json({ error: 'Invalid uploaded resource.' }, { status: 400 });

  return keepAliveJson(async () => {
    await warmSnowCatalogFromS3();
    return suggestDirection({ ...parsed.data, resources });
  });
}
