/**
 * Small helpers shared by the plain-text account and notification mails (Stories 18.4, 19.4).
 */

/**
 * One pass with a function replacement: `$&` in a typed name stays literal, and placeholder-looking
 * text inside a value (a comment may contain `{{url}}`) is never expanded again.
 */
export const fillMailTemplate = (template: string, values: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match);

/** A header must never carry a line break: collapse all whitespace into single spaces. */
export const toHeaderValue = (value: string) => value.replace(/\s+/g, " ").trim();

/**
 * An absolute link into the authenticated app, built from `NEXTAUTH_URL`. Null when it is unset or
 * not a valid URL, so no mail goes out with a broken link.
 */
export const buildAppUrl = (path: string): string | null => {
  const base = process.env.NEXTAUTH_URL?.trim();
  if (!base) {
    return null;
  }
  try {
    return new URL(path, base).toString();
  } catch {
    return null;
  }
};
