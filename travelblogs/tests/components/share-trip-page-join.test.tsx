// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { LocaleProvider } from "../../src/utils/locale-context";

const getServerSession = vi.hoisted(() => vi.fn());
const getShareViewerState = vi.hoisted(() => vi.fn());
const findShareLink = vi.hoisted(() => vi.fn());
const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
);
const redirect = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
);

vi.mock("next-auth", () => ({ getServerSession }));
vi.mock("../../src/utils/auth-options", () => ({ authOptions: {} }));
vi.mock("../../src/utils/comments", () => ({ getShareViewerState }));
vi.mock("../../src/utils/db", () => ({
  prisma: { tripShareLink: { findUnique: findShareLink } },
}));
vi.mock("next/navigation", () => ({
  notFound,
  redirect,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/cache", () => ({ unstable_noStore: () => undefined }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("../../src/components/trips/shared-trip-guard", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../src/components/trips/trip-map", () => ({ default: () => null }));
vi.mock("next/headers", () => ({
  headers: () => ({
    get: (key: string) => (key === "host" ? "localhost" : key === "x-forwarded-proto" ? "http" : null),
  }),
}));

const tripPayload = {
  trip: {
    id: "trip-1",
    title: "Norway",
    startDate: "2026-06-01T00:00:00.000Z",
    endDate: "2026-06-08T00:00:00.000Z",
    coverImageUrl: null,
  },
  entries: [],
};

describe("Story 19.5 share pages", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    getServerSession.mockReset();
    getShareViewerState.mockReset();
    findShareLink.mockReset();
    notFound.mockClear();
    redirect.mockClear();
  });

  describe("share trip page", () => {
    const renderTripPage = async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: tripPayload, error: null }))),
      );
      const { default: SharedTripPage } = await import("../../src/app/trips/share/[token]/page");
      const element = await SharedTripPage({ params: { token: "tok-1" } });
      render(<LocaleProvider>{element}</LocaleProvider>);
    };

    it("offers an anonymous visitor to create an account", async () => {
      getServerSession.mockResolvedValue(null);
      await renderTripPage();
      expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute(
        "href",
        "/trips/share/tok-1/register",
      );
      expect(getShareViewerState).not.toHaveBeenCalled();
    });

    it("offers a signed-in visitor without access to join", async () => {
      getServerSession.mockResolvedValue({ user: { id: "user-2" } });
      getShareViewerState.mockResolvedValue("signedIn");
      await renderTripPage();
      expect(getShareViewerState).toHaveBeenCalledWith("trip-1", "user-2");
      expect(screen.getByRole("button", { name: "Join this trip" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Create account" })).toBeNull();
    });

    it("shows a member no prompt", async () => {
      getServerSession.mockResolvedValue({ user: { id: "user-1" } });
      getShareViewerState.mockResolvedValue("member");
      await renderTripPage();
      expect(screen.queryByRole("button", { name: "Join this trip" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Create account" })).toBeNull();
    });
  });

  describe("register page", () => {
    const loadPage = async () => import("../../src/app/trips/share/[token]/register/page");

    it("is not indexed and sends no referrer", async () => {
      const { metadata } = await loadPage();
      expect(metadata.referrer).toBe("no-referrer");
      expect(metadata.robots).toMatchObject({ index: false });
    });

    it("renders the form with the trip title for a valid token", async () => {
      findShareLink.mockResolvedValue({ trip: { title: "Norway" } });
      getServerSession.mockResolvedValue(null);
      const { default: RegisterPage } = await loadPage();
      render(<LocaleProvider>{await RegisterPage({ params: { token: "tok-1" } })}</LocaleProvider>);
      expect(findShareLink).toHaveBeenCalledWith(expect.objectContaining({ where: { token: "tok-1" } }));
      expect(screen.getByRole("heading", { name: "Create an account" })).toBeInTheDocument();
      expect(screen.getByText('to read and comment on "Norway"')).toBeInTheDocument();
    });

    it("shows not found for an unknown or revoked token", async () => {
      findShareLink.mockResolvedValue(null);
      const { default: RegisterPage } = await loadPage();
      await expect(RegisterPage({ params: { token: "nope" } })).rejects.toThrow("NOT_FOUND");
    });

    it("sends a signed-in visitor back to the share page", async () => {
      findShareLink.mockResolvedValue({ trip: { title: "Norway" } });
      getServerSession.mockResolvedValue({ user: { id: "user-1" } });
      const { default: RegisterPage } = await loadPage();
      await expect(RegisterPage({ params: { token: "tok-1" } })).rejects.toThrow(
        "REDIRECT:/trips/share/tok-1",
      );
    });
  });
});
