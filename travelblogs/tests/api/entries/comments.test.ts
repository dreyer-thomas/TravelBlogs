import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const getToken = vi.hoisted(() => vi.fn());

vi.mock("next-auth/jwt", () => ({
  getToken,
}));

const testDatabaseUrl = "file:./prisma/test-entry-comments.db";

type RouteHandler = (
  request: Request,
  context: { params: { id: string } },
) => Promise<Response>;

describe("/api/entries/[id]/comments", () => {
  let get: RouteHandler;
  let post: RouteHandler;
  let prisma: PrismaClient;

  let entryId: string;
  let tripId: string;

  const ids = {
    owner: "owner-1",
    readerA: "reader-a",
    readerB: "reader-b",
    contributor: "contributor-1",
    admin: "admin-1",
    outsider: "outsider-1",
    inactive: "inactive-1",
  };

  const as = (sub: string, role?: string) => {
    getToken.mockResolvedValue(role ? { sub, role } : { sub });
  };

  const getComments = async (id = entryId) => {
    const response = await get(new Request(`http://localhost/api/entries/${id}/comments`), {
      params: { id },
    });
    return { response, body: await response.json() };
  };

  const postComment = async (payload: unknown, id = entryId) => {
    const response = await post(
      new Request(`http://localhost/api/entries/${id}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: typeof payload === "string" ? payload : JSON.stringify(payload),
      }),
      { params: { id } },
    );
    return { response, body: await response.json() };
  };

  const createUser = (id: string, role: "creator" | "administrator" | "viewer", isActive = true) =>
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

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    execSync("npx prisma migrate deploy", {
      stdio: "ignore",
      env: {
        ...process.env,
        DATABASE_URL: testDatabaseUrl,
      },
    });

    const prismaModule = await import("@prisma/client");
    const adapter = new PrismaBetterSqlite3({
      url: testDatabaseUrl.replace(/^file:/, ""),
    });
    prisma = new prismaModule.PrismaClient({ adapter });

    const routeModule = await import("../../../src/app/api/entries/[id]/comments/route");
    get = routeModule.GET;
    post = routeModule.POST;
  });

  beforeEach(async () => {
    getToken.mockReset();
    delete process.env.CREATOR_EMAIL;
    delete process.env.CREATOR_PASSWORD;
    await prisma.comment.deleteMany();
    await prisma.entryMedia.deleteMany();
    await prisma.entry.deleteMany();
    await prisma.tripAccess.deleteMany();
    await prisma.trip.deleteMany();
    await prisma.user.deleteMany();

    await createUser(ids.owner, "creator");
    await createUser(ids.readerA, "viewer");
    await createUser(ids.readerB, "viewer");
    await createUser(ids.contributor, "viewer");
    await createUser(ids.admin, "administrator");
    await createUser(ids.outsider, "viewer");
    await createUser(ids.inactive, "viewer", false);

    const trip = await prisma.trip.create({
      data: {
        title: "Comments trip",
        startDate: new Date("2026-06-01"),
        endDate: new Date("2026-06-10"),
        ownerId: ids.owner,
      },
    });
    tripId = trip.id;

    await prisma.tripAccess.createMany({
      data: [
        { tripId, userId: ids.readerA },
        { tripId, userId: ids.readerB },
        { tripId, userId: ids.contributor, canContribute: true },
        { tripId, userId: ids.inactive },
      ],
    });

    const entry = await prisma.entry.create({
      data: { tripId, title: "Day 1", text: "Hello" },
    });
    entryId = entry.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const seedTwoComments = async () => {
    await prisma.comment.create({
      data: {
        entryId,
        authorId: ids.readerA,
        visibility: "public",
        text: "Public tip",
        createdAt: new Date("2026-06-02T10:00:00Z"),
      },
    });
    await prisma.comment.create({
      data: {
        entryId,
        authorId: ids.readerA,
        visibility: "private",
        text: "Private question",
        createdAt: new Date("2026-06-02T11:00:00Z"),
      },
    });
  };

  const texts = (body: { data: { comments: Array<{ text: string }> } }) =>
    body.data.comments.map((comment) => comment.text);

  describe("GET visibility", () => {
    it("shows the writer both their public and private comments", async () => {
      await seedTwoComments();
      as(ids.readerA, "viewer");
      const { response, body } = await getComments();
      expect(response.status).toBe(200);
      expect(texts(body)).toEqual(["Public tip", "Private question"]);
    });

    it("shows another viewer only the public comment", async () => {
      await seedTwoComments();
      as(ids.readerB, "viewer");
      const { body } = await getComments();
      expect(texts(body)).toEqual(["Public tip"]);
    });

    it.each([
      ["contributor", ids.contributor, "viewer"],
      ["owner", ids.owner, "creator"],
      ["administrator", ids.admin, "administrator"],
    ])("shows the %s both comments", async (_label, sub, role) => {
      await seedTwoComments();
      as(sub, role);
      const { body } = await getComments();
      expect(texts(body)).toEqual(["Public tip", "Private question"]);
    });

    it("refuses a user without access to the trip", async () => {
      await seedTwoComments();
      as(ids.outsider, "viewer");
      const { response, body } = await getComments();
      expect(response.status).toBe(403);
      expect(body.error.code).toBe("FORBIDDEN");
      expect(JSON.stringify(body)).not.toContain("Private question");
    });

    it("refuses without a session", async () => {
      getToken.mockResolvedValue(null);
      const { response, body } = await getComments();
      expect(response.status).toBe(401);
      expect(body.error.code).toBe("UNAUTHORIZED");
    });

    it("refuses an inactive account", async () => {
      as(ids.inactive, "viewer");
      const { response } = await getComments();
      expect(response.status).toBe(403);
    });

    it("returns 404 for an unknown entry", async () => {
      as(ids.readerA, "viewer");
      const { response, body } = await getComments("missing-entry");
      expect(response.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
    });

    it("never returns an email address", async () => {
      await seedTwoComments();
      as(ids.owner, "creator");
      const { body } = await getComments();
      const raw = JSON.stringify(body);
      expect(raw).not.toContain("email");
      expect(raw).not.toContain("@example.com");
      expect(body.data.comments[0].author).toEqual({
        id: ids.readerA,
        name: `Name ${ids.readerA}`,
        isTripOwner: false,
      });
    });
  });

  describe("POST", () => {
    it("creates a comment and returns the serialized shape", async () => {
      as(ids.readerA, "viewer");
      const { response, body } = await postComment({
        text: "  Try the bakery\non the corner  ",
        visibility: "public",
      });
      expect(response.status).toBe(201);
      expect(body.error).toBeNull();
      const comment = body.data.comment;
      expect(comment).toMatchObject({
        entryId,
        parentId: null,
        visibility: "public",
        text: "Try the bakery\non the corner",
        author: { id: ids.readerA, name: `Name ${ids.readerA}`, isTripOwner: false },
      });
      expect(new Date(comment.createdAt).toISOString()).toBe(comment.createdAt);
      expect(JSON.stringify(body)).not.toContain("email");
      expect(await prisma.comment.count()).toBe(1);
    });

    it("marks the trip owner's comment as from the owner", async () => {
      as(ids.owner, "creator");
      const { body } = await postComment({ text: "Thanks!", visibility: "private" });
      expect(body.data.comment.author.isTripOwner).toBe(true);
      expect(body.data.comment.visibility).toBe("private");
    });

    it("accepts exactly 2000 characters", async () => {
      as(ids.readerA, "viewer");
      const { response } = await postComment({ text: "a".repeat(2000), visibility: "public" });
      expect(response.status).toBe(201);
    });

    it.each([
      ["empty text", { text: "", visibility: "public" }],
      ["whitespace-only text", { text: "   \n  ", visibility: "public" }],
      ["2001 characters", { text: "a".repeat(2001), visibility: "public" }],
      ["an unknown visibility", { text: "Hi", visibility: "friends" }],
      ["a missing visibility", { text: "Hi" }],
      ["a parentId (replies come in 19.3)", { text: "Hi", visibility: "public", parentId: "x" }],
    ])("rejects %s", async (_label, payload) => {
      as(ids.readerA, "viewer");
      const { response, body } = await postComment(payload);
      expect(response.status).toBe(400);
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(await prisma.comment.count()).toBe(0);
    });

    it("rejects invalid JSON", async () => {
      as(ids.readerA, "viewer");
      const { response, body } = await postComment("{not json");
      expect(response.status).toBe(400);
      expect(body.error.code).toBe("INVALID_JSON");
    });

    it("stores HTML as plain text", async () => {
      as(ids.readerA, "viewer");
      const { body } = await postComment({ text: "<b>x</b>", visibility: "public" });
      expect(body.data.comment.text).toBe("<b>x</b>");
    });

    it("refuses users without access, without a session, and unknown entries", async () => {
      as(ids.outsider, "viewer");
      expect((await postComment({ text: "Hi", visibility: "public" })).response.status).toBe(403);

      getToken.mockResolvedValue(null);
      expect((await postComment({ text: "Hi", visibility: "public" })).response.status).toBe(401);

      as(ids.inactive, "viewer");
      expect((await postComment({ text: "Hi", visibility: "public" })).response.status).toBe(403);

      as(ids.readerA, "viewer");
      expect(
        (await postComment({ text: "Hi", visibility: "public" }, "missing-entry")).response.status,
      ).toBe(404);

      expect(await prisma.comment.count()).toBe(0);
    });

    it("creates the env creator's User row and hides its placeholder name", async () => {
      process.env.CREATOR_EMAIL = "creator@example.com";
      process.env.CREATOR_PASSWORD = "secret-password";
      await prisma.trip.update({ where: { id: tripId }, data: { ownerId: "creator" } });
      getToken.mockResolvedValue({ sub: "creator" });

      const { response, body } = await postComment({ text: "From the creator", visibility: "public" });

      expect(response.status).toBe(201);
      expect(body.data.comment.author).toEqual({ id: "creator", name: null, isTripOwner: true });
      expect(await prisma.user.findUnique({ where: { id: "creator" } })).not.toBeNull();
    });
  });

  describe("access is decided from the database (review fixes)", () => {
    it("refuses a stale administrator token whose account was deleted", async () => {
      await seedTwoComments();
      as("deleted-admin", "administrator");

      const read = await getComments();
      expect(read.response.status).toBe(403);
      expect(JSON.stringify(read.body)).not.toContain("Public tip");

      const write = await postComment({ text: "Hi", visibility: "public" });
      expect(write.response.status).toBe(403);
      expect(await prisma.comment.count()).toBe(2);
    });

    it("refuses an administrator token whose account was demoted to viewer", async () => {
      await prisma.user.update({ where: { id: ids.admin }, data: { role: "viewer" } });
      as(ids.admin, "administrator");
      const { response } = await getComments();
      expect(response.status).toBe(403);
    });

    it("lets an administrator who is not on the trip post a private comment and read it", async () => {
      as(ids.admin, "administrator");
      const { response } = await postComment({ text: "Admin note", visibility: "private" });
      expect(response.status).toBe(201);
      const { body } = await getComments();
      expect(texts(body)).toEqual(["Admin note"]);
    });

    it("shows a contributor another reader's private comment", async () => {
      await seedTwoComments();
      as(ids.contributor, "viewer");
      const { body } = await getComments();
      expect(texts(body)).toContain("Private question");
    });

    it("still shows the owner private comments after the owner's role changed", async () => {
      await seedTwoComments();
      await prisma.user.update({ where: { id: ids.owner }, data: { role: "viewer" } });
      as(ids.owner, "viewer");
      const { response, body } = await getComments();
      expect(response.status).toBe(200);
      expect(texts(body)).toEqual(["Public tip", "Private question"]);
    });

    it("refuses the env creator with 403 when the creator account is not configured", async () => {
      await prisma.trip.update({ where: { id: tripId }, data: { ownerId: "creator" } });
      getToken.mockResolvedValue({ sub: "creator" });

      const { response, body } = await postComment({ text: "Hi", visibility: "public" });

      expect(response.status).toBe(403);
      expect(body.error.code).toBe("FORBIDDEN");
      expect(await prisma.comment.count()).toBe(0);
    });
  });

  describe("cascades", () => {
    const seedOne = () =>
      prisma.comment.create({
        data: { entryId, authorId: ids.readerA, visibility: "public", text: "Bye" },
      });

    it("deletes comments with their entry", async () => {
      await seedOne();
      await prisma.entry.delete({ where: { id: entryId } });
      expect(await prisma.comment.count()).toBe(0);
    });

    it("deletes comments with their trip", async () => {
      await seedOne();
      await prisma.trip.delete({ where: { id: tripId } });
      expect(await prisma.comment.count()).toBe(0);
    });

    it("deletes comments with their author", async () => {
      await seedOne();
      await prisma.user.delete({ where: { id: ids.readerA } });
      expect(await prisma.comment.count()).toBe(0);
    });

    it("deletes replies with their parent comment", async () => {
      const parent = await seedOne();
      await prisma.comment.create({
        data: {
          entryId,
          authorId: ids.owner,
          parentId: parent.id,
          visibility: "public",
          text: "Reply",
        },
      });
      await prisma.comment.delete({ where: { id: parent.id } });
      expect(await prisma.comment.count()).toBe(0);
    });
  });
});
