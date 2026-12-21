import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import useSession from "../hooks/useSession.js";
import { ACCOUNT_LINKS, APP_LINKS } from "../lib/appNav.js";
import { displayName, initialOf } from "../lib/account.js";

function AccountMenu({ user, onSignOut }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const menuId = useId();
  const { pathname } = useLocation();
  const name = displayName(user);

  // A page change always closes the menu.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    function onKeyDown(event) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Leaving the menu with Tab closes it, so focus never sits in a hidden panel.
  function onBlur(event) {
    if (open && !rootRef.current?.contains(event.relatedTarget)) setOpen(false);
  }

  return (
    <div className="account-menu" ref={rootRef} onBlur={onBlur}>
      <button
        ref={buttonRef}
        type="button"
        className="account-menu__button"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="account-menu__initial" aria-hidden="true">
          {initialOf(user)}
        </span>
        <span className="account-menu__name">{name}</span>
        <span className="visually-hidden">Account menu</span>
      </button>
      {open ? (
        <div className="account-menu__panel" id={menuId}>
          <p className="account-menu__who">
            <strong>{name}</strong>
            {user.email && user.email !== name ? <span>{user.email}</span> : null}
          </p>
          {[...APP_LINKS, ...ACCOUNT_LINKS].map((link) => (
            <Link key={link.to} to={link.to}>
              {link.label}
            </Link>
          ))}
          <button type="button" onClick={onSignOut}>
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default function AccountButton() {
  const session = useSession();
  const navigate = useNavigate();

  if (session.status === "unavailable") return null;

  if (session.status === "error") {
    return (
      <span className="account-controls" role="alert">
        <span className="account-controls__text">{session.error}</span>
        <button type="button" onClick={session.retry} className="btn-sm button-quiet whitespace-nowrap">
          <span className="relative">Try again</span>
        </button>
      </span>
    );
  }

  if (session.status === "signed-in") {
    return (
      <AccountMenu
        user={session.user}
        onSignOut={async () => {
          await session.signOut();
          navigate("/");
        }}
      />
    );
  }

  return (
    <span className="account-controls" aria-busy={session.status === "loading"}>
      <Link to="/signin" className="btn-sm button-quiet whitespace-nowrap">
        <span className="relative">Sign in</span>
      </Link>
    </span>
  );
}
