import { Link } from "react-router-dom";
import AuthLayout, { AuthUnavailable } from "../components/auth/AuthLayout.jsx";
import useDocumentTitle from "../hooks/useDocumentTitle.js";
import useSession from "../hooks/useSession.js";
import { backend } from "../lib/backend.js";

// The confirmation link in the email opens the backend, which marks the address as
// confirmed and redirects here. A link that is expired or already broken ends on the
// backend's own error page instead, so reaching this page means it worked.
export default function VerifyEmailPage() {
  useDocumentTitle("Email confirmed");
  const session = useSession();

  if (!backend) return <AuthUnavailable />;

  if (session.status === "signed-in") {
    return (
      <AuthLayout title="Email confirmed" intro="Your account is ready and you are signed in.">
        <Link className="auth-button auth-button--primary" to="/">
          Continue to CodeTrail
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Email confirmed" intro="Your account is ready. Sign in to continue.">
      <Link className="auth-button auth-button--primary" to="/signin" aria-busy={session.status === "loading"}>
        Sign in
      </Link>
    </AuthLayout>
  );
}
