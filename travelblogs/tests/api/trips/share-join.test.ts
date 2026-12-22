import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import type { NextRequest } from "next/server";

const getToken = vi.hoisted(() => vi.fn());

vi.mock("next-auth/jwt", () => ({
  getToken,
}));

const testDatabaseUrl = "file:./prisma/test-share-join.db";

describe("POST /api/trips/share/[token]/join (Story 19.5)", () => {
  let prisma: PrismaClient;
  let join: typeof import("../../../src/app/api/trips/share/[token]/join/route").POST;
  let email: typeof import("../../../src/utils/email");
  let tripId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    execSync("npx prisma migrate deploy", {
      stdio: "ignore",
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    });
    ({ prisma } = await import("../../../src/utils/db"));
    ({ POST: join } = await import("../../../src/app/api/trips/share/[token]/join/route"));
    email = await import("../../../src/utils/email");
  });

  beforeEach(async () => {
    vi.stubEnv("CREATOR_EMAIL", "");
    vi.stubEnv("CREATOR_PASSWORD", "");
    getToken.mockReset();
    email.clearEmailOutbox();
    await prisma.tripAccess.deleteMany();
    await prisma.tripShareLink.deleteMany();
    await prisma.trip.deleteMany();
    await prisma.user.deleteMany();
    await prisma.user.createMany({
      data: [
        { id: "owner", email: "owner@example.com", name: "Owner", role: "creator", passwordHash: "x" },
        { id: "reader", email: "reader@example.com", name: "Reader", role: "viewer", passwordHash: "x" },
        { id: "admin", email: "admin@example.com", name: "Admin", role: "administrator", passwordHash: "x" },
        { id: "member", email: "member@example.com", name: "Member", role: "viewer", passwordHash: "x" },
        {
          id: "inactive",
          email: "inactive@example.com",
          name: "Inactive",
          role: "viewer",
          passwordHash: "x",
          isActive: false,
        },
      ],
    });
    tripId = (
      await prisma.trip.create({
        data: {
          title: "Norway",
          startDate: new Date("2026-06-01T00:00:00.000Z"),
          endDate: new Date("2026-06-10T00:00:00.000Z"),
          ownerId: "owner",
        },
      })
    ).id;
    await prisma.tripShareLink.create({ data: { tripId, token: "share-token-1" } });
    await prisma.tripAccess.create({ data: { tripId, userId: "member", canContribute: false } });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const post = (as: string | null, token = "share-token-1") => {
    getToken.mockResolvedValue(as ? { sub: as } : null);
    return join(
      new Request(`http://localhost/api/trips/share/${token}/join`, {
        method: "POST",
      }) as unknown as NextRequest,
      { params: Promise.resolve({ token }) },
    );
  };

  it("answers 401 to an anonymous visitor", async () => {
    const response = await post(null);
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("UNAUTHORIZED");
  });

  it("answers 404 for an unknown token", async () => {
    const response = await post("reader", "nope");
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("NOT_FOUND");
  });

  it("adds viewer access for a signed-in user without access, idempotently, without markers or mail", async () => {
    const first = await post("reader");
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ data: { tripId, joined: true }, error: null });
    const access = await prisma.tripAccess.findUniqueOrThrow({
      where: { tripId_userId: { tripId, userId: "reader" } },
    });
    expect(access.canContribute).toBe(false);

    const second = await post("reader");
    expect(await second.json()).toEqual({ data: { tripId, joined: false }, error: null });
    expect(await prisma.tripAccess.count({ where: { userId: "reader" } })).toBe(1);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: "reader" } });
    expect(user.selfRegistered).toBe(false);
    expect(user.registeredViaTripId).toBeNull();
    expect(email.getEmailOutbox()).toHaveLength(0);
  });

  it("answers joined: false to the owner, an administrator and an existing member", async () => {
    for (const id of ["owner", "admin", "member"]) {
      const response = await post(id);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: { tripId, joined: false }, error: null });
    }
    expect(await prisma.tripAccess.count()).toBe(1);
  });

  it("answers 403 to an inactive account and to a deleted account's session", async () => {
    expect((await post("inactive")).status).toBe(403);
    expect((await post("ghost")).status).toBe(403);
    expect(await prisma.tripAccess.count()).toBe(1);
  });

  it("refuses a revoked link but keeps access already granted", async () => {
    await post("reader");
    await prisma.tripShareLink.delete({ where: { tripId } });
    const response = await post("reader");
    expect(response.status).toBe(404);
    expect(await prisma.tripAccess.count({ where: { userId: "reader" } })).toBe(1);
  });

  it("refuses the old token after the link is regenerated", async () => {
    await prisma.tripShareLink.update({ where: { tripId }, data: { token: "share-token-2" } });
    expect((await post("reader")).status).toBe(404);
    expect((await post("reader", "share-token-2")).status).toBe(200);
  });

  it("answers 404 when the trip disappears between lookup and insert", async () => {
    const { Prisma } = await import("@prisma/client");
    vi.spyOn(prisma.tripAccess, "create").mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Foreign key constraint violated", {
        code: "P2003",
        clientVersion: "test",
      }),
    );
    const response = await post("reader");
    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("NOT_FOUND");
  });
});
