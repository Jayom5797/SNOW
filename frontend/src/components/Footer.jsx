import { Link } from "react-router-dom";
import BrandMark from "./BrandMark.jsx";
import UpdatedLine from "./UpdatedLine.jsx";

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <Link to="/" className="site-footer__logo">
            <BrandMark />
            <span>SNOW</span>
          </Link>
          <p>Spoken code walkthroughs, connected to the code.</p>
        </div>

        <div className="site-footer__column">
          <h2>Explore</h2>
          <Link to="/">Home</Link>
          <Link to={{ pathname: "/", hash: "#docs" }}>Docs</Link>
          <Link to="/help">Help</Link>
          <Link to="/health">System health</Link>
          <Link to="/404">404 experience</Link>
        </div>

        <div className="site-footer__column">
          <h2>Stack</h2>
          <span>React</span>
          <span>Node.js</span>
          <span>Express</span>
          <span>Vite</span>
        </div>
      </div>

      <div className="site-footer__bottom">
        <span>© {year} SNOW</span>
        <span>Built by Utsav Singh</span>
      </div>
      <UpdatedLine className="site-footer__updated" />
    </footer>
  );
}