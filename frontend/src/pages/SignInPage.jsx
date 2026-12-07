import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import AuthLayout, { AuthUnavailable } from "../components/auth/AuthLayout.jsx";
import FormMessage from "../components/auth/FormMessage.jsx";
import TextField from "../components/auth/TextField.jsx";
import useCooldown from "../hooks/useCooldown.js";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import useSession from "../hooks/useSession.js";
import { startGithubSignIn, verifyEmailUrl } from "../lib/auth.js";
import { describeAuthError } from "../lib/authErrors.js";
import { backend } from "../lib/backend.js";

export default function SignInPage() {
  useDocumentTitle("Sign in");
  const session = useSession();
  const navigate = useNavigate();
  // A page that needs sign-in sends people here with the page they wanted.
  const destination = useLocation().state?.from ?? "/dashboard";
  const cooldown = useCooldown(60);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [notice, setNotice] = useState("");

  if (!backend) return <AuthUnavailable />;
  if (session.status === "signed-in") return <Navigate to={destination} replace />;

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setNotice("");

    const { error } = await backend.auth.signIn.email({ email: email.trim(), password });
    setBusy(false);

    if (error) {
      const described = describeAuthError(error);
      setProblem(described);
      // The backend emails a fresh link when a sign-in is refused as unverified.
      if (described.kind === "unverified") cooldown.start();
      return;
    }
    navigate(destination, { replace: true });
  }

  async function resend() {
    if (cooldown.active || busy) return;
    setBusy(true);
    setNotice("");
    const { error } = await backend.auth.resendVerificationEmail({
      email: email.trim(),
      callbackURL: verifyEmailUrl(),
    });
    setBusy(false);
    if (error) {
      setProblem(describeAuthError(error));
      return;
    }
    setProblem(null);
    setNotice(`We sent a new confirmation link to ${email.trim()}.`);
    cooldown.start();
  }

  async function handleGithub() {
    setProblem(null);
    const failure = await startGithubSignIn();
    if (failure) setProblem(failure);
  }

  const unverified = problem?.kind === "unverified";

  return (
    <AuthLayout
      title="Sign in"
      intro="Sign in to import repositories and build tours."
      footer={
        <>
          New to CodeTrail? <Link to="/signup">Create an account</Link>
        </>
      }
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate={false}>
        <TextField
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          disabled={busy}
          autoFocus
        />
        <TextField
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          disabled={busy}
        />

        <FormMessage kind="error">{problem?.message}</FormMessage>
        <FormMessage kind="info">{notice}</FormMessage>

        {unverified ? (
          <button type="button" className="auth-button auth-button--ghost" onClick={resend} disabled={cooldown.active || busy}>
            {cooldown.active ? `Send it again in ${cooldown.remaining}s` : "Send the link again"}
          </button>
        ) : null}

        <button type="submit" className="auth-button auth-button--primary" disabled={busy} aria-busy={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>

        <Link className="auth-link" to="/forgot-password">
          Forgot your password?
        </Link>
      </form>

      <div className="auth-divider" role="separator">
        <span>or</span>
      </div>

      <button type="button" className="auth-button auth-button--ghost" onClick={handleGithub} disabled={busy}>
        Continue with GitHub
      </button>
    </AuthLayout>
  );
}
