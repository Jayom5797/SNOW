import { BUILD_TIME, formatUpdated } from "../lib/buildInfo.js";

/** The last line of a footer: the day, date and time this version of the site went live. Nothing is drawn when the build has no time. */
export default function UpdatedLine({ className = "" }) {
  const text = formatUpdated(BUILD_TIME);
  if (!text) return null;
  return (
    <p className={`updated-line ${className}`.trim()} data-testid="updated-line">
      <time dateTime={BUILD_TIME}>{text}</time>
    </p>
  );
}