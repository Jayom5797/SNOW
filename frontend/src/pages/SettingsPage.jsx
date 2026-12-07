import { useCallback, useEffect, useState } from "react";
import AccountLayout from "../components/account/AccountLayout.jsx";
import FormMessage from "../components/auth/FormMessage.jsx";
import TextField from "../components/auth/TextField.jsx";
import useAccounts from "../hooks/useAccounts.js";
import { notifySessionChanged } from "../hooks/useSession.js";
import { describeDevice, formatDate } from "../lib/account.js";
import { describeAuthError } from "../lib/authErrors.js";
import { backend } from "../lib/backend.js";

const MIN_PASSWORD = 10;
const MAX_PASSWORD = 128;
const MAX_NAME = 80;

function NameSection({ user }) {
  const [name, setName] = useState(user.name ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const unchanged = name.trim() === (user.name ?? "").trim();

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy || unchanged) return;
    setBusy(true);
    setProblem("");
    setNotice("");
    const { error } = await backend.auth.updateUser({ name: name.trim() });
    setBusy(false);
    if (error) {
      setProblem(describeAuthError(error).message);
      return;
    }
    setNotice("Name saved.");
    notifySessionChanged();
  }

  return (
    <section className="acct-section" aria-labelledby="name-title">
      <h2 id="name-title">Display name</h2>
      <p>Shown in the header and, later, on tours you publish.</p>
      <form className="auth-form" onSubmit={handleSubmit}>
        <TextField
          label="Name"
          value={name}
          onChange={(value) => {
            setName(value);
            setNotice("");
          }}
          autoComplete="name"
          maxLength={MAX_NAME}
          disabled={busy}
        />
        <FormMessage kind="error">{problem}</FormMessage>
        <FormMessage kind="info">{notice}</FormMessage>
        <button type="submit" className="auth-button auth-button--primary acct-submit" disabled={busy || unchanged} aria-busy={busy}>
          {busy ? "Saving…" : "Save name"}
        </button>
      </form>
    </section>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [notice, setNotice] = useState("");

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    setProblem("");
    setNotice("");
    if (next !== confirm) {
      setConfirmError("The two passwords don't match.");
      return;
    }
    setConfirmError("");
    setBusy(true);
    const { error } = await backend.auth.changePassword({
      currentPassword: current,
      newPassword: next,
      revokeOtherSessions: signOutOthers,
    });
    setBusy(false);
    if (error) {
      setProblem(describeAuthError(error).message);
      return;
    }
    setCurrent("");
    setNext("");
    setConfirm("");
    setNotice(signOutOthers ? "Password changed. Your other devices were signed out." : "Password changed.");
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <TextField
        label="Current password"
        type="password"
        value={current}
        onChange={setCurrent}
        autoComplete="current-password"
        disabled={busy}
      />
      <TextField
        label="New password"
        type="password"
        value={next}
        onChange={setNext}
        autoComplete="new-password"
        minLength={MIN_PASSWORD}
        maxLength={MAX_PASSWORD}
        hint={`At least ${MIN_PASSWORD} characters.`}
        disabled={busy}
      />
      <TextField
        label="Confirm new password"
        type="password"
        value={confirm}
        onChange={(value) => {
          setConfirm(value);
          if (confirmError) setConfirmError("");
        }}
        autoComplete="new-password"
        error={confirmError}
        disabled={busy}
      />
      <label className="acct-check">
        <input type="checkbox" checked={signOutOthers} onChange={(event) => setSignOutOthers(event.target.checked)} disabled={busy} />
        <span>Sign out my other devices</span>
      </label>
      <FormMessage kind="error">{problem}</FormMessage>
      <FormMessage kind="info">{notice}</FormMessage>
      <button type="submit" className="auth-button auth-button--primary acct-submit" disabled={busy} aria-busy={busy}>
        {busy ? "Changing…" : "Change password"}
      </button>
    </form>
  );
}

function PasswordSection() {
  const { status, accounts, reload } = useAccounts();
  const hasPassword = accounts.some((account) => account.providerId === "credential");

  return (
    <section className="acct-section" aria-labelledby="password-title">
      <h2 id="password-title">Password</h2>
      {status === "loading" ? <p role="status">Loading…</p> : null}
      {status === "error" ? (
        <div role="alert">
          <p>Your sign-in methods didn't load.</p>
          <button type="button" className="auth-button auth-button--ghost acct-submit" onClick={reload}>
            Try again
          </button>
        </div>
      ) : null}
      {status === "ready" && hasPassword ? <PasswordForm /> : null}
      {status === "ready" && !hasPassword ? (
        <p>You sign in with GitHub, so this account has no CodeTrail password to change.</p>
      ) : null}
    </section>
  );
}

function SessionsSection() {
  const [state, setState] = useState({ status: "loading", sessions: [] });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setState((current) => ({ ...current, status: "loading" }));
    const { data, error } = await backend.auth.listSessions();
    if (error) {
      setState({ status: "error", sessions: [] });
      return;
    }
    const sessions = [...(data?.sessions ?? [])].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    setState({ status: "ready", sessions });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function signOutOthers() {
    if (busy) return;
    setBusy(true);
    setProblem("");
    setNotice("");
    const { error } = await backend.auth.revokeOtherSessions();
    setBusy(false);
    if (error) {
      setProblem(describeAuthError(error).message);
      return;
    }
    setNotice("Your other devices were signed out.");
    load();
  }

  const others = Math.max(state.sessions.length - 1, 0);

  return (
    <section className="acct-section" aria-labelledby="sessions-title">
      <h2 id="sessions-title">Signed-in devices</h2>
      {state.status === "loading" ? <p role="status">Loading…</p> : null}
      {state.status === "error" ? (
        <div role="alert">
          <p>Your devices didn't load.</p>
          <button type="button" className="auth-button auth-button--ghost acct-submit" onClick={load}>
            Try again
          </button>
        </div>
      ) : null}
      {state.status === "ready" ? (
        <>
          <ul className="acct-sessions">
            {state.sessions.map((session) => (
              <li key={session.id}>
                <strong>{describeDevice(session.userAgent)}</strong>
                <span>
                  Signed in {formatDate(session.createdAt)}
                  {session.ipAddress ? `, from ${session.ipAddress}` : ""}
                </span>
              </li>
            ))}
          </ul>
          <FormMessage kind="error">{problem}</FormMessage>
          <FormMessage kind="info">{notice}</FormMessage>
          <button
            type="button"
            className="auth-button auth-button--ghost acct-submit"
            onClick={signOutOthers}
            disabled={busy || others === 0}
            aria-busy={busy}
          >
            {busy ? "Signing out…" : "Sign out my other devices"}
          </button>
          {others === 0 ? <p className="acct-note">This is your only signed-in device.</p> : null}
        </>
      ) : null}
    </section>
  );
}

export default function SettingsPage() {
  return (
    <AccountLayout title="Settings" intro="Change how your account looks and how it signs in.">
      {(user) => (
        <div className="acct-sections">
          <NameSection user={user} />
          <PasswordSection />
          <SessionsSection />
        </div>
      )}
    </AccountLayout>
  );
}
