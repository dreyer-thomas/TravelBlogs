// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import SharedEntryComments from "../../../src/components/entries/shared-entry-comments";
import { LocaleProvider } from "../../../src/utils/locale-context";
import { mockAppFetch } from "../mock-app-fetch";

vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

type Comment = {
  id: string;
  entryId: string;
  parentId: string | null;
  visibility: "public" | "private";
  text: string;
  createdAt: string;
  author: { id: string; name: string | null; isTripOwner: boolean };
};

const comment = (overrides: Partial<Comment>): Comment => ({
  id: "c-1",
  entryId: "entry-1",
  parentId: null,
  visibility: "public",
  text: "Hello",
  createdAt: "2026-06-02T10:00:00.000Z",
  author: { id: "reader-a", name: "Eva", isTripOwner: false },
  ...overrides,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const renderShared = (
  viewer: "anonymous" | "member" | "signedIn",
  locale: "en" | "de" = "en",
) =>
  render(
    <LocaleProvider initialLocale={locale}>
      <SharedEntryComments token="tok-1" entryId="entry-1" viewer={viewer} />
    </LocaleProvider>,
  );

describe("SharedEntryComments", () => {
  const originalFetch = globalThis.fetch;
  let respond: () => Response;
  let requestedUrls: string[];

  beforeEach(() => {
    requestedUrls = [];
    respond = () => json({ data: { comments: [] }, error: null });
    globalThis.fetch = mockAppFetch((url) => {
      requestedUrls.push(url);
      if (url.endsWith("/api/trips/share/tok-1/entries/entry-1/comments")) {
        return respond();
      }
      return json({ data: null, error: { code: "NOT_FOUND", message: "nope" } }, 404);
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("loads from the share comments API, never the authenticated one", async () => {
    renderShared("member");
    await screen.findByText("No comments yet.");
    expect(requestedUrls).toEqual(["/api/trips/share/tok-1/entries/entry-1/comments"]);
  });

  it("lists comments with author, fallback name and replies, as plain text", async () => {
    respond = () =>
      json({
        data: {
          comments: [
            comment({ id: "c-1", text: "<b>x</b>\nsecond line" }),
            comment({
              id: "c-2",
              parentId: "c-1",
              text: "Answer",
              author: { id: "creator", name: null, isTripOwner: true },
            }),
          ],
        },
        error: null,
      });
    renderShared("anonymous");

    const list = await screen.findByRole("list", { name: "Comments" });
    expect(list).toHaveTextContent("Eva");
    expect(list).toHaveTextContent("Author");
    expect(list.querySelector("b")).toBeNull();
    const text = screen.getByText((_, element) => element?.tagName === "P" && element.textContent === "<b>x</b>\nsecond line");
    expect(text).toHaveClass("whitespace-pre-line");
    expect(screen.getByText("Answer").closest("div.ml-6")).not.toBeNull();
  });

  it("shows the empty state", async () => {
    renderShared("anonymous");
    expect(await screen.findByText("No comments yet.")).toBeInTheDocument();
  });

  it("shows the load error and still the sign-in prompt", async () => {
    respond = () => json({ data: null, error: { code: "X", message: "x" } }, 500);
    renderShared("anonymous");
    expect(await screen.findByText("Comments could not be loaded.")).toBeInTheDocument();
    expect(screen.getByText("Sign in to comment.")).toBeInTheDocument();
  });

  it("invites an anonymous visitor to sign in and come back to this share page", async () => {
    renderShared("anonymous");
    await screen.findByText("No comments yet.");
    expect(screen.getByText("Sign in to comment.")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Sign in" });
    expect(link).toHaveAttribute(
      "href",
      `/sign-in?callbackUrl=${encodeURIComponent("/trips/share/tok-1/entries/entry-1")}`,
    );
    expect(screen.queryByRole("link", { name: "Open in TravelBlogs to comment" })).toBeNull();
  });

  it("links a member to the entry in the app, without the sign-in prompt", async () => {
    renderShared("member");
    await screen.findByText("No comments yet.");
    expect(screen.getByRole("link", { name: "Open in TravelBlogs to comment" })).toHaveAttribute(
      "href",
      "/entries/entry-1",
    );
    expect(screen.queryByText("Sign in to comment.")).toBeNull();
  });

  it("shows neither prompt nor link to a signed-in visitor without access", async () => {
    renderShared("signedIn");
    await screen.findByText("No comments yet.");
    expect(screen.queryByText("Sign in to comment.")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("never renders a comment form", async () => {
    for (const viewer of ["anonymous", "member", "signedIn"] as const) {
      const { container, unmount } = renderShared(viewer);
      await screen.findByText("No comments yet.");
      expect(container.querySelector("form")).toBeNull();
      expect(container.querySelector("textarea")).toBeNull();
      unmount();
    }
  });

  it("shows author-side badges but no Reply or Delete actions (Story 19.3)", async () => {
    respond = () =>
      json({
        data: {
          comments: [
            comment({ id: "c-1", text: "Question" }),
            comment({
              id: "c-2",
              parentId: "c-1",
              text: "Owner answer",
              author: { id: "owner", name: "Tommy", isTripOwner: true },
            }),
            comment({
              id: "c-3",
              parentId: "c-1",
              text: "Contributor answer",
              author: { id: "lena", name: "Lena", isTripOwner: false, isContributor: true } as Comment["author"],
            }),
          ],
          // A viewer block must never turn the share page into a moderation page.
          viewer: { id: "owner", canReply: true, canModerate: true },
        },
        error: null,
      });
    renderShared("member");
    await screen.findByText("Owner answer");
    expect(screen.getByText("Trip author")).toBeInTheDocument();
    expect(screen.getByText("Co-author")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("speaks German", async () => {
    renderShared("anonymous", "de");
    expect(await screen.findByText("Melde dich an, um zu kommentieren.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Anmelden" })).toBeInTheDocument();
  });
});
