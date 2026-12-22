import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";

const testDatabaseUrl = "file:./prisma/test-self-registration-failure.db";

/** What no log line may contain: address, name, trip title, link or anything token-shaped. */
const expectSafeLog = (calls: unknown[][]) => {
  const logged = JSON.stringify(calls);
  expect(logged).not.toContain("nora@example.com");
  expect(logged).not.toContain("known@example.com");
  expect(logged).not.toContain("Nora Reader");
  expect(logged).not.toContain("Stored Name");
  expect(logged).not.toContain("Secret Fjord");
  expect(logged).not.toContain("share-token-1");
  expect(logged).not.toContain("set-password");
  expect(logged).not.toMatch(/[A-Za-z0-9_-]{43}/);
};

describe("Story 19.5: self-registration when the mail transport fails", () => {
  let prisma: PrismaClient;
  let register: typeof import("../../../src/app/api/trips/share/[token]/registrations/route").POST;
  let selfRegistration: typeof import("../../../src/utils/self-registration");
  let sendEmail: ReturnType<typeof vi.fn>;
  let tripId: string;

  beforeAll(async () => {
    vi.resetModules();
    sendEmail = vi.fn().mockRejectedValue(
      Object.assign(new Error("550 5.1.1 <nora@example.com> unknown"), {
        code: "EENVELOPE",
        responseCode: 550,
      }),
    );
    vi.doMock("../../../src/utils/email", async (importOriginal) => {
      const original = await importOriginal<typeof import("../../../src/utils/email")>();
      return { ...original, sendEmail };
    });
    process.env.DATABASE_URL = testDatabaseUrl;
    execSync("npx prisma migrate deploy", {
      stdio: "ignore",
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    });
    ({ prisma } = await import("../../../src/utils/db"));
    ({ POST: register } = await import(
      "../../../src/app/api/trips/share/[token]/registrations/route"
    ));
    selfRegistration = await import("../../../src/utils/self-registration");
  });

  beforeEach(async () => {
    vi.stubEnv("NEXTAUTH_URL", "https://blogs.example.test");
    vi.stubEnv("CREATOR_EMAIL", "");
    sendEmail.mockClear();
    selfRegistration.resetSelfRegistrationThrottleForTests();
    await prisma.accountToken.deleteMany();
    await prisma.tripShareLink.deleteMany();
    await prisma.user.deleteMany();
    await prisma.trip.deleteMany();
    await prisma.user.create({
      data: { id: "owner", email: "owner@example.com", name: "Owner", role: "creator", passwordHash: "x" },
    });
    tripId = (
      await prisma.trip.create({
        data: {
          title: "Secret Fjord",
          startDate: new Date("2026-06-01T00:00:00.000Z"),
          endDate: new Date("2026-06-10T00:00:00.000Z"),
          ownerId: "owner",
        },
      })
    ).id;
    await prisma.tripShareLink.create({
      data: { tripId, token: "share-token-1", createdAt: new Date(Date.now() - 60_000) },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    vi.doUnmock("../../../src/utils/email");
  });

  it("still answers 200, removes the new account and its token, and logs one safe line", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await register(
      new Request("http://localhost/api/trips/share/share-token-1/registrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Nora Reader", email: "nora@example.com", language: "en" }),
      }),
      { params: Promise.resolve({ token: "share-token-1" }) },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { accepted: true }, error: null });

    await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(1));
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(errors.mock.calls[0][0]).toBe("self-registration: registration mail not sent");
    expect(errors.mock.calls[0][1]).toMatchObject({ code: "EENVELOPE", responseCode: 550 });
    expectSafeLog(errors.mock.calls);
    expect(await prisma.user.count({ where: { email: "nora@example.com" } })).toBe(0);
    expect(await prisma.accountToken.count()).toBe(0);
  });

  it("does not throttle a retry after a failed send", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const input = {
      tripId,
      shareToken: "share-token-1",
      name: "Nora Reader",
      email: "nora@example.com",
      language: "en" as const,
    };
    await selfRegistration.startSelfRegistration(input);
    await selfRegistration.startSelfRegistration(input);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it("removes the new account when creating its link fails", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(prisma.accountToken, "create").mockRejectedValueOnce(
      Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY" }),
    );

    await selfRegistration.startSelfRegistration({
      tripId,
      shareToken: "share-token-1",
      name: "Nora Reader",
      email: "nora@example.com",
      language: "en",
    });

    expect(sendEmail).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledTimes(1);
    expectSafeLog(errors.mock.calls);
    expect(await prisma.user.count({ where: { email: "nora@example.com" } })).toBe(0);
  });

  it("keeps a pending self-registration but drops the new token when its resend fails", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const user = await prisma.user.create({
      data: {
        email: "nora@example.com",
        name: "Stored Name",
        role: "viewer",
        passwordHash: "x",
        invitationPending: true,
        selfRegistered: true,
      },
    });

    await selfRegistration.startSelfRegistration({
      tripId,
      shareToken: "share-token-1",
      name: "Nora Reader",
      email: "nora@example.com",
      language: "en",
    });

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalledTimes(1);
    expectSafeLog(errors.mock.calls);
    expect(await prisma.user.count({ where: { id: user.id } })).toBe(1);
    expect(await prisma.accountToken.count()).toBe(0);
  });

  it("logs safely when the 'account exists' mail fails", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await prisma.user.create({
      data: { email: "known@example.com", name: "Stored Name", role: "viewer", passwordHash: "x" },
    });

    await selfRegistration.startSelfRegistration({
      tripId,
      shareToken: "share-token-1",
      name: "Nora Reader",
      email: "known@example.com",
      language: "en",
    });

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(errors.mock.calls[0][0]).toBe("self-registration: registration mail not sent");
    expectSafeLog(errors.mock.calls);
  });
});
