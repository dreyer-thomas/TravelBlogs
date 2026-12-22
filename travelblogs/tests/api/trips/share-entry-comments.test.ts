import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

// The route must answer the same for everyone: it may never look at a session.
const getToken = vi.hoisted(() => vi.fn());
const getServerSession = vi.hoisted(() => vi.fn());

vi.mock("next-auth/jwt", () => ({ getToken }));
vi.mock("next-auth", () => ({ getServerSession }));

const testDatabaseUrl = "file:./prisma/test-share-entry-comments.db";

type RouteHandler = (
  request: Request,
  context: { params: { token: string; entryId: string } },
) => Promise<Response>;

describe("GET /api/trips/share/[token]/entries/[entryId]/comments", () => {
  let get: RouteHandler;
  let prisma: PrismaClient;
  let getShareViewerState: (tripId: string, userId: string) => Promise<string>;

  let tripId: string;
  let entryId: string;

  const ids = {
    owner: "owner-1",
    reader: "reader-1",
    contributor: "contributor-1",
    admin: "admin-1",
    outsider: "outsider-1",
    inactive: "inactive-1",
  };

  const createUser = (
    id: string,
    role: "creator" | "administrator" | "viewer",
    isActive = true,
  ) =>
    prisma.user.create({
      data: {
        id,
        email: `${id}@example.com`,
        name: `Name ${id}`,
        role,
        passwordHash: "hash",
        isActive,
      },
    });

  const getComments = async (token: string, id = entryId, init?: RequestInit) => {
    const response = await get(
      new Request(`http://localhost/api/trips/share/${token}/entries/${id}/comments`, init),
      { params: { token, entryId: id } },
    );
    return { response, body: await response.json() };
  };

  const texts = (body: { data: { comments: Array<{ text: string }> } }) =>
    body.data.comments.map((comment) => comment.text);

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    execSync("npx prisma migrate deploy", {
      stdio: "ignore",
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    });

    const prismaModule = await import("@prisma/client");
    const adapter = new PrismaBetterSqlite3({
      url: testDatabaseUrl.replace(/^file:/, ""),
    });
    prisma = new prismaModule.PrismaClient({ adapter });

    const routeModule = await import(
      "../../../src/app/api/trips/share/[token]/entries/[entryId]/comments/route"
    );
    get = routeModule.GET;
    const commentsModule = await import("../../../src/utils/comments");
    getShareViewerState = commentsModule.getShareViewerState;
  });

  beforeEach(async () => {
    await prisma.comment.deleteMany();
    await prisma.entryMedia.deleteMany();
    await prisma.entry.deleteMany();
    await prisma.tripShareLink.deleteMany();
    await prisma.tripAccess.deleteMany();
    await prisma.trip.deleteMany();
    await prisma.user.deleteMany();

    await createUser(ids.owner, "creator");
    await createUser(ids.reader, "viewer");
    await createUser(ids.contributor, "viewer");
    await createUser(ids.admin, "administrator");
    await createUser(ids.outsider, "viewer");
    await createUser(ids.inactive, "viewer", false);

    const trip = await prisma.trip.create({
      data: {
        title: "Shared comments trip",
        startDate: new Date("2026-06-01"),
        endDate: new Date("2026-06-10"),
        ownerId: ids.owner,
      },
    });
    tripId = trip.id;

    await prisma.tripAccess.createMany({
      data: [
        { tripId, userId: ids.reader },
        { tripId, userId: ids.contributor, canContribute: true },
        { tripId, userId: ids.inactive },
      ],
    });

    const entry = await prisma.entry.create({
      data: { tripId, title: "Day 1", text: "Hello" },
    });
    entryId = entry.id;

    await prisma.tripShareLink.create({ data: { tripId, token: "share-token" } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const seedConversation = async () => {
    const publicComment = await prisma.comment.create({
      data: {
        entryId,
        authorId: ids.reader,
        visibility: "public",
        text: "Public tip",
        createdAt: new Date("2026-06-02T10:00:00Z"),
      },
    });
    const privateComment = await prisma.comment.create({
      data: {
        entryId,
        authorId: ids.reader,
        visibility: "private",
        text: "Private question",
        createdAt: new Date("2026-06-02T11:00:00Z"),
      },
    });
    await prisma.comment.create({
      data: {
        entryId,
        authorId: ids.owner,
        parentId: publicComment.id,
        visibility: "public",
        text: "Public answer",
        createdAt: new Date("2026-06-02T12:00:00Z"),
      },
    });
    // Inconsistent on purpose: a public reply under a private comment must never leak.
    await prisma.comment.create({
      data: {
        entryId,
        authorId: ids.owner,
        parentId: privateComment.id,
        visibility: "public",
        text: "Answer to the private question",
        createdAt: new Date("2026-06-02T13:00:00Z"),
      },
    });
  };

  it("returns only public comments and public replies under public comments, in time order", async () => {
    await seedConversation();
    const { response, body } = await getComments("share-token");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.error).toBeNull();
    expect(texts(body)).toEqual(["Public tip", "Public answer"]);
    expect(body.data.comments[0]).toMatchObject({
      entryId,
      parentId: null,
      visibility: "public",
      createdAt: "2026-06-02T10:00:00.000Z",
      author: {
        id: ids.reader,
        name: `Name ${ids.reader}`,
        isTripOwner: false,
        isContributor: false,
      },
    });
    expect(body.data.comments[1].author).toMatchObject({ isTripOwner: true, isContributor: false });
  });

  it("hides replies nested deeper than one level, e.g. under a public reply to a private comment", async () => {
    await seedConversation();
    const privateComment = await prisma.comment.findFirstOrThrow({
      where: { text: "Private question" },
    });
    const leakedLevelTwo = await prisma.comment.findFirstOrThrow({
      where: { parentId: privateComment.id },
    });
    await prisma.comment.create({
      data: {
        entryId,
        authorId: ids.reader,
        parentId: leakedLevelTwo.id,
        visibility: "public",
        text: "Third level",
        createdAt: new Date("2026-06-02T14:00:00Z"),
      },
    });
    const publicAnswer = await prisma.comment.findFirstOrThrow({
      where: { text: "Public answer" },
    });
    await prisma.comment.create({
      data: {
        entryId,
        authorId: ids.reader,
        parentId: publicAnswer.id,
        visibility: "public",
        text: "Reply to a public reply",
        createdAt: new Date("2026-06-02T15:00:00Z"),
      },
    });

    const { body } = await getComments("share-token");
    expect(texts(body)).toEqual(["Public tip", "Public answer"]);
  });

  it("never carries an email address", async () => {
    await seedConversation();
    const { body } = await getComments("share-token");
    expect(JSON.stringify(body)).not.toContain("email");
    expect(JSON.stringify(body)).not.toContain("@example.com");
  });

  it("shows the env creator without its placeholder name", async () => {
    await prisma.user.create({
      data: {
        id: "creator",
        email: "creator@example.com",
        name: "Default creator",
        role: "creator",
        passwordHash: "hash",
      },
    });
    await prisma.comment.create({
      data: { entryId, authorId: "creator", visibility: "public", text: "From creator" },
    });

    const { body } = await getComments("share-token");
    expect(body.data.comments[0].author.name).toBeNull();
  });

  it("returns an empty list when the entry has only private comments", async () => {
    await prisma.comment.create({
      data: { entryId, authorId: ids.reader, visibility: "private", text: "Secret" },
    });
    const { response, body } = await getComments("share-token");
    expect(response.status).toBe(200);
    expect(body.data.comments).toEqual([]);
  });

  it("never reads a session, even when a session cookie is sent", async () => {
    await seedConversation();
    getToken.mockClear();
    getServerSession.mockClear();
    const { response } = await getComments("share-token", entryId, {
      headers: { cookie: "next-auth.session-token=whatever" },
    });
    expect(response.status).toBe(200);
    expect(getToken).not.toHaveBeenCalled();
    expect(getServerSession).not.toHaveBeenCalled();
  });

  describe("404 without comments", () => {
    const expectNotFound = (
      result: { response: Response; body: { data: unknown; error: { code: string; message: string } } },
    ) => {
      expect(result.response.status).toBe(404);
      expect(result.response.headers.get("cache-control")).toBe("no-store");
      expect(result.body.data).toBeNull();
      expect(result.body.error.code).toBe("NOT_FOUND");
      expect(result.body.error.message).toBe("Share link not found.");
    };

    it("for an unknown token", async () => {
      await seedConversation();
      expectNotFound(await getComments("unknown-token"));
    });

    it("after the share link was revoked", async () => {
      await seedConversation();
      await prisma.tripShareLink.delete({ where: { token: "share-token" } });
      expectNotFound(await getComments("share-token"));
    });

    it("for the old token after the link was regenerated", async () => {
      await seedConversation();
      await prisma.tripShareLink.update({
        where: { token: "share-token" },
        data: { token: "new-token" },
      });
      expectNotFound(await getComments("share-token"));
      const fresh = await getComments("new-token");
      expect(texts(fresh.body)).toEqual(["Public tip", "Public answer"]);
    });

    it("for an unknown entry", async () => {
      expectNotFound(await getComments("share-token", "missing-entry"));
    });

    it("for an entry of another trip", async () => {
      const otherTrip = await prisma.trip.create({
        data: {
          title: "Other",
          startDate: new Date("2026-07-01"),
          endDate: new Date("2026-07-02"),
          ownerId: ids.owner,
        },
      });
      const otherEntry = await prisma.entry.create({
        data: { tripId: otherTrip.id, title: "Elsewhere", text: "x" },
      });
      await prisma.comment.create({
        data: {
          entryId: otherEntry.id,
          authorId: ids.reader,
          visibility: "public",
          text: "Other trip comment",
        },
      });
      expectNotFound(await getComments("share-token", otherEntry.id));
    });
  });

  describe("getShareViewerState", () => {
    it("is member for the owner, an administrator, an invited viewer and a contributor", async () => {
      expect(await getShareViewerState(tripId, ids.owner)).toBe("member");
      expect(await getShareViewerState(tripId, ids.admin)).toBe("member");
      expect(await getShareViewerState(tripId, ids.reader)).toBe("member");
      expect(await getShareViewerState(tripId, ids.contributor)).toBe("member");
    });

    it("is member for an owner whose role is no longer creator", async () => {
      await prisma.user.update({ where: { id: ids.owner }, data: { role: "viewer" } });
      expect(await getShareViewerState(tripId, ids.owner)).toBe("member");
    });

    it("is signedIn for an inactive account, an uninvited user and an unknown user id", async () => {
      expect(await getShareViewerState(tripId, ids.inactive)).toBe("signedIn");
      expect(await getShareViewerState(tripId, ids.outsider)).toBe("signedIn");
      expect(await getShareViewerState(tripId, "deleted-user")).toBe("signedIn");
    });

    it("is signedIn for an inactive owner and for an unknown trip", async () => {
      await prisma.user.update({ where: { id: ids.owner }, data: { isActive: false } });
      expect(await getShareViewerState(tripId, ids.owner)).toBe("signedIn");
      expect(await getShareViewerState("missing-trip", ids.admin)).toBe("signedIn");
    });

    it("is member for the env creator when it owns the trip", async () => {
      await prisma.trip.update({ where: { id: tripId }, data: { ownerId: "creator" } });
      expect(await getShareViewerState(tripId, "creator")).toBe("member");
    });
  });
});
