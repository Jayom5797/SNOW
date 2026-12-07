// Small display helpers for the account pages. They only reshape data the
// backend already returned. Nothing here invents a value.

export function displayName(user) {
  return user?.name?.trim() || user?.email || "Your account";
}

export function initialOf(user) {
  const source = user?.name?.trim() || user?.email || "?";
  return source.charAt(0).toUpperCase();
}

// "2026-12-07T10:00:00Z" -> "7 December 2026". Returns "Unknown" for an empty or
// unreadable value (the backend leaves created_at empty when it could only read the JWT).
export function formatDate(value) {
  if (!value) return "Unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

const PROVIDERS = {
  credential: "Email and password",
  github: "GitHub",
};

export function providerLabel(providerId) {
  return PROVIDERS[providerId] ?? providerId;
}

// Reads a browser and system name out of a user-agent string. Order matters:
// Edge and Opera also say "Chrome", and Chrome also says "Safari".
export function describeDevice(userAgent) {
  if (!userAgent) return "Unknown device";
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\//.test(userAgent)
      ? "Opera"
      : /Firefox\//.test(userAgent)
        ? "Firefox"
        : /Chrome\//.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : "Browser";
  const system = /Windows/.test(userAgent)
    ? "Windows"
    : /Android/.test(userAgent)
      ? "Android"
      : /iPhone|iPad/.test(userAgent)
        ? "iOS"
        : /Mac OS X/.test(userAgent)
          ? "macOS"
          : /Linux/.test(userAgent)
            ? "Linux"
            : "";
  return system ? `${browser} on ${system}` : browser;
}
