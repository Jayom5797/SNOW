import useInsights from "../../hooks/useInsights.js";
import { WINDOW_DAYS, busiestLeave, MIN_PLAYS, rangeLabel } from "../../lib/insights.js";

const percent = (value) => `${Math.round(value * 100)}%`;
const minutes = (seconds) => (seconds >= 60 ? `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s` : `${Math.round(seconds)} s`);

/**
 * Who watched the published video, as anonymous totals for the last 30 days: how often the link was opened, started, finished, how long
 * people watched and which tenth of the video they stopped in. Nobody is identified (lib/viewCounts.js). With few plays it says so.
 */
export default function InsightsPanel({ tourId }) {
  const insights = useInsights(tourId);
  if (insights.status === "loading") return <p role="status" className="acct-note">Loading the viewing totals...</p>;
  if (insights.status === "error") return <p role="alert" className="acct-note">The viewing totals didn't load. Reload the page to try again.</p>;
  const s = insights.summary;
  if (s.views === 0) {
    return (
      <section aria-label="Who watched" className="insights" data-testid="insights">
        <h3>Who watched</h3>
        <p className="acct-note">Nobody has opened the link in the last {WINDOW_DAYS} days. Views are counted without identifying anyone.</p>
      </section>
    );
  }
  const worst = busiestLeave(s.leaves);
  const most = Math.max(1, ...s.leaves);
  return (
    <section aria-label="Who watched" className="insights" data-testid="insights">
      <h3>Who watched</h3>
      <p className="acct-note">The last {WINDOW_DAYS} days. Views are counted without identifying anyone, and a viewer whose browser asks not to be tracked is not counted.</p>
      <dl className="insights__totals">
        <div>
          <dt>Opened</dt>
          <dd data-testid="insights-views">{s.views}</dd>
        </div>
        <div>
          <dt>Started</dt>
          <dd data-testid="insights-plays">{s.plays}</dd>
        </div>
        <div>
          <dt>Watched to the end</dt>
          <dd data-testid="insights-finishes">{s.finishes}{s.finishRate !== null ? ` (${percent(s.finishRate)} of those who started)` : ""}</dd>
        </div>
        <div>
          <dt>Average watch time</dt>
          <dd>{s.averageSeconds !== null ? minutes(s.averageSeconds) : "none yet"}</dd>
        </div>
      </dl>
      {!s.enough ? <p className="acct-note">Fewer than {MIN_PLAYS} people have started the video, so read these numbers as a hint and not as a result.</p> : null}
      {s.leavers > 0 ? (
        <>
          <p>
            {worst !== null ? `Most people who stopped early did so in the ${rangeLabel(worst)} part of the video.` : null}
          </p>
          <table className="insights__table">
            <caption>Where viewers stopped before the end</caption>
            <thead>
              <tr>
                <th scope="col">Part of the video</th>
                <th scope="col">Viewers</th>
                <th scope="col">
                  <span className="visually-hidden">Bar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {s.leaves.map((count, slot) => (
                <tr key={slot}>
                  <th scope="row">{rangeLabel(slot)}</th>
                  <td>{count}</td>
                  <td aria-hidden="true">
                    <span className="insights__bar" style={{ width: `${Math.round((count / most) * 100)}%` }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </section>
  );
}