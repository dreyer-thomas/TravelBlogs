import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const testDatabaseUrl = "file:./prisma/test-user-model.db";

describe("User model", () => {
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

    const { PrismaClient } = await import("@prisma/client");
    const adapter = new PrismaBetterSqlite3({
      url: testDatabaseUrl.replace(/^file:/, ""),
    });
    prisma = new PrismaClient({ adapter });
  });

  afterAll(async () => {
    await prisma.user.deleteMany();
    await prisma.$disconnect();
  });

  it("creates a user with required fields and defaults", async () => {
    const user = await prisma.user.create({
      data: {
        email: "viewer@example.com",
        name: "Viewer",
        role: "viewer",
        passwordHash: "hash",
      },
    });

    expect(user.email).toBe("viewer@example.com");
    expect(user.name).toBe("Viewer");
    expect(user.role).toBe("viewer");
    expect(user.isActive).toBe(true);
    expect(user.invitationPending).toBe(false);
  });

  it("stores administrator role users", async () => {
    const user = await prisma.user.create({
      data: {
        email: "admin@example.com",
        name: "Admin",
        role: "administrator",
        passwordHash: "hash",
      },
    });

    expect(user.role).toBe("administrator");
  });

  it("defaults preferredLanguage to German", async () => {
    const user = await prisma.user.create({
      data: {
        email: "language-default@example.com",
        name: "Default language",
        role: "viewer",
        passwordHash: "hash",
      },
    });

    expect(user.preferredLanguage).toBe("de");
  });

  it("stores English as preferredLanguage", async () => {
    const created = await prisma.user.create({
      data: {
        email: "language-en@example.com",
        name: "English",
        role: "viewer",
        passwordHash: "hash",
        preferredLanguage: "en",
      },
    });

    const reloaded = await prisma.user.findUniqueOrThrow({ where: { id: created.id } });
    expect(reloaded.preferredLanguage).toBe("en");
  });
  it("defaults the self-registration marker to not self-registered", async () => {
    const user = await prisma.user.create({
      data: {
        email: "marker-default@example.com",
        name: "Invited",
        role: "viewer",
        passwordHash: "hash",
      },
    });

    expect(user.selfRegistered).toBe(false);
    expect(user.registeredViaTripId).toBeNull();
  });

  it("keeps a self-registered account when its trip is deleted", async () => {
    const trip = await prisma.trip.create({
      data: {
        title: "Registration Trip",
        startDate: new Date("2025-06-01"),
        endDate: new Date("2025-06-05"),
        ownerId: "creator",
      },
    });
    const user = await prisma.user.create({
      data: {
        email: "self-registered@example.com",
        name: "Reader",
        role: "viewer",
        passwordHash: "hash",
        selfRegistered: true,
        registeredViaTripId: trip.id,
      },
    });

    await prisma.trip.delete({ where: { id: trip.id } });

    const reloaded = await prisma.user.findUnique({ where: { id: user.id } });
    expect(reloaded).not.toBeNull();
    expect(reloaded?.selfRegistered).toBe(true);
    expect(reloaded?.registeredViaTripId).toBeNull();
  });
});
