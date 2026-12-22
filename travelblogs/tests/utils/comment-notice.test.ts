import { afterEach, describe, expect, it, vi } from "vitest";

import { buildEntryUrl, quoteMailText } from "../../src/utils/comment-notice";

describe("buildEntryUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns null when NEXTAUTH_URL is unset, blank or invalid", () => {
    vi.stubEnv("NEXTAUTH_URL", undefined as unknown as string);
    expect(buildEntryUrl("entry-1")).toBeNull();
    vi.stubEnv("NEXTAUTH_URL", "   ");
    expect(buildEntryUrl("entry-1")).toBeNull();
    vi.stubEnv("NEXTAUTH_URL", "not a url");
    expect(buildEntryUrl("entry-1")).toBeNull();
  });

  it("builds the authenticated entry URL from the host, ignoring a trailing slash or path", () => {
    vi.stubEnv("NEXTAUTH_URL", "https://blogs.example.test/");
    expect(buildEntryUrl("entry-1")).toBe("https://blogs.example.test/entries/entry-1");
    vi.stubEnv("NEXTAUTH_URL", "https://blogs.example.test/app/");
    expect(buildEntryUrl("entry-1")).toBe("https://blogs.example.test/entries/entry-1");
  });

  it("encodes the id", () => {
    vi.stubEnv("NEXTAUTH_URL", "https://blogs.example.test");
    expect(buildEntryUrl("a/b?c")).toBe("https://blogs.example.test/entries/a%2Fb%3Fc");
  });
});

describe("quoteMailText", () => {
  it("prefixes every line, keeps empty lines as a bare marker and handles CRLF", () => {
    expect(quoteMailText("one\r\n\r\ntwo")).toBe("> one\n>\n> two");
    expect(quoteMailText("single")).toBe("> single");
  });
});
