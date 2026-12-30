// Deletes a real temporary account on a DEPLOYED site, the way a person would: sign in, open Settings, type the phrase, wait. Then checks with the
// admin API that the sign-in account is gone and with the data service that its rows are gone. About two minutes. Refuses production.
//
//   AWS_PROFILE=snow node backend/test/delete-account.preview.js <site> <backend url>
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { fromIni } from "@aws-sdk/credential-providers";
import { createDataClient } from "../../worker/src/data.js";

const [site, backendUrl] = process.argv.slice(2);
if (!site?.startsWith("https://") || !backendUrl?.startsWith("https://")) throw new Error("Usage: node backend/test/delete-account.preview.js <site> <backend url>");
if (!/utsav|preview/.test(site) && process.env.ALLOW_PRODUCTION !== "1") throw new Error("This test refuses production (set ALLOW_PRODUCTION=1 to override).");
process.env.AWS_REGION ??= "us-east-1";
const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: fromIni({ profile: process.env.AWS_PROFILE ?? "snow" }) });
const email = `describe-${Date.now()}@example.com`;
const password = `${randomBytes(12).toString("base64url")}Aa1`;
let passed = 0;
let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? `  (${extra})` : ""}`);
  if (ok) passed += 1;
  else failed += 1;
};
const created = await admin.createUser({ email, password, name: "Delete Me", data: { emailVerified: true } });
const userId = created?.data?.user?.id ?? created?.data?.id;
check("A temporary account is made", Boolean(userId), String(created?.error?.message ?? ""));
const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
await context.addInitScript(() => {
  try {
    window.localStorage.setItem("snow.onboarding", JSON.stringify({ status: "dismissed", index: 0, offered: true }));
  } catch {
    /* sandboxed frame */
  }
});
const page = await context.newPage();
try {
  await page.goto(`${site}/signin`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/dashboard", { timeout: 60000 });
  // Something to delete: a small public repository, imported through the page (rows in the database and files in storage).
  await page.getByLabel("GitHub repository address").fill("https://github.com/octocat/Hello-World");
  await page.getByRole("button", { name: "Import repository" }).click();
  await page.getByText(/Imported octocat\/Hello-World: \d+ files/).waitFor({ timeout: 300000 });
  const data = createDataClient(backendUrl);
  const snapshots = await data.from("snapshots").select("id").eq("owner_id", userId);
  check("The account owns an imported repository and its files", (snapshots.data ?? []).length >= 1, `${(snapshots.data ?? []).length} snapshots`);
  const before = await data.from("repositories").select("id", { count: "exact", head: true }).eq("owner_id", userId);
  check("The account owns data before it is deleted", (before.count ?? 0) >= 1, `${before.count} repositories`);
  await page.goto(`${site}/settings`);
  await page.getByRole("button", { name: /Delete my account/ }).click();
  const confirm = page.getByTestId("delete-account-confirm");
  check("Delete is off until the phrase is typed", await confirm.isDisabled());
  await page.getByLabel(/Type DELETE MY ACCOUNT/).fill("delete my account");
  check("Delete stays off for a wrong phrase", await confirm.isDisabled());
  await page.getByLabel(/Type DELETE MY ACCOUNT/).fill("DELETE MY ACCOUNT");
  check("Delete is on for the right phrase", await confirm.isEnabled());
  await confirm.click();
  await page.getByRole("heading", { name: "Your account was deleted" }).waitFor({ timeout: 180000 });
  check("The page says the account was deleted", true);
  const afterSnapshots = await data.from("snapshots").select("id").eq("owner_id", userId);
  check("Its imported code is gone", (afterSnapshots.data ?? []).length === 0);
  const after = await data.from("repositories").select("id", { count: "exact", head: true }).eq("owner_id", userId);
  check("Its rows are gone", (after.count ?? 0) === 0, `${after.count} repositories`);
  const listed = await admin.listUsers({ query: { limit: 100, searchField: "email", searchValue: email } });
  const stillThere = (listed?.data?.users ?? []).some((user) => user.email === email);
  check("The sign-in account is gone", !stillThere && !listed?.error, String(listed?.error?.message ?? ""));
  await page.screenshot({ path: "delete-account-done.png" });
} catch (error) {
  check("The run completed without an exception", false, String(error?.message ?? error).slice(0, 400));
  await page.screenshot({ path: "delete-account-error.png" }).catch(() => {});
}
await browser.close();
if (userId && failed > 0) await admin.deleteUser({ userId }).catch(() => {});
console.log(`${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);