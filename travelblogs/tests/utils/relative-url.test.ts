import { describe, expect, it } from "vitest";

import { toRelative } from "../../src/utils/relative-url";

describe("toRelative", () => {
  it.each([
    ["/trips", "/trips"],
    ["/trips/abc?view=all#top", "/trips/abc?view=all#top"],
    ["  /trips  ", "/trips"],
    ["trips", "/trips"],
    ["https://evil.com/x?y=1", "/x?y=1"],
    ["HTTP://evil.com", "/"],
    ["/\t/evil.com", "/"],
    ["\\\\evil.com", "/"],
    ["/\\evil.com", "/"],
    ["https:/\\evil.com", "/"],
    ["/%2F/evil.com", "/%2F/evil.com"],
  ])("reduces %j to %j", (input, expected) => {
    expect(toRelative(input)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    "",
    "   ",
    "//evil.com",
    "//evil.com/path",
    "javascript:alert(1)",
    "data:text/html,hi",
    "mailto:a@b.c",
    "/.//evil.com",
    "/..//evil.com",
    "https://x//evil.com",
    "/.\\/evil.com",
  ])("rejects %s", (input) => {
    expect(toRelative(input)).toBeNull();
  });
});
