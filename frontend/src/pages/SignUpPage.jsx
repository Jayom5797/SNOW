import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import AuthLayout, { AuthUnavailable } from "../components/auth/AuthLayout.jsx";
import FormMessage from "../components/auth/FormMessage.jsx";
import TextField from "../components/auth/TextField.jsx";
import useCooldown from "../hooks/useCooldown.js";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import useSession from "../hooks/useSession.js";
import { startGithubSignIn, verifyEmailUrl } from "../lib/auth.js";
import { describeAuthError } from "../lib/authErrors.js";
import { backend } from "../lib/backend.js";

const MIN_PASSWORD = 10;
const MAX_PASSWORD = 128;

export default function SignUpPage() {
  useDocumentTitle("Create an account");
  const session = useSession();
  const navigate = useNavigate();
  const cooldown = useCooldown(60);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [passwordError, setPasswordError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [notice, setNotice] = useState("");

  if (!backend) return <AuthUnavailable />;
  if (session.status === "signed-in") return <Navigate to="/dashboard" replace />;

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

    setBusy(true);
    setProblem(null);
    setPasswordError("");

    const address = email.trim();
    const { data, error } = await backend.auth.signUp.email({
      email: address,
      password,
      name: name.trim(),
      callbackURL: verifyEmailUrl(),
    });
    setBusy(false);

    if (error) {
      setProblem(describeAuthError(error));
      return;
    }
    // With verification required there is no session yet. If one comes back anyway, go in.
    if (data?.session) {
      navigate("/dashboard", { replace: true });
      return;
    }
    setSentTo(address);
    cooldown.start();
  }

  async function resend() {
    if (cooldown.active || busy) return;
    setBusy(true);
    setNotice("");
    const { error } = await backend.auth.resendVerificationEmail({
      email: sentTo,
      callbackURL: verifyEmailUrl(),
    });
    setBusy(false);
    if (error) {
      setProblem(describeAuthError(error));
      return;
    }
    setProblem(null);
    setNotice("We sent a new link.");
    cooldown.start();
  }

  async function handleGithub() {
    setProblem(null);
    const failure = await startGithubSignIn();
    if (failure) setProblem(failure);
  }

  if (sentTo) {
    return (
      <AuthLayout
        title="Check your email"
        intro={`We sent a confirmation link to ${sentTo}. Open it to finish creating your account.`}
        footer={<Link to="/signin">Back to sign in</Link>}
      >
        <FormMessage kind="error">{problem?.message}</FormMessage>
        <FormMessage kind="info">{notice}</FormMessage>
        <p className="auth-card__aside">
          Nothing after a few minutes? Check your spam folder. If you already have an account with this address, no
          email is sent: <Link to="/signin">sign in</Link> or <Link to="/forgot-password">reset your password</Link>.
        </p>
        <button type="button" className="auth-button auth-button--ghost" onClick={resend} disabled={cooldown.active || busy}>
          {cooldown.active ? `Send it again in ${cooldown.remaining}s` : "Send the link again"}
        </button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create an account"
      intro="Create an account to import repositories and build tours. Watching a tour never needs one."
      footer={
        <>
          Already have an account? <Link to="/signin">Sign in</Link>
        </>
      }
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        <TextField
          label="Name"
          value={name}
          onChange={setName}
          autoComplete="name"
          maxLength={80}
          disabled={busy}
          autoFocus
        />
        <TextField
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          disabled={busy}
        />
        <TextField
          label="Password"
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
        />

        <FormMessage kind="error">{problem?.message}</FormMessage>

        <button type="submit" className="auth-button auth-button--primary" disabled={busy} aria-busy={busy}>
          {busy ? "Creating your account…" : "Create account"}
        </button>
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
