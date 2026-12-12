import { randomBytes } from "node:crypto";
// End-to-end test of email sign-up, verification, sign-in and password reset
// against the LOCAL Amplify backend and its Mailpit mail catcher.
//
// Run with the local stack up (`aws amplifygen3 local run`):  npm run test:auth
//
// It creates temporary users, reads their emails from Mailpit, follows the links,
// and deletes the users afterwards. It never deletes mail: Mailpit is read only.
import { readFileSync } from "node:fs";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";

const state = JSON.parse(readFileSync(new URL("../../amplify.local.json", import.meta.url), "utf8")).local;
const url = state?.endpoint;
const mail = state?.mail_url;
const isLocal = (value) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value ?? "");
if (!isLocal(url) || !isLocal(mail)) throw new Error(`Refusing to run: backend ${url} or mail ${mail} is not local.`);

const KEY = "hpk_v1.local";
const APP = "http://localhost:3000"; // the origin the local stack trusts
process.env.AWS_REGION ??= "us-east-1";

const admin = createServerAdmin({ baseUrl: `${url}/auth` });
const run = Date.now();
const results = [];
const createdIds = [];

function check(name, pass, detail = "") {
  results.push({ name, pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Returns every matching email for an address, newest first, waiting up to 20 seconds
// for at least `count` of them. Mailpit is only read, never changed.
async function findMails(to, subjectPart, sinceMs, count = 1) {
  const deadline = Date.now() + 20000;
  let found = [];
  while (Date.now() < deadline) {
    const list = await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    found = [];
    for (const summary of list.messages ?? []) {
      if (new Date(summary.Created).getTime() < sinceMs) continue;
      if (subjectPart && !summary.Subject.toLowerCase().includes(subjectPart)) continue;
      found.push(await (await fetch(`${mail}/api/v1/message/${summary.ID}`)).json());
    }
    if (found.length >= count) return found;
    await sleep(500);
  }
  return found;
}

const findMail = async (to, subjectPart, sinceMs) => (await findMails(to, subjectPart, sinceMs))[0] ?? null;

function firstLink(message) {
  const body = `${message.Text ?? ""}\n${message.HTML ?? ""}`;
  const match = body.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
  return match.map((link) => link.replace(/&amp;/g, "&")).find((link) => link.startsWith(url));
}

async function follow(link) {
  const response = await fetch(link, { redirect: "manual" });
  return { status: response.status, location: response.headers.get("location") ?? "" };
}

try {
  // 1. Sign up ---------------------------------------------------------------
  const email = `auth-${run}@example.com`;
  const password = `${randomBytes(12).toString("base64url")}Aa1`;
  const client = createClient(url, KEY);
  const startedAt = Date.now() - 1000;

  const signUp = await client.auth.signUp.email({
    email,
    password,
    name: "Auth Test",
    callbackURL: `${APP}/verify-email`,
  });
  check("Sign-up succeeds", !signUp.error, signUp.error?.code);
  check("Sign-up gives no session before the email is confirmed", !signUp.data?.session);

  const listed = await admin.listUsers({ search: { field: "email", value: email } });
  const user = listed.data?.users?.find((candidate) => candidate.email === email);
  if (user) createdIds.push(user.id);
  check("The account exists and is not confirmed", Boolean(user) && user.emailVerified === false);

  const tooEarly = await createClient(url, KEY).auth.signIn.email({ email, password });
  check("Sign-in is refused before confirmation", tooEarly.error?.code === "EMAIL_NOT_VERIFIED", tooEarly.error?.code);

  // 2. Confirm by email -------------------------------------------------------
  const verifyMails = await findMails(email, "verify", startedAt);
  check("A confirmation email arrives", verifyMails.length >= 1, verifyMails[0]?.Subject);

  // Two emails can exist: the one from sign-up, whose link returns to the site, and one the
  // backend sends when a sign-in is refused as unverified, whose link ends on the backend's
  // own page because that sign-in call has no callback address.
  const siteMail = verifyMails.find((message) => (firstLink(message) ?? "").includes(encodeURIComponent(APP)));
  check("The sign-up email has a link that returns to the site", Boolean(siteMail));

  const siteLink = siteMail ? firstLink(siteMail) : null;
  if (siteLink) {
    const hop = await follow(siteLink);
    check(
      "The link confirms the address and redirects to the site",
      [301, 302, 303, 307, 308].includes(hop.status) && hop.location.startsWith(`${APP}/verify-email`),
      `${hop.status} ${hop.location.slice(0, 60)}`,
    );
  }

  const after = await admin.getUser({ id: user?.id });
  check("The account is now confirmed", (after.data?.user ?? after.data)?.emailVerified === true);

  // 3. Sign in ------------------------------------------------------------------
  const session = createClient(url, KEY);
  const signedIn = await session.auth.signIn.email({ email, password });
  check("Sign-in works after confirmation", !signedIn.error, signedIn.error?.code);
  const current = await session.auth.getSession();
  check("The session names the user", current.data?.session?.user?.email === email);

  const wrong = await createClient(url, KEY).auth.signIn.email({ email, password: `${password}-wrong` });
  check("A wrong password is refused", wrong.error?.code === "INVALID_EMAIL_OR_PASSWORD", wrong.error?.code);

  const short = await createClient(url, KEY).auth.signUp.email({
    email: `short-${run}@example.com`,
    password: "short",
    name: "Short",
    callbackURL: `${APP}/verify-email`,
  });
  check("A short password is refused", Boolean(short.error), short.error?.code);

  await session.auth.signOut();
  const afterOut = await session.auth.getSession();
  check("Sign-out ends the session", !afterOut.data?.session);

  // 4. Password reset, on a second user so the one-email-per-minute limit is not hit
  const resetEmail = `reset-${run}@example.com`;
  const oldPassword = `${randomBytes(12).toString("base64url")}Aa1`;
  const newPassword = `${randomBytes(12).toString("base64url")}Aa1`;
  const created = await admin.createUser({
    email: resetEmail,
    password: oldPassword,
    name: "Reset Test",
    data: { emailVerified: true },
  });
  const resetUser = created.data?.user ?? created.data;
  if (resetUser?.id) createdIds.push(resetUser.id);
  check("A second test user is created", Boolean(resetUser?.id), created.error?.message);

  const resetStart = Date.now() - 1000;
  const request = await createClient(url, KEY).auth.requestPasswordReset({
    email: resetEmail,
    redirectTo: `${APP}/reset-password`,
  });
  check("A reset request is accepted", !request.error, request.error?.code);

  const unknown = await createClient(url, KEY).auth.requestPasswordReset({
    email: `nobody-${run}@example.com`,
    redirectTo: `${APP}/reset-password`,
  });
  check("A reset request for an unknown address answers the same way", !unknown.error, unknown.error?.code);

  const resetMail = await findMail(resetEmail, "reset", resetStart);
  check("A reset email arrives", Boolean(resetMail), resetMail?.Subject);
  const resetLink = resetMail ? firstLink(resetMail) : null;
  let token = null;
  if (resetLink) {
    const hop = await follow(resetLink);
    token = new URL(hop.location, APP).searchParams.get("token");
    check(
      "The reset link redirects to the site with a token",
      hop.location.startsWith(`${APP}/reset-password`) && Boolean(token),
      `${hop.status}`,
    );
  }

  if (token) {
    const reset = await createClient(url, KEY).auth.resetPassword({ token, newPassword });
    check("Choosing a new password works", !reset.error, reset.error?.code);

    const reuse = await createClient(url, KEY).auth.resetPassword({ token, newPassword: `${newPassword}-2` });
    check("The reset link works only once", Boolean(reuse.error), reuse.error?.code);

    const oldLogin = await createClient(url, KEY).auth.signIn.email({ email: resetEmail, password: oldPassword });
    check("The old password no longer works", Boolean(oldLogin.error), oldLogin.error?.code);

    const newLogin = await createClient(url, KEY).auth.signIn.email({ email: resetEmail, password: newPassword });
    check("The new password works", !newLogin.error, newLogin.error?.code);
  }
} catch (error) {
  check("Test run completed", false, error.message);
} finally {
  for (const id of createdIds) await admin.deleteUser({ userId: id });
  const failed = results.filter((result) => !result.pass).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed. Deleted ${createdIds.length} test users.`);
  process.exitCode = failed ? 1 : 0;
}
