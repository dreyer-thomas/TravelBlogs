// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import ShareJoinPrompt from "../../../src/components/trips/share-join-prompt";
import { LocaleProvider } from "../../../src/utils/locale-context";

const push = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("ShareJoinPrompt (Story 19.5)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    push.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const renderPrompt = (
    props: Partial<Parameters<typeof ShareJoinPrompt>[0]> = {},
    locale: "en" | "de" = "en",
  ) =>
    render(
      <LocaleProvider initialLocale={locale}>
        <ShareJoinPrompt token="tok-1" viewer="anonymous" {...props} />
      </LocaleProvider>,
    );

  it("offers an anonymous visitor to create an account or sign in", () => {
    renderPrompt();
    expect(screen.getByText("Want to comment? Create an account or sign in.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute(
      "href",
      "/trips/share/tok-1/register",
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/sign-in?callbackUrl=${encodeURIComponent("/trips/share/tok-1")}`,
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("speaks German", () => {
    renderPrompt({}, "de");
    expect(screen.getByRole("link", { name: "Konto anlegen" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Anmelden" })).toBeInTheDocument();
  });

  it("renders nothing for a member", () => {
    const { container } = renderPrompt({ viewer: "member" });
    expect(container).toBeEmptyDOMElement();
  });

  it("joins a signed-in visitor and opens the trip", async () => {
    fetchMock.mockResolvedValue(json(200, { data: { tripId: "trip-9", joined: true }, error: null }));
    renderPrompt({ viewer: "signedIn" });
    expect(screen.getByText("You are signed in but not yet a reader of this trip.")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Join this trip" }));

    expect(screen.getByRole("button", { name: "Joining…" })).toBeDisabled();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/trips/trip-9"));
    expect(fetchMock).toHaveBeenCalledWith("/api/trips/share/tok-1/join", { method: "POST" });
  });

  it("goes to redirectTo when given", async () => {
    fetchMock.mockResolvedValue(json(200, { data: { tripId: "trip-9", joined: false }, error: null }));
    renderPrompt({ viewer: "signedIn", redirectTo: "/entries/e-1" });
    fireEvent.click(screen.getByRole("button", { name: "Join this trip" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/entries/e-1"));
  });

  it("explains a revoked link and other failures", async () => {
    fetchMock.mockResolvedValueOnce(json(404, { data: null, error: { code: "NOT_FOUND" } }));
    renderPrompt({ viewer: "signedIn" });
    fireEvent.click(screen.getByRole("button", { name: "Join this trip" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This share link is no longer valid.");

    fetchMock.mockResolvedValueOnce(json(500, { data: null, error: { code: "X" } }));
    fireEvent.click(screen.getByRole("button", { name: "Join this trip" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("You could not join this trip."),
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Join this trip" })).not.toBeDisabled();
  });

  it("sends a visitor whose session expired to sign-in and back", async () => {
    window.history.pushState({}, "", "/trips/share/tok-1/entries/e-1");
    fetchMock.mockResolvedValue(json(401, { data: null, error: { code: "UNAUTHORIZED" } }));
    renderPrompt({ viewer: "signedIn" });
    fireEvent.click(screen.getByRole("button", { name: "Join this trip" }));
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(
        `/sign-in?callbackUrl=${encodeURIComponent("/trips/share/tok-1/entries/e-1")}`,
      ),
    );
  });
});
