import AppFooter from "./AppFooter.jsx";
import Footer from "./Footer.jsx";
import Header from "./Header.jsx";

// The frame for every page that is not the hero: the shared header, the page,
// and the footer. Styles live in app.css because living-ui.css is a prebuilt
// bundle that only contains the utility classes the hero already used.
export default function PageShell({ children, app = false }) {
  return (
    <div className="page-shell">
      <Header variant={app ? "app" : "site"} />
      <div className="page-shell__body">{children}</div>
      {app ? <AppFooter /> : <Footer />}
    </div>
  );
}
