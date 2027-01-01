import crypto from 'node:crypto';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import type { PublicUser } from './auth';

export interface GithubProfile {
  /** An address GitHub reports as verified, or the user's noreply address. */
  email: string;
  name: string;
  avatarUrl?: string;
}

function randomPassword(): string {
  return crypto.randomBytes(32).toString('hex');
}

function adminClient() {
  const base = process.env.AMPLIFY_BACKEND_URL?.trim().replace(/\/+$/, '');
  if (!base) throw new Error('AMPLIFY_BACKEND_URL is not set.');
  return createServerAdmin({ baseUrl: `${base}/auth` });
}

/**
 * Finds or creates the backend account for a GitHub sign-in, so GitHub and email sign-in share
 * one user id. The caller must pass an address GitHub has verified: that proof is what lets the
 * GitHub sign-in take over an existing password account for the same address.
 */
export async function upsertGithubUserInBackend(profile: GithubProfile): Promise<PublicUser> {
  const admin = adminClient();
  const email = profile.email.trim().toLowerCase();

  const listed = await admin.listUsers({
    limit: 25,
    search: { field: 'email', value: email, operator: 'contains' },
  });
  if (listed.error) throw new Error(`Could not look up the account: ${listed.error.message}`);
  const existing = (listed.data?.users ?? []).find((u) => u.email?.trim().toLowerCase() === email);

  let userId: string;
  let name = profile.name;
  let createdAt = new Date().toISOString();

  if (existing) {
    userId = existing.id;
    name = existing.name || profile.name;
    createdAt = existing.createdAt || createdAt;
    if (existing.emailVerified !== true) {
      // Whoever registered this address by password never proved they own it. GitHub just did,
      // so drop that password and end any session it opened.
      const reset = await admin.setUserPassword({ userId, newPassword: randomPassword() });
      if (reset.error) throw new Error(`Could not secure the account: ${reset.error.message}`);
      await admin.revokeUserSessions({ userId });
      await admin.updateUser({ userId, data: { emailVerified: true } });
    }
  } else {
    const created = await admin.createUser({ email, name: profile.name, password: randomPassword() });
    if (created.error || !created.data?.user) {
      throw new Error(`Could not create the account: ${created.error?.message ?? 'no user returned'}`);
    }
    userId = created.data.user.id;
    createdAt = created.data.user.createdAt || createdAt;
    await admin.updateUser({ userId, data: { emailVerified: true } });
  }

  return {
    id: userId,
    name,
    email,
    emailVerified: true,
    githubConnected: true,
    avatarUrl: profile.avatarUrl,
    createdAt,
  };
}
