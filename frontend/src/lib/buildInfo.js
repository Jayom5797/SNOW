// When this version of the site was built (and so, on Amplify, when it went live). The build writes it into the page through vite's `define`.
export const BUILD_TIME = import.meta.env.SNOW_BUILD_TIME || "";

/**
 * "Updated Wednesday, 30 December 2026, 21:37 IST": the day, the date and the time, in the reader's own time zone. An empty or unreadable time gives "".
 * @param {string} iso an ISO time
 * @param {{locale?: string, timeZone?: string}} [options] the reader's locale and zone by default (tests pass their own)
 */
export function formatUpdated(iso, { locale = "en-GB", timeZone } = {}) {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return "";
  const text = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZoneName: "short", ...(timeZone ? { timeZone } : {}) }).format(date);
  return `Updated ${text}`;
}