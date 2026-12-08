// Import limits from the V1 spec (requirement 2). A repository over a limit is
// rejected with a message that names the limit.
export const LIMITS = {
  maxFiles: 2000,
  maxFileBytes: 1024 * 1024,
  maxTotalBytes: 50 * 1024 * 1024,
  maxPathLength: 1024,
  // Safety stops, not product limits: they keep a hostile archive from using up the worker.
  maxDownloadBytes: 150 * 1024 * 1024,
  maxScannedBytes: 400 * 1024 * 1024,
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
  return bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.round(bytes / 1024)} KB`;
}
