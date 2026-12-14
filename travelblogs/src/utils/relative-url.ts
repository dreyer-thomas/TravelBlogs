/**
 * Reduces a redirect target to a same-origin relative path (`/path?query#hash`).
 *
 * Returns null for empty input, protocol-relative URLs (`//host`) and non-http(s) schemes
 * (`javascript:`, `data:` ...). Absolute http(s) URLs keep only their path, so a redirect can
 * never leave the site.
 */
export const toRelative = (url: string | null | undefined) => {
  if (!url) {
    return null;
  }

  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith("//")) {
    return null;
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  if (hasScheme && !/^https?:/i.test(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed, "http://localhost");
    const relative = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    // Dot segments can normalise to a protocol-relative path ("/.//evil.com" -> "//evil.com"),
    // which a browser or `new URL(target, origin)` resolves to another host.
    if (relative.startsWith("//")) {
      return null;
    }
    return relative.startsWith("/") ? relative : `/${relative}`;
  } catch {
    return null;
  }
};
