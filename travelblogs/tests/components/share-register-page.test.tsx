// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { LocaleProvider } from "../../src/utils/locale-context";

const getServerSession = vi.hoisted(() => vi.fn());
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
vi.mock("../../src/utils/db", () => ({
  prisma: { tripShareLink: { findUnique: findShareLink } },
}));
vi.mock("next/navigation", () => ({
  notFound,
  redirect,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

describe("Story 19.5 register page", () => {
  afterEach(() => {
    getServerSession.mockReset();
    findShareLink.mockReset();
    notFound.mockClear();
    redirect.mockClear();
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
