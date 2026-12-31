import { useEffect, useState } from "react";
import { backend } from "../../lib/backend.js";
import "../../styles/story.css";

export const REACTIONS = [
  { id: "love", label: "Love it" },
  { id: "clever", label: "Clever" },
  { id: "relatable", label: "Been there" },
];

/** Under a shared story video: the creator's note, the claims traced to their code, and reactions anyone can leave (anonymous totals). */
export default function StoryNote({ slug, story }) {
  const [counts, setCounts] = useState({});
  const [mine, setMine] = useState([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const answer = await backend?.rpc("get_tour_reactions", { p_slug: slug });
      if (!cancelled && answer?.data && typeof answer.data === "object") setCounts(answer.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);
  async function react(kind) {
    if (mine.includes(kind)) return;
    setMine((list) => [...list, kind]);
    setCounts((now) => ({ ...now, [kind]: (now[kind] ?? 0) + 1 }));
    await backend?.rpc("add_tour_reaction", { p_slug: slug, p_kind: kind });
  }
  return (
    <section className="story-public" aria-label="About this story" data-testid="story-note">
      {story.line || story.name ? (
        <p>
          {story.line ? `"${story.line}" ` : ""}
          {story.name ? <strong>{story.name}</strong> : null}
          {story.link ? (
            <>
              {" "}
              <a href={story.link} target="_blank" rel="noreferrer nofollow">
                {story.link.replace(/^https:\/\//, "")}
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {story.claims?.length ? (
        <details>
          <summary>Traced to the code</summary>
          <ul>
            {story.claims.map((claim) => (
              <li key={claim.url}>
                {claim.text}{" "}
                <a href={claim.url} target="_blank" rel="noreferrer">
                  {claim.path}
                  <span className="visually-hidden"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="story-public__reactions" role="group" aria-label="React to this story">
        {REACTIONS.map((reaction) => (
          <button key={reaction.id} type="button" className="auth-button auth-button--ghost" aria-pressed={mine.includes(reaction.id)} onClick={() => react(reaction.id)}>
            {reaction.label} {counts[reaction.id] ?? 0}
          </button>
        ))}
      </div>
    </section>
  );
}
