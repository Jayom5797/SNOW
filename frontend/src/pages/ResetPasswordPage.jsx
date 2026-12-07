import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AuthLayout, { AuthUnavailable } from "../components/auth/AuthLayout.jsx";
import FormMessage from "../components/auth/FormMessage.jsx";
import TextField from "../components/auth/TextField.jsx";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import { describeAuthError } from "../lib/authErrors.js";
import { backend } from "../lib/backend.js";

const MIN_PASSWORD = 10;
const MAX_PASSWORD = 128;

export default function ResetPasswordPage() {
  useDocumentTitle("Choose a new password");
  const [params] = useSearchParams();
  const token = params.get("token");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [passwordError, setPasswordError] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [done, setDone] = useState(false);

  if (!backend) return <AuthUnavailable />;

  if (!token) {
    return (
      <AuthLayout
        title="This link doesn't work"
        intro="It is missing its token, or it has expired. Ask for a new one."
        footer={<Link to="/signin">Back to sign in</Link>}
      >
        <Link className="auth-button auth-button--primary" to="/forgot-password">
          Send a new reset link
        </Link>
      </AuthLayout>
    );
  }

  if (done) {
    return (
      <AuthLayout title="Password updated" intro="You can sign in with your new password now.">
        <Link className="auth-button auth-button--primary" to="/signin">
          Sign in
        </Link>
      </AuthLayout>
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;

    if (password.length < MIN_PASSWORD) {
      setPasswordError(`Use at least ${MIN_PASSWORD} characters.`);
      return;
    }
    if (password.length > MAX_PASSWORD) {
      setPasswordError(`Use ${MAX_PASSWORD} characters or fewer.`);
      return;
    }
    if (password !== confirm) {
      setConfirmError("The two passwords don't match.");
      return;
    }

    setBusy(true);
    setProblem(null);
    setPasswordError("");
    setConfirmError("");

    const { error } = await backend.auth.resetPassword({ token, newPassword: password });
    setBusy(false);

    if (error) {
      setProblem(describeAuthError(error));
      return;
    }
    setDone(true);
  }

  const tokenProblem = problem?.kind === "token";

  return (
    <AuthLayout
      title="Choose a new password"
      intro="Pick a password you don't use anywhere else."
      footer={<Link to="/signin">Back to sign in</Link>}
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        <TextField
          label="New password"
          type="password"
          value={password}
          onChange={(value) => {
            setPassword(value);
            if (passwordError) setPasswordError("");
          }}
          autoComplete="new-password"
          hint={`At least ${MIN_PASSWORD} characters.`}
          error={passwordError}
          disabled={busy}
          autoFocus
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

        <FormMessage kind="error">{problem?.message}</FormMessage>

        {tokenProblem ? (
          <Link className="auth-link" to="/forgot-password">
            Send a new reset link
          </Link>
        ) : null}

        <button type="submit" className="auth-button auth-button--primary" disabled={busy} aria-busy={busy}>
          {busy ? "Saving…" : "Save new password"}
        </button>
      </form>
    </AuthLayout>
  );
}
