// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import EntryComments from "../../../src/components/entries/entry-comments";
import { LocaleProvider } from "../../../src/utils/locale-context";
import { mockAppFetch } from "../mock-app-fetch";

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

const renderComments = () =>
  render(
    <LocaleProvider initialLocale="en">
      <EntryComments entryId="entry-1" />
    </LocaleProvider>,
  );

describe("EntryComments", () => {
  const originalFetch = globalThis.fetch;
  let postHandler: (init?: RequestInit) => Response;
  let existing: Comment[];

  beforeEach(() => {
    existing = [];
    postHandler = () => json({ data: null, error: { code: "X", message: "x" } }, 500);
    globalThis.fetch = mockAppFetch((url, init) => {
      if (url.endsWith("/api/entries/entry-1/comments") && init?.method === "POST") {
        return postHandler(init);
      }
      if (url.endsWith("/api/entries/entry-1/comments")) {
        return json({ data: { comments: existing }, error: null });
      }
      return json({ data: null, error: { code: "NOT_FOUND", message: "nope" } }, 404);
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("shows the empty state", async () => {
    renderComments();
    expect(await screen.findByText("No comments yet.")).toBeInTheDocument();
  });

  it("lists comments with author, private badge and replies under their parent", async () => {
    existing = [
      comment({ id: "c-1", text: "Public tip" }),
      comment({
        id: "c-2",
        visibility: "private",
        text: "Private question",
        author: { id: "reader-b", name: "Lina", isTripOwner: false },
      }),
      comment({
        id: "c-3",
        parentId: "c-2",
        visibility: "private",
        text: "An answer",
        author: { id: "creator", name: null, isTripOwner: true },
      }),
    ];
    renderComments();

    const list = await screen.findByRole("list", { name: "Comments" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("Eva")).toBeInTheDocument();
    expect(within(items[0]).queryByText("private")).not.toBeInTheDocument();
    expect(within(items[1]).getByText("Lina")).toBeInTheDocument();
    expect(within(items[1]).getAllByText("private").length).toBeGreaterThan(0);
    // The reply sits inside its parent's item, with the author fallback name.
    expect(within(items[1]).getByText("An answer")).toBeInTheDocument();
    expect(within(items[1]).getByText("Author")).toBeInTheDocument();
  });

  it("renders HTML literally and keeps line breaks", async () => {
    existing = [comment({ text: "<b>bold</b>\nsecond line" })];
    const { container } = renderComments();

    const text = await screen.findByText(/<b>bold<\/b>/);
    expect(text.textContent).toBe("<b>bold</b>\nsecond line");
    expect(text.className).toContain("whitespace-pre-line");
    expect(container.querySelector("b")).toBeNull();
  });

  it("posts a comment with the chosen visibility and appends it", async () => {
    let sent: unknown = null;
    postHandler = (init) => {
      sent = JSON.parse(String(init?.body));
      return json(
        {
          data: { comment: comment({ id: "new", visibility: "private", text: "Nice place" }) },
          error: null,
        },
        201,
      );
    };
    renderComments();
    await screen.findByText("No comments yet.");

    const textarea = screen.getByLabelText("Your comment");
    const submit = screen.getByRole("button", { name: "Post comment" });
    expect(submit).toBeDisabled();
    expect(screen.getByLabelText("Everyone")).toBeChecked();

    fireEvent.change(textarea, { target: { value: "Nice place" } });
    fireEvent.click(screen.getByLabelText("Only the authors"));
    expect(screen.getByText("10 / 2000")).toBeInTheDocument();
    fireEvent.click(submit);

    expect(await screen.findByText("Nice place")).toBeInTheDocument();
    expect(sent).toEqual({ text: "Nice place", visibility: "private" });
    expect(textarea).toHaveValue("");
    expect(screen.getByLabelText("Everyone")).toBeChecked();
  });

  it("shows the too-long error and keeps the text", async () => {
    postHandler = () =>
      json(
        {
          data: null,
          error: {
            code: "VALIDATION_ERROR",
            message: "Comment must be 2000 characters or fewer.",
          },
        },
        400,
      );
    renderComments();
    await screen.findByText("No comments yet.");

    const textarea = screen.getByLabelText("Your comment");
    const tooLong = "a".repeat(2001);
    fireEvent.change(textarea, { target: { value: tooLong } });
    fireEvent.click(screen.getByRole("button", { name: "Post comment" }));

    expect(
      await screen.findByText("Comments can be at most 2000 characters long."),
    ).toBeInTheDocument();
    expect(textarea).toHaveValue(tooLong);
  });

  it("shows a generic error and keeps the text when posting fails", async () => {
    renderComments();
    await screen.findByText("No comments yet.");

    const textarea = screen.getByLabelText("Your comment");
    fireEvent.change(textarea, { target: { value: "Hello there" } });
    fireEvent.click(screen.getByRole("button", { name: "Post comment" }));

    expect(
      await screen.findByText("Your comment could not be posted. Please try again."),
    ).toBeInTheDocument();
    expect(textarea).toHaveValue("Hello there");
  });

  it("shows a load error and no form when the list cannot be loaded", async () => {
    globalThis.fetch = mockAppFetch(() =>
      json({ data: null, error: { code: "FORBIDDEN", message: "no" } }, 403),
    ) as typeof fetch;
    renderComments();
    await waitFor(() =>
      expect(screen.getByText("Comments could not be loaded.")).toBeInTheDocument(),
    );
    expect(screen.queryByLabelText("Your comment")).not.toBeInTheDocument();
  });

  it("shows no form while the list is still loading", () => {
    globalThis.fetch = mockAppFetch(() => new Promise<Response>(() => {})) as typeof fetch;
    renderComments();
    expect(screen.getByText("Loading comments...")).toBeInTheDocument();
    expect(screen.queryByLabelText("Your comment")).not.toBeInTheDocument();
  });

  it.each([
    [401, "Your session has expired. Please sign in again; your text is kept here until you leave the page."],
    [403, "You can no longer comment on this trip."],
  ])("maps a %i on post to its own message and keeps the text", async (status, message) => {
    postHandler = () =>
      json({ data: null, error: { code: status === 401 ? "UNAUTHORIZED" : "FORBIDDEN", message: "x" } }, status);
    renderComments();
    await screen.findByText("No comments yet.");

    const textarea = screen.getByLabelText("Your comment");
    fireEvent.change(textarea, { target: { value: "Still here" } });
    fireEvent.click(screen.getByRole("button", { name: "Post comment" }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(textarea).toHaveValue("Still here");
  });

  it("sends only one request for a double submit in the same tick", async () => {
    let posts = 0;
    postHandler = () => {
      posts += 1;
      return json({ data: { comment: comment({ id: "once", text: "Once" }) }, error: null }, 201);
    };
    renderComments();
    await screen.findByText("No comments yet.");

    fireEvent.change(screen.getByLabelText("Your comment"), { target: { value: "Once" } });
    const form = screen.getByRole("button", { name: "Post comment" }).closest("form")!;
    // Both submits inside one act(): React cannot re-render in between, as with a real double
    // click in the same tick, so only the ref guard can stop the second request.
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(await screen.findByText("Once")).toBeInTheDocument();
    expect(posts).toBe(1);
  });

  it("names the administrators in the private-visibility hint", async () => {
    renderComments();
    await screen.findByText("No comments yet.");
    expect(
      screen.getByText("Only you, the trip author, the co-authors and the administrators."),
    ).toBeInTheDocument();
  });
});
