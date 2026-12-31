'use client';

import { useRef, useState } from 'react';
import { FileCode2, FileImage, FileText, Upload, X } from 'lucide-react';
import type { ResourceItem } from '@/lib/schemas';
import { formatBytes } from '@/lib/utils';

export function ResourceDropzone({
  resources,
  onUploaded,
  onRemove,
  disabled,
}: {
  resources: ResourceItem[];
  onUploaded: (items: ResourceItem[]) => void;
  onRemove: (id: string) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || !fileList.length || disabled) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      Array.from(fileList).forEach((file) => form.append('files', file));
      const res = await fetch('/api/upload', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      onUploaded(data.resources as ResourceItem[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-[var(--fg)]">Resources</span>
        <span className="text-xs text-[var(--fg-muted)]">
          Images, PDFs, Markdown, code, JSON (up to 15 MB each)
        </span>
      </div>

      <button
        type="button"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`flex min-h-[82px] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-3 text-center transition-colors ${
          dragging
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
            : 'border-[var(--border)] bg-[var(--surface-muted)]/55 hover:border-[var(--accent)]/70'
        } disabled:opacity-60`}
      >
        <Upload className="h-4 w-4 text-[var(--accent)]" />
        <span className="text-sm font-medium text-[var(--fg)]">
          {uploading ? 'Uploading files...' : 'Drop files or click to attach'}
        </span>
        <span className="text-xs text-[var(--fg-muted)]">
          Gemini reads these alongside your prompt to design scenes
        </span>
      </button>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".txt,.md,.json,.pdf,.png,.jpg,.jpeg,.webp,.ts,.tsx,.js,.jsx,.py,.css,.html,.sql,.yaml,.yml,.csv"
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />

      {error && (
        <p className="rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      )}

      {resources.length > 0 && (
        <ul className="space-y-1.5">
          {resources.map((item) => {
            const Icon =
              item.kind === 'image'
                ? FileImage
                : item.kind === 'code' || item.kind === 'json'
                  ? FileCode2
                  : FileText;
            return (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <span className="truncate font-medium text-[var(--fg)]">{item.name}</span>
                  <span className="shrink-0 font-mono-code text-[11px] text-[var(--fg-muted)]">
                    {formatBytes(item.size)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onRemove(item.id)}
                  aria-label={`Remove ${item.name}`}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--danger)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
