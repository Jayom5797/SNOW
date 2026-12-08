// Import limits from the V1 spec (requirement 2). A repository over a limit is
// rejected with a message that names the limit.
export const LIMITS = {
  maxFiles: 5000,
  maxFileBytes: 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
  maxPathLength: 1024,
  // Images are kept separately from text and have their own limits. 4 MB each stays under the
  // platform's 6 MB response size when the API returns one to the browser.
  maxImageBytes: 4 * 1024 * 1024,
  maxImages: 300,
  maxImageTotalBytes: 100 * 1024 * 1024,
  // Safety stops, not product limits: they keep a hostile archive from using up the worker.
  maxDownloadBytes: 1024 * 1024 * 1024,
  maxScannedBytes: 3 * 1024 * 1024 * 1024,
  maxSkippedListed: 200,
};

// An error whose message is safe and useful to show to the person who started the job.
// Any other error is logged in full and shown as a generic message.
export class UserError extends Error {
  constructor(message, { retryable = false } = {}) {
    super(message);
    this.name = "UserError";
    this.retryable = retryable;
  }
}

export function formatBytes(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return `${Math.round((bytes / (1024 * 1024 * 1024)) * 10) / 10} GB`;
  return bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.round(bytes / 1024)} KB`;
}
