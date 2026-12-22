import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const getToken = vi.hoisted(() => vi.fn());

vi.mock("next-auth/jwt", () => ({
  getToken,
}));

const testDatabaseUrl = "file:./prisma/test-delete-comment.db";

type RouteHandler = (
  request: Request,
  context: { params: { id: string } },
) => Promise<Response>;

describe("DELETE /api/comments/[id]", () => {
  let del: RouteHandler;
  let prisma: PrismaClient;
  let entryId: string;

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

  const deleteComment = async (id: string) => {
    const response = await del(
      new Request(`http://localhost/api/comments/${id}`, { method: "DELETE" }),
      { params: { id } },
    );
    return { response, body: await response.json() };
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

    const routeModule = await import("../../../src/app/api/comments/[id]/route");
    del = routeModule.DELETE;
  });

  beforeEach(async () => {
    getToken.mockReset();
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
        title: "Delete trip",
        startDate: new Date("2026-06-01"),
        endDate: new Date("2026-06-10"),
        ownerId: ids.owner,
      },
    });
    await prisma.tripAccess.createMany({
      data: [
        { tripId: trip.id, userId: ids.readerA },
        { tripId: trip.id, userId: ids.readerB },
        { tripId: trip.id, userId: ids.contributor, canContribute: true },
        { tripId: trip.id, userId: ids.inactive },
      ],
    });
    const entry = await prisma.entry.create({
      data: { tripId: trip.id, title: "Day 1", text: "Hello" },
    });
    entryId = entry.id;

    // A's public question with the owner's and the contributor's replies, A's private question,
    // and an unrelated public comment by B.
    await prisma.comment.create({
      data: { id: "public-a", entryId, authorId: ids.readerA, visibility: "public", text: "Q1" },
    });
    await prisma.comment.create({
      data: {
        id: "reply-owner",
        entryId,
        authorId: ids.owner,
        parentId: "public-a",
        visibility: "public",
        text: "A1",
      },
    });
    await prisma.comment.create({
      data: {
        id: "reply-contributor",
        entryId,
        authorId: ids.contributor,
        parentId: "public-a",
        visibility: "public",
        text: "A2",
      },
    });
    await prisma.comment.create({
      data: { id: "private-a", entryId, authorId: ids.readerA, visibility: "private", text: "Q2" },
    });
    await prisma.comment.create({
      data: { id: "public-b", entryId, authorId: ids.readerB, visibility: "public", text: "Tip" },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const remaining = async () =>
    (await prisma.comment.findMany({ select: { id: true }, orderBy: { id: "asc" } })).map(
      (row) => row.id,
    );

  it("lets the writer delete their own comment and removes its replies", async () => {
    as(ids.readerA, "viewer");
    const { response, body } = await deleteComment("public-a");
    expect(response.status).toBe(200);
    expect(body).toEqual({ data: { id: "public-a" }, error: null });
    expect(await remaining()).toEqual(["private-a", "public-b"]);
  });

  it.each([
    ["the owner", ids.owner, "creator"],
    ["an administrator", ids.admin, "administrator"],
  ])("lets %s delete anyone's comment", async (_label, sub, role) => {
    as(sub, role);
    expect((await deleteComment("public-b")).response.status).toBe(200);
    expect((await deleteComment("private-a")).response.status).toBe(200);
    expect(await remaining()).toEqual(["public-a", "reply-contributor", "reply-owner"]);
  });

  it("lets a contributor delete their own reply but not a reader's comment", async () => {
    as(ids.contributor, "viewer");
    expect((await deleteComment("reply-contributor")).response.status).toBe(200);
    const refused = await deleteComment("public-b");
    expect(refused.response.status).toBe(403);
    expect(refused.body.error.code).toBe("FORBIDDEN");
    expect(await remaining()).toEqual(["private-a", "public-a", "public-b", "reply-owner"]);
  });

  it("answers 404 for someone else's private comment the caller cannot see, 403 for a public one", async () => {
    as(ids.readerB, "viewer");
    const hidden = await deleteComment("private-a");
    expect(hidden.response.status).toBe(404);
    expect(hidden.body.error).toEqual({ code: "NOT_FOUND", message: "Comment not found." });
    const visible = await deleteComment("public-a");
    expect(visible.response.status).toBe(403);
    expect((await remaining()).length).toBe(5);
  });

  it("answers 404 to someone without access to the trip", async () => {
    as(ids.outsider, "viewer");
    const { response, body } = await deleteComment("public-a");
    expect(response.status).toBe(404);
    expect(body.error.message).toBe("Comment not found.");
  });

  it("answers 404 to a demoted administrator token without trip access", async () => {
    await prisma.user.update({ where: { id: ids.admin }, data: { role: "viewer" } });
    as(ids.admin, "administrator");
    expect((await deleteComment("public-b")).response.status).toBe(404);
  });

  it("refuses an inactive account with 403 and no session with 401", async () => {
    as(ids.inactive, "viewer");
    expect((await deleteComment("public-a")).response.status).toBe(403);
    getToken.mockResolvedValue(null);
    const { response, body } = await deleteComment("public-a");
    expect(response.status).toBe(401);
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect((await remaining()).length).toBe(5);
  });

  it("answers 404 for an unknown id and for a comment deleted a moment ago", async () => {
    as(ids.owner, "creator");
    expect((await deleteComment("missing")).response.status).toBe(404);
    expect((await deleteComment("public-b")).response.status).toBe(200);
    expect((await deleteComment("public-b")).response.status).toBe(404);
  });

  it("lets the owner delete a reply without touching its parent", async () => {
    as(ids.owner, "creator");
    expect((await deleteComment("reply-contributor")).response.status).toBe(200);
    expect(await remaining()).toEqual(["private-a", "public-a", "public-b", "reply-owner"]);
  });
});
