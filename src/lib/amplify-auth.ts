import { createClientFromEnv } from '@aws-amplifygen3/backend-client-js';

export function isAmplifyAuthEnabled(): boolean {
  return Boolean(
    process.env.AMPLIFY_BACKEND_URL?.trim() &&
      process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY?.trim()
  );
}

export function getAmplifyBackendClient() {
  return createClientFromEnv();
}

export function getPublicAppOrigin(fallbackOrigin: string): string {
  const configured =
    process.env.APP_URL?.trim() || process.env.AMPLIFY_APP_URL?.trim() || fallbackOrigin;
  return configured.replace(/\/+$/, '');
}
