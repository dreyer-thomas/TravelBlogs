import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const getToken = vi.hoisted(() => vi.fn());

vi.mock("next-auth/jwt", () => ({
  getToken,
}));

import { proxy as middleware, config } from "../../../src/proxy";

const makeRequest = (path: string) => {
  return new NextRequest(new Request(`http://localhost${path}`));
};

const normalizeLocation = (location: string | null) => {
  if (!location) {
    return null;
  }
  const parsed = new URL(location, "http://localhost");
  return `${parsed.pathname}${parsed.search}`;
};

describe("middleware", () => {
  beforeEach(() => {
    getToken.mockReset();
  });

  it("redirects unauthenticated users from protected routes", async () => {
    getToken.mockResolvedValue(null);
    const response = await middleware(makeRequest("/trips"));
    expect(normalizeLocation(response?.headers.get("location") ?? null)).toBe(
      "/sign-in?callbackUrl=%2Ftrips",
    );
  });

  it("allows authenticated users through protected routes", async () => {
    getToken.mockResolvedValue({ sub: "creator" });
    const response = await middleware(makeRequest("/trips"));
    expect(response?.headers.get("x-middleware-next")).toBe("1");
  });

  it("redirects unauthenticated users from entry routes", async () => {
    getToken.mockResolvedValue(null);
    const response = await middleware(makeRequest("/entries/abc123"));
    expect(normalizeLocation(response?.headers.get("location") ?? null)).toBe(
      "/sign-in?callbackUrl=%2Fentries%2Fabc123",
    );
  });

  it("allows public access to shareable trip routes", async () => {
    getToken.mockResolvedValue(null);
    const response = await middleware(makeRequest("/trips/share/abc123"));
    expect(response?.headers.get("x-middleware-next")).toBe("1");
  });

  it("allows public access to shared entry routes", async () => {
    getToken.mockResolvedValue(null);
    const response = await middleware(
      makeRequest("/trips/share/abc123/entries/entry-1"),
    );
    expect(response?.headers.get("x-middleware-next")).toBe("1");
  });

  it("allows public access to the trip share preview image", async () => {
    getToken.mockResolvedValue(null);
    const response = await middleware(
      makeRequest("/trips/share/abc123/opengraph-image"),
    );
    expect(response?.headers.get("x-middleware-next")).toBe("1");
  });

  it("allows public access to the share registration page (Story 19.5)", async () => {
    getToken.mockResolvedValue(null);
    const response = await middleware(makeRequest("/trips/share/abc123/register"));
    expect(response?.headers.get("x-middleware-next")).toBe("1");
  });

  it("keeps other paths under a share token protected", async () => {
    getToken.mockResolvedValue(null);
    for (const path of ["/trips/share/abc123/register/extra", "/trips/share/abc123/registerx"]) {
      const response = await middleware(makeRequest(path));
      expect(response?.headers.get("x-middleware-next")).toBeNull();
    }
  });

  it("allows public access to the entry share preview image", async () => {
    getToken.mockResolvedValue(null);
    const response = await middleware(
      makeRequest("/trips/share/abc123/entries/entry-1/opengraph-image"),
    );
    expect(response?.headers.get("x-middleware-next")).toBe("1");
  });

  it("redirects unauthenticated users from trip management routes", async () => {
    getToken.mockResolvedValue(null);
    const response = await middleware(makeRequest("/trips/abc123"));
    expect(normalizeLocation(response?.headers.get("location") ?? null)).toBe(
      "/sign-in?callbackUrl=%2Ftrips%2Fabc123",
    );
  });

  it("redirects must-change users to the password page", async () => {
    getToken.mockResolvedValue({ sub: "viewer", mustChangePassword: true });
    const response = await middleware(makeRequest("/trips"));
    expect(normalizeLocation(response?.headers.get("location") ?? null)).toBe(
      "/account/password?callbackUrl=%2Ftrips",
    );
  });

  it("allows must-change users to access the password page", async () => {
    getToken.mockResolvedValue({ sub: "viewer", mustChangePassword: true });
    const response = await middleware(makeRequest("/account/password"));
    expect(response?.headers.get("x-middleware-next")).toBe("1");
  });

  it("redirects must-change users away from protected APIs", async () => {
    getToken.mockResolvedValue({ sub: "viewer", mustChangePassword: true });
    const response = await middleware(makeRequest("/api/trips?view=all"));
    expect(normalizeLocation(response?.headers.get("location") ?? null)).toBe(
      "/account/password?callbackUrl=%2Fapi%2Ftrips%3Fview%3Dall",
    );
  });

  it("allows must-change users to reach auth APIs", async () => {
    getToken.mockResolvedValue({ sub: "viewer", mustChangePassword: true });
    const response = await middleware(makeRequest("/api/auth/session"));
    expect(response?.headers.get("x-middleware-next")).toBe("1");
  });

  it("allows must-change users to reach password update API", async () => {
    getToken.mockResolvedValue({ sub: "viewer", mustChangePassword: true });
    const response = await middleware(
      makeRequest("/api/users/user-1/password"),
    );
    expect(response?.headers.get("x-middleware-next")).toBe("1");
  });

  // Deliberately an exact snapshot rather than a hand-rolled model of Next's
  // matcher syntax: any reimplementation here would understand only the
  // `/:path*` form and silently mis-model object matchers, plain `:id` params
  // or negative lookaheads. Pinning the list instead forces whoever changes it
  // to come back and re-check that /impressum and /datenschutz stay outside the
  // proxy.
  it("matches / and /sign-in but keeps the legal pages outside the proxy matcher", () => {
    expect(config.matcher).toEqual([
      "/",
      "/sign-in",
      "/trips/:path*",
      "/entries/:path*",
      "/account/:path*",
      "/api/:path*",
    ]);
  });

  it.each(["/impressum", "/datenschutz"])(
    "treats %s as public if a future matcher lets it through",
    async (path) => {
      getToken.mockResolvedValue(null);
      const response = await middleware(makeRequest(path));
      expect(response?.headers.get("x-middleware-next")).toBe("1");
      expect(response?.headers.get("location")).toBeNull();
    },
  );

  // Documents a live gap rather than a guarantee: the matcher keeps the proxy
  // off /datenschutz entirely, so this redirect never fires in production. If
  // the matcher is ever widened, a signed-in user with mustChangePassword would
  // be bounced off the privacy policy -- which anonymous readers, the people
  // the page is for, would never notice. Whoever widens it should see this.
  it("would bounce must-change users off the privacy policy if matched", async () => {
    getToken.mockResolvedValue({ sub: "viewer", mustChangePassword: true });
    const response = await middleware(makeRequest("/datenschutz"));
    expect(normalizeLocation(response?.headers.get("location") ?? null)).toBe(
      "/account/password?callbackUrl=%2Fdatenschutz",
    );
  });

  // Story 18.2: the account-link pages sit outside the matcher, but are pinned public
  // in case it is ever widened; the APIs are matched, so they must pass for anonymous and must-change users.
  it.each([
    "/forgot-password",
    "/set-password",
    "/api/password-resets",
    "/api/account-tokens/redeem",
  ])("lets an anonymous visitor reach %s", async (path) => {
    getToken.mockResolvedValue(null);
    const response = await middleware(makeRequest(path));
    expect(response?.headers.get("x-middleware-next")).toBe("1");
    expect(response?.headers.get("location")).toBeNull();
  });

  it.each([
    "/forgot-password",
    "/set-password",
    "/api/password-resets",
    "/api/account-tokens/redeem",
  ])("lets a must-change user reach %s", async (path) => {
    getToken.mockResolvedValue({ sub: "viewer", mustChangePassword: true });
    const response = await middleware(makeRequest(path));
    expect(response?.headers.get("x-middleware-next")).toBe("1");
    expect(response?.headers.get("location")).toBeNull();
  });

  it("preserves query params in callbackUrl", async () => {
    getToken.mockResolvedValue(null);
    const response = await middleware(makeRequest("/trips?source=share"));
    expect(normalizeLocation(response?.headers.get("location") ?? null)).toBe(
      "/sign-in?callbackUrl=%2Ftrips%3Fsource%3Dshare",
    );
  });

  // Signed-in visitors of the root or the bare sign-in form skip the form; without this the site
  // looks signed out on every visit although the session cookie is valid.
  describe("signed-in visitors of / and /sign-in", () => {
    const expectRedirect = (response: Response | undefined, expected: string) => {
      const location = response?.headers.get("location") ?? null;
      expect(location).not.toBeNull();
      expect(new URL(location as string).origin).toBe("http://localhost");
      expect(normalizeLocation(location)).toBe(expected);
      expect(response?.headers.get("cache-control")).toBe("private, no-store");
    };

    const expectPassThrough = (response: Response | undefined) => {
      expect(response?.headers.get("x-middleware-next")).toBe("1");
      expect(response?.headers.get("location")).toBeNull();
    };

    it.each(["/", "/sign-in", "/?callbackUrl=%2Ftrips%2Fabc", "/?callbackUrl=https%3A%2F%2Fevil.com"])(
      "redirects %s to /trips",
      async (path) => {
        getToken.mockResolvedValue({ sub: "creator" });
        expectRedirect(await middleware(makeRequest(path)), "/trips");
      },
    );

    it.each(["/", "/sign-in"])("redirects HEAD %s to /trips", async (path) => {
      getToken.mockResolvedValue({ sub: "creator" });
      const response = await middleware(
        new NextRequest(new Request(`http://localhost${path}`, { method: "HEAD" })),
      );
      expectRedirect(response, "/trips");
    });

    // Pages send inactive accounts to /sign-in?callbackUrl=…, and the invitation and reset flows land
    // on /sign-in?… so another person can sign in: these must show the form, never loop or bounce.
    it.each([
      "/sign-in?callbackUrl=%2Ftrips%2Fabc",
      "/sign-in?callbackUrl=%2Fsign-in",
      "/sign-in?passwordReset=1",
      "/sign-in?invitationAccepted=1",
      "/sign-in?error=ACCOUNT_INACTIVE",
      "/sign-in?utm_source=mail",
    ])("shows the form to a signed-in visitor of %s", async (path) => {
      getToken.mockResolvedValue({ sub: "creator" });
      expectPassThrough(await middleware(makeRequest(path)));
    });

    it.each(["/", "/sign-in"])(
      "sends a must-change user from %s to the password page",
      async (path) => {
        getToken.mockResolvedValue({ sub: "viewer", mustChangePassword: true });
        expectRedirect(await middleware(makeRequest(path)), "/account/password");
      },
    );

    it("lets a must-change user reach /sign-in with a callbackUrl", async () => {
      getToken.mockResolvedValue({ sub: "viewer", mustChangePassword: true });
      expectPassThrough(await middleware(makeRequest("/sign-in?callbackUrl=%2Ftrips")));
    });

    it.each(["/", "/sign-in", "/sign-in?passwordReset=1", "/sign-in?invitationAccepted=1"])(
      "lets an anonymous visitor reach %s",
      async (path) => {
        getToken.mockResolvedValue(null);
        expectPassThrough(await middleware(makeRequest(path)));
      },
    );

    it.each(["/", "/sign-in"])("does not redirect POST %s", async (path) => {
      getToken.mockResolvedValue({ sub: "creator" });
      const response = await middleware(
        new NextRequest(new Request(`http://localhost${path}`, { method: "POST" })),
      );
      expectPassThrough(response);
    });
  });
});
