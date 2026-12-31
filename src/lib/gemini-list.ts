/** Keys from GEMINI_API_KEYS=key1,key2,... or else GEMINI_API_KEY, GEMINI_API_KEY1, ... */
const clean = (value: string) => value.trim().replace(/^["']|["']$/g, '');

export function geminiKeys(env: Record<string, string | undefined> = process.env): string[] {
  const listed = (env.GEMINI_API_KEYS ?? '').split(',').map(clean).filter(Boolean);
  const single = Object.entries(env)
    .filter(([name, value]) => /^GEMINI_API_KEY\d*$/.test(name) && value?.trim())
    .sort(([a], [b]) => Number(a.slice(14) || 0) - Number(b.slice(14) || 0))
    .map(([, value]) => clean(value!));
  return [...new Set(listed.length ? listed : single)].filter((k) => k.length > 10 && !k.startsWith('YOUR_'));
}
