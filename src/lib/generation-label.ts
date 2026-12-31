/** "M1 gemini-3.6-flash · key No 4": models are numbered from M0, keys from No 1. */
export function generationLabel(info: { model?: string; modelIndex?: number; keyNumber?: number }): string {
  const model = info.modelIndex === undefined ? '' : `M${info.modelIndex} `;
  const key = info.keyNumber ? ` · key No ${info.keyNumber}` : '';
  return `${model}${info.model ?? ''}${key}`.trim();
}
