import { Link } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import useAccounts from "../hooks/useAccounts.js";
import { displayName, formatDate, initialOf, providerLabel } from "../lib/account.js";

function SignInMethods() {
  const { status, accounts, reload } = useAccounts();
  if (status === "loading") return <span role="status">Loading…</span>;
  if (status === "error") {
    return (
      <span role="alert">
        Couldn't load.{" "}
        <button type="button" className="acct-textbutton" onClick={reload}>
          Try again
        </button>
      </span>
    );
  }
  if (accounts.length === 0) return <span>None found</span>;
  return <span>{accounts.map((account) => providerLabel(account.providerId)).join(", ")}</span>;
}

export default function ProfilePage() {
  return (
    <AccountLayout title="Profile" intro="The details attached to your CodeTrail account.">
      {(user) => (
        <section className="acct-profile" aria-label="Profile details">
          <div className="acct-profile__who">
            {user.image ? (
              <img className="acct-avatar" src={user.image} alt="" width="72" height="72" referrerPolicy="no-referrer" />
            ) : (
              <span className="acct-avatar acct-avatar--initial" aria-hidden="true">
                {initialOf(user)}
              </span>
            )}
            <div>
              <p className="acct-profile__name">{displayName(user)}</p>
              <p className="acct-profile__email">{user.email}</p>
            </div>
          </div>

          <dl className="acct-facts acct-facts--ruled">
            <div>
              <dt>Name</dt>
              <dd>{user.name?.trim() || "Not set"}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{user.email ?? "Not set"}</dd>
            </div>
            <div>
              <dt>Email status</dt>
              <dd>{user.emailVerified ? "Verified" : "Not verified"}</dd>
            </div>
            <div>
              <dt>Sign-in methods</dt>
              <dd>
                <SignInMethods />
              </dd>
            </div>
            <div>
              <dt>Member since</dt>
              <dd>{formatDate(user.created_at)}</dd>
            </div>
            <div>
              <dt>Account ID</dt>
              <dd className="acct-facts__code">{user.id}</dd>
            </div>
          </dl>

          <p className="acct-panel__links">
            <Link to="/settings">Edit your name or password</Link>
          </p>
        </section>
      )}
    </AccountLayout>
  );
}
