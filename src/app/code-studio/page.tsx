import { redirect } from 'next/navigation';

export default async function LegacyCodeStudioRedirect({
  searchParams,
}: {
  searchParams: Promise<{ job?: string }>;
}) {
  const sp = await searchParams;
  const qs = sp.job ? `?job=${encodeURIComponent(sp.job)}` : '';
  redirect(`/snow-studio${qs}`);
}
