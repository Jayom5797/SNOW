import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { getObjectJson, putObjectJson } from './storage';
import { safeId } from './utils';

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  salt: string;
  emailVerified?: boolean;
  verificationCode?: string;
  verificationExpiresAt?: string;
  githubId?: string;
  avatarUrl?: string;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  githubConnected: boolean;
  avatarUrl?: string;
  createdAt: string;
}

const USERS_S3_KEY = 'accounts/users.json';
const SESSION_COOKIE = 'snow_session';
const SESSION_SECRET =
  process.env.SNOW_SESSION_SECRET || 'snow-studio-local-dev-secret-change-in-prod';

export const DEMO_USERS = [
  { id: 'usr-demo-maya', name: 'Maya Lin', email: 'maya@snowstudio.dev', password: 'snow1234' },
  { id: 'usr-demo-kai', name: 'Kai Drake', email: 'kai@snowstudio.dev', password: 'pirate123' },
  { id: 'usr-demo-alex', name: 'Alex Mercer', email: 'alex@snowstudio.dev', password: 'demo1234' },
] as const;

export function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, useSalt, 64).toString('hex');
  return { salt: useSalt, hash };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expectedHash, 'hex'));
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function toPublicUser(u: StoredUser): PublicUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    emailVerified: u.emailVerified !== false,
    githubConnected: Boolean(u.githubId),
    avatarUrl: u.avatarUrl,
    createdAt: u.createdAt,
  };
}

async function readUsers(): Promise<StoredUser[]> {
  const existing = (await getObjectJson<StoredUser[]>(USERS_S3_KEY)) ?? [];
  let changed = false;
  for (const demo of DEMO_USERS) {
    if (!existing.some((u) => u.email === demo.email)) {
      const { salt, hash } = hashPassword(demo.password);
      existing.push({
        id: demo.id,
        name: demo.name,
        email: demo.email,
        salt,
        passwordHash: hash,
        emailVerified: true,
        createdAt: '2026-12-31T08:00:00.000Z',
      });
      changed = true;
    }
  }
  if (changed) {
    await putObjectJson(USERS_S3_KEY, existing);
  }
  return existing;
}

async function writeUsers(users: StoredUser[]) {
  await putObjectJson(USERS_S3_KEY, users);
}

export async function createUserAccount(
  name: string,
  email: string,
  password: string
): Promise<{ user: PublicUser; verificationCode: string }> {
  const normEmail = email.trim().toLowerCase();
  const users = await readUsers();
  if (users.some((u) => u.email === normEmail)) {
    throw new Error('An account with that email already exists.');
  }
  const { salt, hash } = hashPassword(password);
  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  const user: StoredUser = {
    id: safeId('usr'),
    name: name.trim(),
    email: normEmail,
    salt,
    passwordHash: hash,
    emailVerified: false,
    verificationCode: code,
    verificationExpiresAt: expiresAt,
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  await writeUsers(users);
  return { user: toPublicUser(user), verificationCode: code };
}

export async function verifyUserEmailCode(
  email: string,
  code: string
): Promise<PublicUser | null> {
  const normEmail = email.trim().toLowerCase();
  const users = await readUsers();
  const user = users.find((u) => u.email === normEmail);
  if (!user) return null;
  if (user.emailVerified) return toPublicUser(user);
  if (!user.verificationCode || user.verificationCode !== code.trim()) return null;
  if (user.verificationExpiresAt && new Date(user.verificationExpiresAt).getTime() < Date.now()) {
    throw new Error('Verification code expired. Request a new code.');
  }
  user.emailVerified = true;
  user.verificationCode = undefined;
  user.verificationExpiresAt = undefined;
  await writeUsers(users);
  return toPublicUser(user);
}

export async function issueNewVerificationCode(email: string): Promise<{
  user: PublicUser;
  code: string;
} | null> {
  const normEmail = email.trim().toLowerCase();
  const users = await readUsers();
  const user = users.find((u) => u.email === normEmail);
  if (!user) return null;
  const code = generateOtpCode();
  user.verificationCode = code;
  user.verificationExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  await writeUsers(users);
  return { user: toPublicUser(user), code };
}

export async function authenticateUser(
  email: string,
  password: string
): Promise<{ user: PublicUser; needsVerification: boolean } | null> {
  const normEmail = email.trim().toLowerCase();
  const users = await readUsers();
  const found = users.find((u) => u.email === normEmail);
  if (!found) return null;
  if (!verifyPassword(password, found.salt, found.passwordHash)) return null;
  return {
    user: toPublicUser(found),
    needsVerification: found.emailVerified === false,
  };
}

export async function upsertGithubUser(profile: {
  githubId: string;
  email: string;
  name: string;
  avatarUrl?: string;
}): Promise<PublicUser> {
  const normEmail = profile.email.trim().toLowerCase();
  const users = await readUsers();
  let found = users.find(
    (u) => u.githubId === profile.githubId || u.email === normEmail
  );

  if (found) {
    found.githubId = profile.githubId;
    found.emailVerified = true;
    if (profile.avatarUrl) found.avatarUrl = profile.avatarUrl;
    if (!found.name && profile.name) found.name = profile.name;
    await writeUsers(users);
    return toPublicUser(found);
  }

  const { salt, hash } = hashPassword(crypto.randomBytes(24).toString('hex'));
  found = {
    id: safeId('usr'),
    name: profile.name || normEmail.split('@')[0],
    email: normEmail,
    salt,
    passwordHash: hash,
    emailVerified: true,
    githubId: profile.githubId,
    avatarUrl: profile.avatarUrl,
    createdAt: new Date().toISOString(),
  };
  users.push(found);
  await writeUsers(users);
  return toPublicUser(found);
}

export function signSessionToken(user: PublicUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      githubConnected: user.githubConnected,
      avatarUrl: user.avatarUrl,
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): PublicUser | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (sig !== expected) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      id: string;
      name: string;
      email: string;
      emailVerified?: boolean;
      githubConnected?: boolean;
      avatarUrl?: string;
    };
    if (!parsed.id || !parsed.email) return null;
    return {
      id: parsed.id,
      name: parsed.name,
      email: parsed.email,
      emailVerified: parsed.emailVerified !== false,
      githubConnected: Boolean(parsed.githubConnected),
      avatarUrl: parsed.avatarUrl,
      createdAt: '',
    };
  } catch {
    return null;
  }
}

export async function getCurrentSessionUser(): Promise<PublicUser | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

export const SESSION_COOKIE_NAME = SESSION_COOKIE;
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: 'lax' as const,
  path: '/',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 60 * 60 * 24 * 14,
};
