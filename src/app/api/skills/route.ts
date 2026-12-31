import { NextRequest, NextResponse } from 'next/server';
import {
  CURATED_THEME_PRESETS,
  getCatalogStats,
  readSnowGuideMarkdown,
  searchSnowProduction,
  searchSnowStyles,
  warmSnowCatalogFromS3,
} from '@/lib/snow-catalog';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  await warmSnowCatalogFromS3();
  const sp = req.nextUrl.searchParams;
  const guideId = sp.get('guide');
  const kind = sp.get('type') === 'production' ? 'production' : 'style';

  if (guideId) {
    const markdown = readSnowGuideMarkdown(kind, guideId);
    if (!markdown) {
      return NextResponse.json({ error: 'Guide not found' }, { status: 404 });
    }
    return NextResponse.json({ id: guideId, type: kind, markdown });
  }

  const q = sp.get('q') ?? '';
  const collection = sp.get('collection') ?? '';
  const look = sp.get('look') ?? '';
  const category = sp.get('category') ?? '';
  const skillKind = sp.get('kind') ?? '';
  const limit = Math.min(150, Math.max(10, Number(sp.get('limit')) || 60));

  const styles = searchSnowStyles({ q, collection, look, limit });
  const production = searchSnowProduction({ q, category, kind: skillKind, limit });
  const stats = getCatalogStats();

  return NextResponse.json({
    stats,
    presets: CURATED_THEME_PRESETS,
    styles,
    production,
  });
}
