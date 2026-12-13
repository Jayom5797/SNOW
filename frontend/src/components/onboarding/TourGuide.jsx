import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import useOnboarding from "../../hooks/useOnboarding.js";
import { STEPS, isPresent, placeCard, stepMode, whereFor } from "../../lib/onboarding.js";
import { recordFinished, recordLeft } from "../../lib/stuck.js";

// Pages where the walk can be shown. The public player, the owner's preview and the sign-in pages are left alone.
const GUIDED = /^\/(dashboard|make|tours|diagrams|repositories|profile|settings|help|agent-runs)(\/|$)/;
const WAIT_MS = 3000;
const POLL_MS = 250;

const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

function locate(step) {
  for (const selector of step.selectors) {
    const element = document.querySelector(selector);
    if (!element) continue;
    const box = element.getBoundingClientRect();
    if (isPresent(box, viewport())) return { element, box };
  }
  return null;
}

const sameBox = (a, b) => a && b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;

/**
 * The walk for new people. It circles the real control for the current stop and puts a small card next to it. Nothing is blocked:
 * the page stays usable, Escape or "Leave the tour" ends it, and the place is kept so it can be resumed from the dashboard or Help.
 */
export default function TourGuide() {
  const { pathname } = useLocation();
  const { state, step, next, back, leave } = useOnboarding();
  const [found, setFound] = useState(null);
  const [waited, setWaited] = useState(false);
  const [cardSize, setCardSize] = useState({ width: 340, height: 220 });
  const cardRef = useRef(null);
  const titleRef = useRef(null);
  const lastStop = useRef(null);
  const visible = Boolean(step) && GUIDED.test(pathname) && !/\/preview$/.test(pathname);
  const index = state.index;

  // Look for the control on this stop. It may not exist yet (the page is still loading), so keep looking until the wait runs out.
  useEffect(() => {
    if (!visible) return undefined;
    setFound(null);
    setWaited(false);
    let scrolled = false;
    const started = Date.now();
    const look = () => {
      const hit = locate(step);
      setFound((previous) => {
        if (!hit) return previous ? null : previous;
        return sameBox(previous, hit.box) ? previous : hit.box;
      });
      if (hit && !scrolled) {
        scrolled = true;
        const box = hit.box;
        if (box.top < 0 || box.bottom > window.innerHeight) hit.element.scrollIntoView({ block: "center", inline: "nearest" });
      }
      if (!hit && Date.now() - started > WAIT_MS) setWaited(true);
    };
    look();
    const timer = setInterval(look, POLL_MS);
    return () => clearInterval(timer);
  }, [visible, step?.id, pathname]);

  // Measure the card so it can be placed beside the circled control.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const box = card.getBoundingClientRect();
    setCardSize((previous) => (previous.width === box.width && previous.height === box.height ? previous : { width: box.width, height: box.height }));
  });

  // Move focus to the card's heading when the stop changes, so a keyboard or screen reader user lands on the new text.
  // Not on the very first render, so a reload in the middle of the walk does not grab focus.
  useEffect(() => {
    if (!visible) {
      lastStop.current = null;
      return;
    }
    const stop = `${state.status}:${index}`;
    if (lastStop.current !== null && lastStop.current !== stop) titleRef.current?.focus();
    lastStop.current = stop;
  }, [visible, state.status, index]);

  useEffect(() => {
    if (!visible) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      recordLeft(step.id);
      leave();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visible, step?.id, leave]);

  if (!visible) return null;
  const mode = stepMode(step, { pathname, found: Boolean(found), waited });
  const isLast = index === STEPS.length - 1;
  const place = mode === "ready" ? placeCard(found, cardSize, viewport()) : { placement: "corner", top: null, left: null };
  const style = place.top === null ? undefined : { top: place.top, left: place.left };
  const ring = mode === "ready" ? { top: found.top - 5, left: found.left - 5, width: found.width + 10, height: found.height + 10 } : null;
  const say = mode === "wrong-page" ? "This stop is on another page." : mode === "hidden" ? step.missing : null;
  const goNext = () => {
    if (isLast) recordFinished();
    next();
  };
  const leaveTour = () => {
    recordLeft(step.id);
    leave();
  };

  return (
    <>
      {ring ? <div className="guide-ring" style={ring} aria-hidden="true" data-testid="guide-ring" /> : null}
      <aside
        ref={cardRef}
        className="guide-card"
        data-placement={place.placement}
        data-mode={mode}
        data-step={step.id}
        data-mood-ignore=""
        style={style}
        role="dialog"
        aria-modal="false"
        aria-labelledby="guide-title"
        data-testid="guide-card"
      >
        <p className="guide-card__count">
          Stop {index + 1} of {STEPS.length}
        </p>
        <h2 id="guide-title" className="guide-card__title" tabIndex={-1} ref={titleRef}>
          {step.title}
        </h2>
        <p className="guide-card__body">{step.body}</p>
        {say ? (
          <p className="guide-card__note" role="status">
            {say}
          </p>
        ) : null}
        <div className="guide-card__actions">
          {mode === "wrong-page" ? (
            <Link to={whereFor(step, window.localStorage)} className="guide-btn guide-btn--primary" data-testid="guide-go">
              {step.whereLabel}
            </Link>
          ) : null}
          <button type="button" className="guide-btn" onClick={back} disabled={index === 0}>
            Back
          </button>
          <button type="button" className={mode === "wrong-page" ? "guide-btn" : "guide-btn guide-btn--primary"} onClick={goNext} data-testid="guide-next">
            {isLast ? "Finish" : "Next stop"}
          </button>
          <button type="button" className="guide-btn guide-btn--quiet" onClick={leaveTour} data-testid="guide-leave">
            Leave the guide
          </button>
        </div>
      </aside>
    </>
  );
}
