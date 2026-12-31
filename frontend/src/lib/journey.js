// The journey of a project, from its commit history on GitHub. Every sentence is written here from the numbers GitHub returns, so
// nothing is guessed: a part that the history does not support is left out.
const day = (iso) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
const firstLine = (message) => String(message ?? "").split("\n")[0].replace(/[\u2013\u2014]/g, "-").trim().slice(0, 60);
const REWRITE_LINES = 500;

/**
 * @param {object} history
 * @param {{date: string, message: string}|null} history.first
 * @param {{date: string, message: string}|null} history.latest
 * @param {number|null} history.count   commits on the default branch
 * @param {Array<{week: number, total: number}>} [history.activity]  the last year, week starts in seconds
 * @param {Array<[number, number, number]>} [history.frequency]     [week, added, removed (negative)]
 * @returns {string[]} up to four sentences, oldest first
 */
export function journeyFrom({ first, latest, count = null, activity = [], frequency = [] } = {}) {
  const out = [];
  if (first?.date) out.push(`First commit on ${day(first.date)}: "${firstLine(first.message)}".`);
  const busiest = [...(activity ?? [])].sort((a, b) => b.total - a.total)[0];
  if (busiest?.total > 1) out.push(`Busiest week of the last year: ${day(busiest.week * 1000)}, with ${busiest.total} commits.`);
  const rewrite = [...(frequency ?? [])].filter(([, added, removed]) => -removed >= REWRITE_LINES && -removed >= added * 0.4).sort((a, b) => a[2] - b[2])[0];
  if (rewrite) out.push(`Big rewrite in the week of ${day(rewrite[0] * 1000)}: ${-rewrite[2]} lines removed, ${rewrite[1]} added.`);
  if (latest?.date && latest.date !== first?.date) out.push(`Latest commit on ${day(latest.date)}${count ? `, number ${count}` : ""}: "${firstLine(latest.message)}".`);
  return out;
}

const lastPage = (link) => Number(/[?&]page=(\d+)>;\s*rel="last"/.exec(link ?? "")?.[1] ?? 1);
const commitOf = (item) => (item?.commit ? { date: item.commit.author?.date ?? item.commit.committer?.date, message: item.commit.message } : null);

/** Reads the history of a public repository from the person's browser. Throws with a plain sentence when GitHub will not answer. */
export async function fetchHistory(owner, name, { fetchImpl = (...args) => fetch(...args), wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const head = await fetchImpl(`${base}/commits?per_page=1`);
  if (!head.ok) throw new Error(head.status === 403 || head.status === 429 ? "GitHub is busy for your address. Try again in an hour." : "GitHub did not give the history of this project.");
  const latest = commitOf((await head.json())[0]);
  const count = lastPage(head.headers.get("link"));
  let first = latest;
  if (count > 1) {
    const tail = await fetchImpl(`${base}/commits?per_page=1&page=${count}`);
    if (tail.ok) first = commitOf((await tail.json())[0]);
  }
  // GitHub answers 202 while it counts; two tries, then these parts are left out.
  const stats = async (kind) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await fetchImpl(`${base}/stats/${kind}`);
      if (response.status !== 202) return response.ok ? response.json() : [];
      await wait(1500);
    }
    return [];
  };
  return { first, latest, count, activity: await stats("commit_activity"), frequency: await stats("code_frequency") };
}