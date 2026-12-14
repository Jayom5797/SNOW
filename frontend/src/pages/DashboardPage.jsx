import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AccountLayout from "../components/account/AccountLayout.jsx";
import ImportPanel from "../components/ImportPanel.jsx";
import { StartTourButton, TourOffer } from "../components/onboarding/StartTour.jsx";
import useHome from "../hooks/useHome.js";
import useOnboarding from "../hooks/useOnboarding.js";
import { shouldAutoStart } from "../lib/onboarding.js";
import { displayName, formatDate } from "../lib/account.js";
import { isReady, nextAction, progressText, publishText, startSteps } from "../lib/home.js";

const VISIBILITY = { private: "Private", unlisted: "Unlisted", public: "Public" };

// The checklist beside the next step: four steps, the first one that is not true yet is the current one.
function StepList({ steps }) {
  return (
    <ol className="home-steps" aria-label="Steps to a published tour">
      {steps.map((step, index) => (
        <li key={step.id} data-state={step.state} aria-current={step.state === "current" ? "step" : undefined}>
          <span className="home-steps__mark" aria-hidden="true">
            {step.state === "done" ? "✓" : index + 1}
          </span>
          <span>{step.label}</span>
          {step.state === "done" ? <span className="visually-hidden"> (done)</span> : null}
        </li>
      ))}
    </ol>
  );
}

// Moves to the import form, which sits further down the same page. A real link to a page everywhere else.
function ActionLink({ href, className, children }) {
  if (href.startsWith("#")) {
    const go = (event) => {
      event.preventDefault();
      const target = document.getElementById(href.slice(1));
      target?.scrollIntoView({ block: "start" });
      document.getElementById("import-url")?.focus({ preventScroll: true });
    };
    return (
      <a href={href} className={className} onClick={go}>
        {children}
      </a>
    );
  }
  return (
    <Link to={href} className={className}>
      {children}
    </Link>
  );
}

function NextStep({ home }) {
  const action = nextAction(home);
  if (!action) return null;
  const { steps } = startSteps(home);
  return (
    <section className="home-next" aria-labelledby="next-title" data-step={action.step}>
      <div className="home-next__main">
        <h2 id="next-title">{action.title}</h2>
        <p>{action.body}</p>
        <p className="home-next__actions">
          <ActionLink href={action.href} className="auth-button auth-button--primary">
            {action.label}
          </ActionLink>
          {action.secondary ? (
            <ActionLink href={action.secondary.href} className="auth-button auth-button--ghost">
              {action.secondary.label}
            </ActionLink>
          ) : null}
        </p>
      </div>
      <StepList steps={steps} />
    </section>
  );
}

// The tour that was touched last, wider than the rest: this is where people come back to.
function Continue({ tour }) {
  const percent = tour.total ? Math.round((tour.recorded / tour.total) * 100) : 0;
  return (
    <section className="home-continue" aria-labelledby="continue-title" data-testid="continue">
      <div>
        <h2 id="continue-title">Continue where you left off</h2>
        <p className="home-continue__title">{tour.title}</p>
        <p className="acct-note">
          {tour.repository ? `${tour.repository}. ` : ""}
          {progressText(tour)}. {publishText(tour)}. Edited {formatDate(tour.updatedAt)}.
        </p>
        <div className="home-bar" role="img" aria-label={progressText(tour)}>
          <span style={{ width: `${percent}%` }} />
        </div>
      </div>
      <p className="home-continue__actions">
        <Link to={`/tours/${tour.id}`} className="auth-button auth-button--primary">
          Open in the studio
        </Link>
        <Link to={`/tours/${tour.id}/preview`} className="auth-button auth-button--ghost">
          Preview
        </Link>
        {tour.version > 0 && tour.visibility !== "private" ? (
          <Link to={`/t/${tour.slug}`} className="auth-button auth-button--ghost">
            Open the public page
          </Link>
        ) : null}
      </p>
    </section>
  );
}

function ToursSection({ tours }) {
  if (tours.length === 0) {
    return (
      <section className="home-section" aria-labelledby="tours-title">
        <header className="acct-panel__head">
          <h2 id="tours-title">Your tours</h2>
        </header>
        <div className="acct-empty">
          <p>You haven't made a tour yet.</p>
          <p>
            <Link to="/make">Plan a video from your code</Link>, or <Link to="/tours">build a tour by hand</Link>.
          </p>
        </div>
      </section>
    );
  }
  return (
    <section className="home-section" aria-labelledby="tours-title">
      <header className="acct-panel__head">
        <h2 id="tours-title">Your tours</h2>
        <Link to="/tours" className="acct-textbutton">
          All tours
        </Link>
      </header>
      <ul className="home-tours">
        {tours.map((tour) => (
          <li key={tour.id} data-testid="home-tour">
            <Link to={`/tours/${tour.id}`} className="home-tours__title">
              {tour.title}
            </Link>
            <span className="home-tours__repo">{tour.repository ?? "Repository removed"}</span>
            <span>{progressText(tour)}</span>
            <span>
              {VISIBILITY[tour.visibility] ?? tour.visibility}. {publishText(tour)}.
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RepositoriesSection({ repositories, onImported }) {
  const count = repositories.length;
  const [importing, setImporting] = useState(false);
  return (
    <section className="home-section" id="import" aria-labelledby="repos-title">
      <header className="acct-panel__head">
        <h2 id="repos-title">Repositories</h2>
        <span className="acct-panel__count">{count === 1 ? "1 imported" : `${count} imported`}</span>
      </header>
      <ImportPanel onSucceeded={onImported} onActiveChange={setImporting} />
      {count === 0 && importing ? (
        <div className="acct-empty">
          <p>Your first repository is being imported. It shows up here when it is ready.</p>
        </div>
      ) : count === 0 ? (
        <div className="acct-empty">
          <p>You haven't imported a repository.</p>
          <p>
            Paste a public GitHub address above to import one. The{" "}
            <Link to={{ pathname: "/", hash: "#docs-status" }}>status list in the docs</Link> shows what works today.
          </p>
        </div>
      ) : (
        <ul className="acct-repos">
          {repositories.map((repository) => (
            <li key={repository.id}>
              <Link to={`/repositories/${repository.id}`}>
                {repository.github_owner}/{repository.github_name}
              </Link>
              <span>
                {repository.default_branch ? `${repository.default_branch}, ` : ""}
                added {formatDate(repository.created_at)}
                {isReady(repository) ? "" : ", import not finished"},{" "}
                <a href={`https://github.com/${repository.github_owner}/${repository.github_name}`} target="_blank" rel="noreferrer">
                  on GitHub
                </a>
                {isReady(repository) ? (
                  <>
                    {", "}
                    <Link to={`/make?repository=${repository.id}`}>make a video</Link>
                  </>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Home({ user }) {
  const [version, setVersion] = useState(0);
  const home = useHome(version);
  const guide = useOnboarding();
  // Someone with nothing yet, on their first visit, is taken straight into the guide. They can leave it at any point.
  useEffect(() => {
    if (home.status === "ready" && shouldAutoStart(guide.state, { repositories: home.repositories.length, tours: home.tours.length })) guide.start();
  }, [home.status, home.repositories?.length, home.tours?.length, guide.state.status, guide.state.offered]);

  if (home.status === "loading") {
    return (
      <p className="acct-notice" role="status">
        Loading your workspace…
      </p>
    );
  }
  if (home.status === "error") {
    return (
      <div className="acct-notice" role="alert">
        <p>Your workspace didn't load. Check your connection and try again.</p>
        <button type="button" className="auth-button auth-button--ghost" onClick={home.reload}>
          Try again
        </button>
      </div>
    );
  }
  return (
    <>
      <div className="home-greeting">
        <p className="acct-greeting">Welcome back, {displayName(user)}.</p>
        <StartTourButton className="acct-textbutton" />
      </div>
      <TourOffer />
      <NextStep home={home} />
      {home.tours.length > 0 ? <Continue tour={home.tours[0]} /> : null}
      <ToursSection tours={home.tours} />
      <RepositoriesSection repositories={home.repositories} onImported={() => setVersion((current) => current + 1)} />
    </>
  );
}

export default function DashboardPage() {
  return (
    <AccountLayout title="Dashboard" intro="Your next step, the tour you were working on, and your repositories.">
      {(user) => <Home user={user} />}
    </AccountLayout>
  );
}
