import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const getToken = vi.hoisted(() => vi.fn());

vi.mock("next-auth/jwt", () => ({
  getToken,
}));

const testDatabaseUrl = "file:./prisma/test-delete-user.db";

describe("DELETE /api/users/[id]", () => {
  let del: (
    request: Request,
    context: { params: { id: string } },
  ) => Promise<Response>;
  let prisma: PrismaClient;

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

    const routeModule = await import("../../../src/app/api/users/[id]/route");
    del = routeModule.DELETE;
  });

  beforeEach(async () => {
    getToken.mockReset();
    await prisma.comment.deleteMany();
    await prisma.accountToken.deleteMany();
    await prisma.entry.deleteMany();
    await prisma.tripAccess.deleteMany();
    await prisma.trip.deleteMany();
    await prisma.user.deleteMany();
    process.env.CREATOR_EMAIL = "";
    process.env.CREATOR_PASSWORD = "";
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("deletes a user without trips and cascades trip access", async () => {
    getToken.mockResolvedValue({ sub: "creator" });

    const user = await prisma.user.create({
      data: {
        email: "delete.me@example.com",
        name: "Delete Me",
        role: "viewer",
        passwordHash: "hash",
      },
    });

    const trip = await prisma.trip.create({
      data: {
        title: "Shared Trip",
        startDate: new Date("2025-06-01"),
        endDate: new Date("2025-06-05"),
        ownerId: "creator",
      },
    });

    await prisma.tripAccess.create({
      data: {
        tripId: trip.id,
        userId: user.id,
        canContribute: false,
      },
    });

    const request = new Request(`http://localhost/api/users/${user.id}`, {
      method: "DELETE",
    });

    const response = await del(request, { params: { id: user.id } });
    const body = await response.json();

    const remainingUser = await prisma.user.findUnique({
      where: { id: user.id },
    });
    const remainingAccess = await prisma.tripAccess.findMany({
      where: { userId: user.id },
    });

    expect(response.status).toBe(200);
    expect(body.error).toBeNull();
    expect(body.data.id).toBe(user.id);
    expect(remainingUser).toBeNull();
    expect(remainingAccess).toHaveLength(0);
  });

  it("blocks deleting the creator account", async () => {
    getToken.mockResolvedValue({ sub: "creator" });

    const request = new Request("http://localhost/api/users/creator", {
      method: "DELETE",
    });

    const response = await del(request, { params: { id: "creator" } });
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("FORBIDDEN");
  });

  it("blocks deletion when the user owns trips", async () => {
    getToken.mockResolvedValue({ sub: "creator" });

    const user = await prisma.user.create({
      data: {
        email: "owner@example.com",
        name: "Trip Owner",
        role: "viewer",
        passwordHash: "hash",
      },
    });

    await prisma.trip.create({
      data: {
        title: "Owned Trip",
        startDate: new Date("2025-07-01"),
        endDate: new Date("2025-07-02"),
        ownerId: user.id,
      },
    });

    const request = new Request(`http://localhost/api/users/${user.id}`, {
      method: "DELETE",
    });

    const response = await del(request, { params: { id: user.id } });
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.error.code).toBe("USER_HAS_TRIPS");
  });

  it("allows administrators to delete users", async () => {
    getToken.mockResolvedValue({ sub: "admin-user", role: "administrator" });

    const user = await prisma.user.create({
      data: {
        email: "admin.delete@example.com",
        name: "Admin Delete",
        role: "viewer",
        passwordHash: "hash",
      },
    });

    const request = new Request(`http://localhost/api/users/${user.id}`, {
      method: "DELETE",
    });

    const response = await del(request, { params: { id: user.id } });
    const body = await response.json();
    const remaining = await prisma.user.findUnique({ where: { id: user.id } });

    expect(response.status).toBe(200);
    expect(body.error).toBeNull();
    expect(remaining).toBeNull();
  });

  it("blocks deleting the last active admin", async () => {
    getToken.mockResolvedValue({ sub: "creator" });

    const admin = await prisma.user.create({
      data: {
        email: "last.admin@example.com",
        name: "Last Admin",
        role: "administrator",
        passwordHash: "hash",
      },
    });

    const request = new Request(`http://localhost/api/users/${admin.id}`, {
      method: "DELETE",
    });

    const response = await del(request, { params: { id: admin.id } });
    const body = await response.json();
    const remaining = await prisma.user.findUnique({ where: { id: admin.id } });

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("FORBIDDEN");
    expect(remaining).not.toBeNull();
  });

  it("does not count a pending administrator when deleting the last active admin", async () => {
    getToken.mockResolvedValue({ sub: "creator" });

    const admin = await prisma.user.create({
      data: {
        email: "active.admin@example.com",
        name: "Active Admin",
        role: "administrator",
        passwordHash: "hash",
      },
    });
    await prisma.user.create({
      data: {
        email: "pending.admin@example.com",
        name: "Pending Admin",
        role: "administrator",
        passwordHash: "hash",
        invitationPending: true,
      },
    });

    const response = await del(
      new Request(`http://localhost/api/users/${admin.id}`, { method: "DELETE" }),
      { params: { id: admin.id } },
    );
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.message).toBe("Cannot delete the last active admin.");
    expect(await prisma.user.findUnique({ where: { id: admin.id } })).not.toBeNull();
  });

  it("requires authentication", async () => {
    getToken.mockResolvedValue(null);

    const request = new Request("http://localhost/api/users/any", {
      method: "DELETE",
    });

    const response = await del(request, { params: { id: "any" } });
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  it("blocks non-admin users", async () => {
    getToken.mockResolvedValue({ sub: "viewer" });

    const user = await prisma.user.create({
      data: {
        email: "blocked@example.com",
        name: "Blocked",
        role: "viewer",
        passwordHash: "hash",
      },
    });

    const request = new Request(`http://localhost/api/users/${user.id}`, {
      method: "DELETE",
    });

    const response = await del(request, { params: { id: user.id } });
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("FORBIDDEN");
  });

  it("returns not found for missing users", async () => {
    getToken.mockResolvedValue({ sub: "creator" });

    const request = new Request("http://localhost/api/users/missing", {
      method: "DELETE",
    });

    const response = await del(request, { params: { id: "missing" } });
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body.error.code).toBe("NOT_FOUND");
  });
  describe("comments (Story 19.6)", () => {
    const createUser = (email: string, name: string) =>
      prisma.user.create({
        data: { email, name, role: "viewer", passwordHash: "hash" },
      });

    const seedEntry = async () => {
      const owner = await createUser("owner@example.com", "Owner");
      const trip = await prisma.trip.create({
        data: {
          title: "Commented Trip",
          startDate: new Date("2025-06-01"),
          endDate: new Date("2025-06-05"),
          ownerId: owner.id,
        },
      });
      const entry = await prisma.entry.create({
        data: { tripId: trip.id, title: "Day 1", text: "Hello" },
      });
      return { owner, trip, entry };
    };

    const comment = (
      entryId: string,
      authorId: string,
      text: string,
      options: { parentId?: string; visibility?: "public" | "private" } = {},
    ) =>
      prisma.comment.create({
        data: {
          entryId,
          authorId,
          text,
          visibility: options.visibility ?? "public",
          parentId: options.parentId ?? null,
        },
      });

    const remainingTexts = async () =>
      (await prisma.comment.findMany({ orderBy: { text: "asc" } })).map(
        (row) => row.text,
      );

    const deleteUser = (id: string) =>
      del(new Request(`http://localhost/api/users/${id}`, { method: "DELETE" }), {
        params: { id },
      });

    it("deletes the user's comments and the replies under them, and nothing else", async () => {
      getToken.mockResolvedValue({ sub: "creator" });
      const { owner, trip, entry } = await seedEntry();
      const reader = await createUser("reader@example.com", "Reader");
      const other = await createUser("other@example.com", "Other");
      await prisma.tripAccess.create({ data: { tripId: trip.id, userId: reader.id } });
      await prisma.accountToken.create({
        data: {
          userId: reader.id,
          type: "reset",
          tokenHash: "reader-token-hash",
          expiresAt: new Date(Date.now() + 60_000),
        },
      });

      const c1 = await comment(entry.id, reader.id, "c1 reader public");
      await comment(entry.id, reader.id, "c2 reader private", { visibility: "private" });
      await comment(entry.id, owner.id, "r1 owner reply to reader", { parentId: c1.id });
      const c3 = await comment(entry.id, other.id, "c3 other public");
      await comment(entry.id, owner.id, "r3 owner reply to other", { parentId: c3.id });
      await comment(entry.id, owner.id, "c4 owner own comment");

      const response = await deleteUser(reader.id);
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body).toEqual({ data: { id: reader.id }, error: null });
      expect(await remainingTexts()).toEqual([
        "c3 other public",
        "c4 owner own comment",
        "r3 owner reply to other",
      ]);
      expect(await prisma.tripAccess.count({ where: { userId: reader.id } })).toBe(0);
      expect(await prisma.accountToken.count({ where: { userId: reader.id } })).toBe(0);
      expect(await prisma.entry.count({ where: { id: entry.id } })).toBe(1);
    });

    it("deleting a contributor removes only their replies, not the comments they answered", async () => {
      getToken.mockResolvedValue({ sub: "creator" });
      const { trip, entry } = await seedEntry();
      const reader = await createUser("reader@example.com", "Reader");
      const contributor = await createUser("contributor@example.com", "Contributor");
      await prisma.tripAccess.create({
        data: { tripId: trip.id, userId: contributor.id, canContribute: true },
      });

      const c1 = await comment(entry.id, reader.id, "c1 reader question");
      await comment(entry.id, contributor.id, "r1 contributor answer", { parentId: c1.id });

      const response = await deleteUser(contributor.id);

      expect(response.status).toBe(200);
      expect(await remainingTexts()).toEqual(["c1 reader question"]);
    });

    it("deletes a self-registered reader without touching the trip they registered through", async () => {
      getToken.mockResolvedValue({ sub: "creator" });
      const { trip, entry } = await seedEntry();
      const reader = await prisma.user.create({
        data: {
          email: "self@example.com",
          name: "Self",
          role: "viewer",
          passwordHash: "hash",
          selfRegistered: true,
          registeredViaTripId: trip.id,
        },
      });
      await comment(entry.id, reader.id, "spam");

      const response = await deleteUser(reader.id);

      expect(response.status).toBe(200);
      expect(await prisma.user.findUnique({ where: { id: reader.id } })).toBeNull();
      expect(await prisma.trip.count({ where: { id: trip.id } })).toBe(1);
      expect(await remainingTexts()).toEqual([]);
    });
  });
});
