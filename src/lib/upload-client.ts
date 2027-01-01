import type { ResourceItem } from './schemas';

interface PresignedUpload {
  id: string;
  filename: string;
  name: string;
  size: number;
  type: string;
  url: string;
  token: string;
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

function errorText(data: Record<string, unknown>, fallback: string): string {
  return typeof data.error === 'string' && data.error ? data.error : fallback;
}

/**
 * Uploads files from the browser. On a deployment each file goes straight to S3 through a
 * short-lived link (the app's own routes cannot take bodies over about 6 MB). Without S3 the
 * server says so and the files go through /api/upload instead.
 */
export async function uploadFiles(files: File[]): Promise<ResourceItem[]> {
  if (!files.length) return [];

  const presignRes = await fetch('/api/upload/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      files: files.map((f) => ({ name: f.name, size: f.size, type: f.type })),
    }),
  });
  const presign = await readJson(presignRes);
  if (!presignRes.ok) throw new Error(errorText(presign, 'Upload failed.'));

  if (presign.direct !== true) {
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    const res = await fetch('/api/upload', { method: 'POST', body: form });
    const data = await readJson(res);
    if (!res.ok) throw new Error(errorText(data, 'Upload failed.'));
    return data.resources as ResourceItem[];
  }

  const uploads = presign.uploads as PresignedUpload[];
  await Promise.all(
    uploads.map(async (upload, i) => {
      const res = await fetch(upload.url, {
        method: 'PUT',
        headers: { 'Content-Type': upload.type },
        body: files[i],
      }).catch(() => null);
      if (!res || !res.ok) throw new Error(`Could not upload ${upload.name}. Try again.`);
    })
  );

  const doneRes = await fetch('/api/upload/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      files: uploads.map(({ id, filename, name, size, type, token }) => ({
        id,
        filename,
        name,
        size,
        type,
        token,
      })),
    }),
  });
  const done = await readJson(doneRes);
  if (!doneRes.ok) throw new Error(errorText(done, 'Upload failed.'));
  return done.resources as ResourceItem[];
}
