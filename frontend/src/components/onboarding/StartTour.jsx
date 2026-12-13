import { useLocation, useNavigate } from "react-router-dom";
import useOnboarding from "../../hooks/useOnboarding.js";
import { FIRST_VIDEO, STEPS, buttonLabel, shouldOffer, start as startState, whereFor } from "../../lib/onboarding.js";

// Starts the walk, or picks it up where the person left it. If the first stop to show belongs on another page, goes there.
function useBegin() {
  const { state, start } = useOnboarding();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const begin = () => {
    const target = STEPS[startState(state).index];
    start();
    if (target.path && !target.path(pathname)) navigate(whereFor(target, window.localStorage));
  };
  return { state, begin };
}

/** A plain button that starts, resumes or repeats the walk. Its label says which. */
export function StartTourButton({ className = "auth-button auth-button--ghost" }) {
  const { state, begin } = useBegin();
  return (
    <button type="button" className={className} onClick={begin} data-testid="tour-start">
      {buttonLabel(state)}
    </button>
  );
}

/** Shown once, on the dashboard, to someone who has never seen it. "No thanks" means it never comes back by itself. */
export function TourOffer() {
  const { state, begin } = useBegin();
  const { declineOffer } = useOnboarding();
  if (!shouldOffer(state)) return null;
  const accept = () => begin();
  return (
    <section className="tour-offer" aria-labelledby="tour-offer-title" data-testid="tour-offer">
      <div>
        <h2 id="tour-offer-title">New here?</h2>
        <p>
          You make a {FIRST_VIDEO.seconds} second video of your own code, from a repository to a link you can share. It takes {STEPS.length} stops. Leave at any point and pick it up again from the dashboard or Help.
        </p>
      </div>
      <p className="tour-offer__actions">
        <button type="button" className="auth-button auth-button--primary" onClick={accept} data-testid="tour-offer-accept">
          Make my first video
        </button>
        <button type="button" className="auth-button auth-button--ghost" onClick={declineOffer} data-testid="tour-offer-decline">
          No thanks
        </button>
      </p>
    </section>
  );
}
