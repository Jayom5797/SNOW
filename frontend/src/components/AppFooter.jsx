import { Link } from "react-router-dom";
import UpdatedLine from "./UpdatedLine.jsx";
// The footer of the signed-in pages: a few useful links, none of the marketing columns of the public site.
export default function AppFooter() {
  return (
    <footer className="app-footer">
      <p className="app-footer__name">SNOW</p>
      <nav aria-label="Footer">
        <Link to="/help">Help</Link>
      <Link to="/privacy">Privacy</Link>
        <Link to={{ pathname: "/", hash: "#docs" }}>Docs</Link>
        <Link to="/health">System health</Link>
        <a href="https://github.com/Utsav-Singh-35/SNOW" target="_blank" rel="noreferrer">
          Source on GitHub<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      </nav>
      <UpdatedLine />
    </footer>
  );
}
