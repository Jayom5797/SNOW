import { useState } from "react";
import { Link } from "react-router-dom";
import AuthLayout, { AuthUnavailable } from "../components/auth/AuthLayout.jsx";
import FormMessage from "../components/auth/FormMessage.jsx";
import TextField from "../components/auth/TextField.jsx";
import useCooldown from "../hooks/useCooldown.js";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import { resetPasswordUrl } from "../lib/auth.js";
import { describeAuthError } from "../lib/authErrors.js";
import { backend } from "../lib/backend.js";

export default function ForgotPasswordPage() {
  useDocumentTitle("Reset your password");
  const cooldown = useCooldown(60);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [sentTo, setSentTo] = useState("");

  if (!backend) return <AuthUnavailable />;

  async function send(address) {
    setBusy(true);
    setProblem(null);
    const { error } = await backend.auth.requestPasswordReset({
      email: address,
      redirectTo: resetPasswordUrl(),
    });
    setBusy(false);
    if (error) {
      setProblem(describeAuthError(error));
      return false;
    }
    setSentTo(address);
    cooldown.start();
    return true;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (busy) return;
    await send(email.trim());
  }

  if (sentTo) {
    return (
      <AuthLayout
        title="Check your email"
        // The same answer for every address, so this page never reveals which emails have accounts.
        intro={`If an account exists for ${sentTo}, a link to choose a new password is on its way. It works for one hour.`}
        footer={<Link to="/signin">Back to sign in</Link>}
      >
        <FormMessage kind="error">{problem?.message}</FormMessage>
        <button
          type="button"
          className="auth-button auth-button--ghost"
          onClick={() => send(sentTo)}
          disabled={cooldown.active || busy}
        >
          {cooldown.active ? `Send it again in ${cooldown.remaining}s` : "Send the link again"}
        </button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Reset your password"
      intro="Enter the email you signed up with and we will send you a link to choose a new password."
      footer={<Link to="/signin">Back to sign in</Link>}
    >
      <form className="auth-form" onSubmit={handleSubmit}>
        <TextField
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          disabled={busy}
          autoFocus
        />
        <FormMessage kind="error">{problem?.message}</FormMessage>
        <button type="submit" className="auth-button auth-button--primary" disabled={busy} aria-busy={busy}>
          {busy ? "Sending…" : "Send the reset link"}
        </button>
      </form>
    </AuthLayout>
  );
}
