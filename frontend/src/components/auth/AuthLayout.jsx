import { Link } from "react-router-dom";
import BrandMark from "../BrandMark.jsx";
import AuthShowcase from "./AuthShowcase.jsx";

export default function AuthLayout({ title, intro, children, footer, showcase = true }) {
  return (
    <main id="main" tabIndex={-1} className="auth-page">
      <div className="auth-page__glow" aria-hidden="true" />
      <Link to="/" className="auth-page__brand">
        <BrandMark />
        SNOW
      </Link>
      <div className="auth-page__side">
        <section className="auth-card" aria-labelledby="auth-title">
          <h1 id="auth-title">{title}</h1>
          {intro ? <p className="auth-card__intro">{intro}</p> : null}
          {children}
        </section>
        {footer ? <p className="auth-page__footer">{footer}</p> : null}
      </div>
      {showcase ? <AuthShowcase /> : null}
    </main>
  );
}

export function AuthUnavailable() {
  return (
    <AuthLayout
      title="Sign-in isn't available here"
      intro="This copy of SNOW isn't connected to its account service. Open the main site and try again."
      footer={<Link to="/">Back to the home page</Link>}
    />
  );
}
