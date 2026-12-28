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

const openComposer = () =>
  fireEvent.click(screen.getByRole("button", { name: "Write a comment" }));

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

    openComposer();
    const dialog = screen.getByRole("dialog", { name: "Write a comment" });
    const textarea = within(dialog).getByLabelText("Your comment");
    expect(textarea).toHaveFocus();
    const submit = within(dialog).getByRole("button", { name: "Post comment" });
    expect(submit).toBeDisabled();
    expect(screen.getByLabelText("Everyone")).toBeChecked();

    fireEvent.change(textarea, { target: { value: "Nice place" } });
    fireEvent.click(screen.getByLabelText("Only the authors"));
    expect(screen.getByText("10 / 2000")).toBeInTheDocument();
    fireEvent.click(submit);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("Nice place")).toBeInTheDocument();
    expect(sent).toEqual({ text: "Nice place", visibility: "private" });
    // The window closes after posting; reopened, it starts fresh.
    expect(screen.queryByRole("dialog")).toBeNull();
    openComposer();
    expect(screen.getByLabelText("Your comment")).toHaveValue("");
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

    openComposer();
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

    openComposer();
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
    expect(screen.queryByRole("button", { name: "Write a comment" })).toBeNull();
  });

  it("shows no form while the list is still loading", () => {
    globalThis.fetch = mockAppFetch(() => new Promise<Response>(() => {})) as typeof fetch;
    renderComments();
    expect(screen.getByText("Loading comments...")).toBeInTheDocument();
    expect(screen.queryByLabelText("Your comment")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Write a comment" })).toBeNull();
  });

  it.each([
    [401, "Your session has expired. Please sign in again; your text is kept here until you leave the page."],
    [403, "You can no longer comment on this trip."],
  ])("maps a %i on post to its own message and keeps the text", async (status, message) => {
    postHandler = () =>
      json({ data: null, error: { code: status === 401 ? "UNAUTHORIZED" : "FORBIDDEN", message: "x" } }, status);
    renderComments();
    await screen.findByText("No comments yet.");

    openComposer();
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

    openComposer();
    fireEvent.change(screen.getByLabelText("Your comment"), { target: { value: "Once" } });
    const form = screen.getByRole("button", { name: "Post comment" }).closest("form")!;
    // Both submits inside one act(): React cannot re-render in between, as with a real double
    // click in the same tick, so only the ref guard can stop the second request.
    act(() => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("Once")).toBeInTheDocument();
    expect(posts).toBe(1);
  });

  it("shows only a button below the list and keeps the draft when the window is closed", async () => {
    renderComments();
    await screen.findByText("No comments yet.");
    expect(screen.queryByLabelText("Your comment")).toBeNull();

    openComposer();
    fireEvent.change(screen.getByLabelText("Your comment"), { target: { value: "Half written" } });
    fireEvent.click(screen.getByLabelText("Only the authors"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Your draft is still here.")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Write a comment" })).toHaveFocus(),
    );

    openComposer();
    expect(screen.getByLabelText("Your comment")).toHaveValue("Half written");
    expect(screen.getByLabelText("Only the authors")).toBeChecked();
  });

  it("closes the window with Escape and the close button", async () => {
    renderComments();
    await screen.findByText("No comments yet.");

    openComposer();
    fireEvent.keyDown(screen.getByLabelText("Your comment"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    openComposer();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("names the administrators in the private-visibility hint", async () => {
    renderComments();
    await screen.findByText("No comments yet.");
    openComposer();
    expect(
      screen.getByText("Only you, the trip author, the co-authors and the administrators."),
    ).toBeInTheDocument();
  });
});

describe("EntryComments replies and deletion (Story 19.3)", () => {
  const originalFetch = globalThis.fetch;
  type Viewer = { id: string; canReply: boolean; canModerate: boolean };
  let existing: Comment[];
  let viewer: Viewer | undefined;
  let posted: unknown[];
  let postHandler: (payload: { text: string; parentId?: string; visibility: string }) => Response;
  let deleteHandler: (id: string) => Response;
  let deleted: string[];

  const reader: Viewer = { id: "reader-a", canReply: false, canModerate: false };
  const owner: Viewer = { id: "owner-1", canReply: true, canModerate: true };
  const contributor: Viewer = { id: "contrib-1", canReply: true, canModerate: false };

  beforeEach(() => {
    existing = [];
    viewer = undefined;
    posted = [];
    deleted = [];
    postHandler = (payload) =>
      json(
        {
          data: {
            comment: comment({
              id: "new-reply",
              parentId: payload.parentId ?? null,
              visibility: payload.visibility as "public" | "private",
              text: payload.text,
              author: { id: "owner-1", name: "Tommy", isTripOwner: true },
            }),
          },
          error: null,
        },
        201,
      );
    deleteHandler = (id) => json({ data: { id }, error: null });
    globalThis.fetch = mockAppFetch((url, init) => {
      if (url.endsWith("/api/entries/entry-1/comments") && init?.method === "POST") {
        const payload = JSON.parse(String(init.body));
        posted.push(payload);
        return postHandler(payload);
      }
      if (url.endsWith("/api/entries/entry-1/comments")) {
        return json({ data: { comments: existing, viewer }, error: null });
      }
      const match = url.match(/\/api\/comments\/([^/]+)$/);
      if (match && init?.method === "DELETE") {
        deleted.push(match[1]);
        return deleteHandler(match[1]);
      }
      return json({ data: null, error: { code: "NOT_FOUND", message: "nope" } }, 404);
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  const thread = () => [
    comment({ id: "q1", text: "Where to eat?", visibility: "private" }),
    comment({
      id: "a1",
      parentId: "q1",
      text: "At the harbour",
      visibility: "private",
      author: { id: "contrib-1", name: "Lena", isTripOwner: false, isContributor: true } as Comment["author"],
    }),
    comment({
      id: "q2",
      text: "Nice!",
      author: { id: "reader-b", name: "Max", isTripOwner: false },
    }),
  ];

  it("shows no Reply and no Delete on others' comments to a reader, but Delete on their own", async () => {
    existing = thread();
    viewer = reader;
    renderComments();
    await screen.findByText("Where to eat?");
    expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
    // Only q1 is the reader's own.
    expect(screen.getAllByRole("button", { name: "Delete" })).toHaveLength(1);
  });

  it("shows author-side badges", async () => {
    existing = [
      ...thread(),
      comment({
        id: "o1",
        text: "Owner note",
        author: { id: "owner-1", name: "Tommy", isTripOwner: true },
      }),
    ];
    viewer = reader;
    renderComments();
    await screen.findByText("Owner note");
    expect(screen.getByText("Co-author")).toBeInTheDocument();
    expect(screen.getByText("Trip author")).toBeInTheDocument();
  });

  it("offers Reply only on top-level comments to the author side", async () => {
    existing = thread();
    viewer = contributor;
    renderComments();
    await screen.findByText("Where to eat?");
    // q1 and q2, not the reply a1.
    expect(screen.getAllByRole("button", { name: "Reply" })).toHaveLength(2);
  });

  it("posts a reply with the parent's visibility and shows it under the comment", async () => {
    existing = thread();
    viewer = owner;
    renderComments();
    await screen.findByText("Where to eat?");

    fireEvent.click(screen.getAllByRole("button", { name: "Reply" })[0]);
    expect(
      screen.getByText("Visible only to the authors, like the comment."),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Your reply"), {
      target: { value: "Try the fish place" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    // The form closes once the reply is saved; only then is the text in the list, not the textarea.
    await waitFor(() => expect(screen.queryByLabelText("Your reply")).toBeNull());
    const reply = screen.getByText("Try the fish place");
    expect(posted).toEqual([
      { text: "Try the fish place", visibility: "private", parentId: "q1" },
    ]);
    expect(reply.tagName).toBe("P");
    expect(reply.closest("div.ml-6")).not.toBeNull();
    expect(screen.queryByLabelText("Your reply")).toBeNull();
    // The comment window stays closed.
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens only one reply form at a time and can cancel it", async () => {
    existing = thread();
    viewer = owner;
    renderComments();
    await screen.findByText("Where to eat?");

    const [first, second] = screen.getAllByRole("button", { name: "Reply" });
    fireEvent.click(first);
    fireEvent.click(second);
    expect(screen.getAllByLabelText("Your reply")).toHaveLength(1);
    expect(screen.getByText("Visible to everyone, like the comment.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Your reply")).toBeNull();
  });

  it("removes a comment that is gone when the reply is refused with 400, and says so", async () => {
    existing = thread();
    viewer = owner;
    postHandler = () =>
      json({ data: null, error: { code: "VALIDATION_ERROR", message: "x" } }, 400);
    renderComments();
    await screen.findByText("Where to eat?");

    fireEvent.click(screen.getAllByRole("button", { name: "Reply" })[0]);
    fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "Late answer" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));

    expect(await screen.findByText("This comment no longer exists.")).toBeInTheDocument();
    expect(screen.queryByText("Where to eat?")).toBeNull();
    expect(screen.queryByText("At the harbour")).toBeNull();
    expect(screen.queryByLabelText("Your reply")).toBeNull();
    expect(screen.getByText("Nice!")).toBeInTheDocument();
  });

  it("keeps a reply form opened while another reply was still sending", async () => {
    existing = thread();
    viewer = owner;
    let release: (response: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "POST" ? pending : realFetch(input, init)) as typeof fetch;
    renderComments();
    await screen.findByText("Where to eat?");

    fireEvent.click(screen.getAllByRole("button", { name: "Reply" })[0]);
    fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "First" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reply" }));
    // Switch to q2 while the reply to q1 is in flight and start typing there.
    fireEvent.click(screen.getAllByRole("button", { name: "Reply" })[1]);
    fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "Second" } });

    release(
      json(
        {
          data: {
            comment: comment({
              id: "late-reply",
              parentId: "q1",
              visibility: "private",
              text: "First",
              author: { id: "owner-1", name: "Tommy", isTripOwner: true },
            }),
          },
          error: null,
        },
        201,
      ),
    );

    await screen.findByText("First");
    expect(screen.getByLabelText("Your reply")).toHaveValue("Second");
  });

  it("asks before deleting a comment with replies and removes both", async () => {
    existing = thread();
    viewer = owner;
    renderComments();
    await screen.findByText("Where to eat?");

    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Delete comment?" });
    expect(
      within(dialog).getByText("The comment and its replies will be removed for everyone."),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByText("Where to eat?")).toBeNull());
    expect(screen.queryByText("At the harbour")).toBeNull();
    expect(screen.getByText("Nice!")).toBeInTheDocument();
    expect(deleted).toEqual(["q1"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("uses the short text for a comment without replies", async () => {
    existing = thread();
    viewer = owner;
    renderComments();
    await screen.findByText("Nice!");
    // Buttons in order: q1, a1, q2.
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[2]);
    expect(screen.getByText("The comment will be removed for everyone.")).toBeInTheDocument();
  });

  it("treats a 404 on delete as already gone", async () => {
    existing = thread();
    viewer = owner;
    deleteHandler = () => json({ data: null, error: { code: "NOT_FOUND", message: "x" } }, 404);
    renderComments();
    await screen.findByText("Nice!");
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[2]);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Nice!")).toBeNull());
  });

  it("keeps the dialog open with an error when deleting fails", async () => {
    existing = thread();
    viewer = owner;
    deleteHandler = () => json({ data: null, error: { code: "X", message: "x" } }, 500);
    renderComments();
    await screen.findByText("Nice!");
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[2]);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(
      await screen.findByText("The comment could not be deleted. Please try again."),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Nice!")).toBeInTheDocument();
  });

  it("moves the focus back into the dialog after a failure so Escape still closes it", async () => {
    existing = thread();
    viewer = owner;
    deleteHandler = () => json({ data: null, error: { code: "X", message: "x" } }, 500);
    renderComments();
    await screen.findByText("Nice!");
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[2]);
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await screen.findByText("The comment could not be deleted. Please try again.");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks to sign in again when deleting answers 401", async () => {
    existing = thread();
    viewer = owner;
    deleteHandler = () =>
      json({ data: null, error: { code: "UNAUTHORIZED", message: "x" } }, 401);
    renderComments();
    await screen.findByText("Nice!");
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[2]);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(
      await screen.findByText("Your session has expired. Please sign in again."),
    ).toBeInTheDocument();
  });

  it("closes the dialog with Escape and with Cancel without deleting", async () => {
    existing = thread();
    viewer = owner;
    renderComments();
    await screen.findByText("Nice!");
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[2]);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[2]);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deleted).toEqual([]);
  });

  it("lets a contributor delete only their own reply", async () => {
    existing = thread();
    viewer = contributor;
    renderComments();
    await screen.findByText("At the harbour");
    const buttons = screen.getAllByRole("button", { name: "Delete" });
    expect(buttons).toHaveLength(1);
    expect(screen.getByText("At the harbour").closest("div.ml-6")).toContainElement(buttons[0]);
  });
});
