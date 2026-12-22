import { afterEach, describe, expect, it, vi } from "vitest";

import { buildAppUrl, fillMailTemplate, toHeaderValue } from "../../src/utils/mail-template";

describe("fillMailTemplate", () => {
  it("replaces every known placeholder in one pass", () => {
    expect(fillMailTemplate("{{a}} and {{b}}", { a: "x", b: "y" })).toBe("x and y");
  });

  it("keeps unknown placeholders and never expands placeholders inside values", () => {
    expect(fillMailTemplate("{{a}} {{missing}} {{b}}", { a: "{{b}}", b: "$&" })).toBe(
      "{{b}} {{missing}} $&",
    );
  });
});

describe("toHeaderValue", () => {
  it("collapses all whitespace, line breaks included", () => {
    expect(toHeaderValue("  A\r\n  trip\tname ")).toBe("A trip name");
  });
});

describe("buildAppUrl", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns null when NEXTAUTH_URL is unset, blank or invalid", () => {
    vi.stubEnv("NEXTAUTH_URL", undefined as unknown as string);
    expect(buildAppUrl("/entries/1")).toBeNull();
    vi.stubEnv("NEXTAUTH_URL", "   ");
    expect(buildAppUrl("/entries/1")).toBeNull();
    vi.stubEnv("NEXTAUTH_URL", "not a url");
    expect(buildAppUrl("/entries/1")).toBeNull();
  });

  it("resolves the path against the host", () => {
    vi.stubEnv("NEXTAUTH_URL", " https://blogs.example.test/some/path/ ");
    expect(buildAppUrl("/entries/1")).toBe("https://blogs.example.test/entries/1");
  });
});
