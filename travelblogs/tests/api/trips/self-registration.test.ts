import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";

const getToken = vi.hoisted(() => vi.fn());

vi.mock("next-auth/jwt", () => ({
  getToken,
}));

const testDatabaseUrl = "file:./prisma/test-self-registration.db";

const TOKEN_IN_MAIL = /\/set-password\?token=([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/;
const DAY_MS = 24 * 60 * 60 * 1000;

describe("Story 19.5: self-registration from a share link", () => {
  let prisma: PrismaClient;
  let register: typeof import("../../../src/app/api/trips/share/[token]/registrations/route").POST;
  let listUsers: typeof import("../../../src/app/api/users/route").GET;
  let redeem: typeof import("../../../src/app/api/account-tokens/redeem/route").POST;
  let selfRegistration: typeof import("../../../src/utils/self-registration");
  let accountToken: typeof import("../../../src/utils/account-token");
  let email: typeof import("../../../src/utils/email");
  let validateCredentials: typeof import("../../../src/utils/auth").validateCredentials;
  let shareLinkRoute: typeof import("../../../src/app/api/trips/[id]/share-link/route");

  let tripId: string;
  const shareToken = "share-token-1";

  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabaseUrl;
    execSync("npx prisma migrate deploy", {
      stdio: "ignore",
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    });
    ({ prisma } = await import("../../../src/utils/db"));
    ({ POST: register } = await import(
      "../../../src/app/api/trips/share/[token]/registrations/route"
    ));
    ({ GET: listUsers } = await import("../../../src/app/api/users/route"));
    ({ POST: redeem } = await import("../../../src/app/api/account-tokens/redeem/route"));
    selfRegistration = await import("../../../src/utils/self-registration");
    accountToken = await import("../../../src/utils/account-token");
    email = await import("../../../src/utils/email");
    ({ validateCredentials } = await import("../../../src/utils/auth"));
    shareLinkRoute = await import("../../../src/app/api/trips/[id]/share-link/route");
  });

  beforeEach(async () => {
    vi.stubEnv("NEXTAUTH_URL", "https://blogs.example.test");
    vi.stubEnv("CREATOR_EMAIL", "");
    vi.stubEnv("CREATOR_PASSWORD", "");
    getToken.mockReset();
    email.clearEmailOutbox();
    selfRegistration.resetSelfRegistrationThrottleForTests();
    await prisma.tripAccess.deleteMany();
    await prisma.accountToken.deleteMany();
    await prisma.tripShareLink.deleteMany();
    await prisma.user.deleteMany();
    await prisma.trip.deleteMany();
    await prisma.user.create({
      data: { id: "owner", email: "owner@example.com", name: "Owner", role: "creator", passwordHash: "x" },
    });
    const trip = await prisma.trip.create({
      data: {
        title: "Norway $& {{url}}",
        startDate: new Date("2026-06-01T00:00:00.000Z"),
        endDate: new Date("2026-06-10T00:00:00.000Z"),
        ownerId: "owner",
      },
    });
    tripId = trip.id;
    await prisma.tripShareLink.create({
      data: { tripId, token: shareToken, createdAt: new Date(Date.now() - 60_000) },
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const post = (body: unknown, token = shareToken) =>
    register(
      new Request(`http://localhost/api/trips/share/${token}/registrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      { params: Promise.resolve({ token }) },
    );

  const run = (input: Partial<Parameters<typeof selfRegistration.startSelfRegistration>[0]> = {}) =>
    selfRegistration.startSelfRegistration({
      tripId,
      shareToken,
      name: "Nora Reader",
      email: "nora@example.com",
      language: "en",
      ...input,
    });

  const tokenFromMail = (index = 0) => {
    const match = email.getEmailOutbox()[index].text.match(TOKEN_IN_MAIL);
    expect(match).not.toBeNull();
    return match![1];
  };

  const redeemToken = (token: string, password = "NewPass456!") =>
    redeem(
      new Request("http://localhost/api/account-tokens/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      }),
    );

  const createAccount = (
    address: string,
    data: Partial<{
      name: string;
      isActive: boolean;
      invitationPending: boolean;
      selfRegistered: boolean;
      preferredLanguage: "de" | "en";
      createdAt: Date;
    }> = {},
  ) =>
    prisma.user.create({
      data: { email: address, name: "Stored Name", role: "viewer", passwordHash: "x", ...data },
    });

  describe("the route", () => {
    it("answers 200 accepted, then mails a new address and creates a pending account without access", async () => {
      const response = await post({ name: "Nora Reader", email: " Nora@Example.com ", language: "en" });

      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ data: { accepted: true }, error: null });

      await vi.waitFor(() => expect(email.getEmailOutbox()).toHaveLength(1));
      const [mail] = email.getEmailOutbox();
      expect(mail.to).toBe("nora@example.com");
      expect(mail.subject).toBe('Confirm your TravelBlogs account for "Norway $& {{url}}"');
      // Neutral greeting: the typed name never goes into a mail to the typed address (review).
      expect(mail.text.startsWith("Hello,\n")).toBe(true);
      expect(mail.text).not.toContain("Nora Reader");
      expect(mail.text).toContain('the trip "Norway $& {{url}}"');
      expect(mail.text).toContain("https://blogs.example.test/set-password?token=");
      expect(mail.text).toContain("within 7 days");

      const user = await prisma.user.findUniqueOrThrow({ where: { email: "nora@example.com" } });
      expect(user).toMatchObject({
        name: "Nora Reader",
        role: "viewer",
        invitationPending: true,
        selfRegistered: true,
        registeredViaTripId: tripId,
        preferredLanguage: "en",
        isActive: true,
      });
      expect(await prisma.tripAccess.count({ where: { userId: user.id } })).toBe(0);
      const token = await prisma.accountToken.findFirstOrThrow({ where: { userId: user.id } });
      expect(token.type).toBe("signup");
      expect(token.tripId).toBe(tripId);
      expect(token.expiresAt.getTime() - token.createdAt.getTime()).toBeGreaterThanOrEqual(7 * DAY_MS - 1000);

      // Pending: no sign-in, whatever password is tried.
      expect((await validateCredentials("nora@example.com", "anything")).success).toBe(false);
    });

    it("answers a known address with exactly the same body", async () => {
      await createAccount("known@example.com");
      const fresh = await post({ name: "A", email: "fresh@example.com", language: "en" });
      const known = await post({ name: "A", email: "known@example.com", language: "en" });
      expect(await fresh.text()).toBe(await known.text());
      expect(fresh.status).toBe(known.status);
      await vi.waitFor(() => expect(email.getEmailOutbox()).toHaveLength(2));
    });

    it("answers 404 for an unknown share token and creates nothing", async () => {
      const response = await post({ name: "A", email: "a@example.com" }, "nope");
      expect(response.status).toBe(404);
      expect((await response.json()).error.code).toBe("NOT_FOUND");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(await prisma.user.count({ where: { email: "a@example.com" } })).toBe(0);
      expect(email.getEmailOutbox()).toHaveLength(0);
    });

    it("rejects invalid JSON, missing or invalid fields and unknown keys with 400", async () => {
      const cases: unknown[] = [
        "{",
        { email: "a@example.com" },
        { name: "  ", email: "a@example.com" },
        { name: "A", email: "not-an-address" },
        { name: "x".repeat(101), email: "a@example.com" },
        { name: "A", email: "a@example.com", language: "fr" },
        { name: "A", email: "a@example.com", password: "secret123" },
        { name: "Line\nbreak", email: "a@example.com" },
        { name: "Tab\there", email: "a@example.com" },
      ];
      for (const body of cases) {
        const response = await post(body);
        expect(response.status).toBe(400);
        const { error } = await response.json();
        expect(error.code).toBe(body === "{" ? "INVALID_JSON" : "VALIDATION_ERROR");
      }
      expect(await prisma.user.count({ where: { email: "a@example.com" } })).toBe(0);
    });

    it("defaults to German and ignores a session", async () => {
      getToken.mockResolvedValue({ sub: "owner" });
      const response = await post({ name: "Nora", email: "nora@example.com" });
      expect(response.status).toBe(200);
      await vi.waitFor(() => expect(email.getEmailOutbox()).toHaveLength(1));
      expect(email.getEmailOutbox()[0].subject).toBe(
        "Bestätige dein TravelBlogs-Konto für „Norway $& {{url}}“",
      );
    });
  });

  describe("confirming", () => {
    it("joins every trip whose signup link is still current, not revoked ones (review)", async () => {
      const makeTrip = async (title: string, token: string) => {
        const trip = await prisma.trip.create({
          data: {
            title,
            startDate: new Date("2026-06-01T00:00:00.000Z"),
            endDate: new Date("2026-06-10T00:00:00.000Z"),
            ownerId: "owner",
          },
        });
        await prisma.tripShareLink.create({
          data: { tripId: trip.id, token, createdAt: new Date(Date.now() - 60_000) },
        });
        return trip.id;
      };
      const tripB = await makeTrip("Iceland", "share-b");
      const tripC = await makeTrip("Faroe", "share-c");

      await run();
      selfRegistration.resetSelfRegistrationThrottleForTests();
      await run({ tripId: tripB, shareToken: "share-b" });
      selfRegistration.resetSelfRegistrationThrottleForTests();
      await run({ tripId: tripC, shareToken: "share-c" });
      // Trip C's link is revoked before the confirmation.
      await prisma.tripShareLink.delete({ where: { tripId: tripC } });

      expect((await redeemToken(tokenFromMail(1))).status).toBe(200);

      const user = await prisma.user.findUniqueOrThrow({ where: { email: "nora@example.com" } });
      expect(user.registeredViaTripId).toBe(tripB);
      const access = await prisma.tripAccess.findMany({ where: { userId: user.id } });
      expect(access.map((row) => row.tripId).sort()).toEqual([tripId, tripB].sort());
      expect(access.every((row) => row.canContribute === false)).toBe(true);
      // All links are used now.
      expect(await accountToken.findUsableAccountToken(tokenFromMail(0))).toBeNull();
    });

    it("redeems the signup link: active viewer, markers, TripAccess, sign-in works", async () => {
      await run();
      const raw = tokenFromMail();
      const usable = await accountToken.findUsableAccountToken(raw);
      expect(usable).toMatchObject({ type: "signup", tripId });

      const response = await redeemToken(raw);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ data: { type: "signup", tripId }, error: null });

      const user = await prisma.user.findUniqueOrThrow({ where: { email: "nora@example.com" } });
      expect(user).toMatchObject({
        role: "viewer",
        invitationPending: false,
        selfRegistered: true,
        registeredViaTripId: tripId,
        mustChangePassword: false,
      });
      const access = await prisma.tripAccess.findUniqueOrThrow({
        where: { tripId_userId: { tripId, userId: user.id } },
      });
      expect(access.canContribute).toBe(false);
      expect((await validateCredentials("nora@example.com", "NewPass456!")).success).toBe(true);
      expect(await accountToken.findUsableAccountToken(raw)).toBeNull();
      expect((await redeemToken(raw)).status).toBe(400);
    });

    it("mails in German for a German visitor", async () => {
      await run({ language: "de" });
      const [mail] = email.getEmailOutbox();
      expect(mail.subject).toBe("Bestätige dein TravelBlogs-Konto für „Norway $& {{url}}“");
      expect(mail.text.startsWith("Hallo,\n")).toBe(true);
      expect(mail.text).toContain("innerhalb von 7 Tagen");
      expect(mail.text).toContain("automatisch gelöscht");
      expect((await prisma.user.findUniqueOrThrow({ where: { email: "nora@example.com" } })).preferredLanguage).toBe("de");
    });
  });

  describe("an address that already exists", () => {
    it("mails an active account the 'account exists' notice in its language, with its stored name", async () => {
      await createAccount("known@example.com", { name: "Stored Name", preferredLanguage: "de" });

      await run({ email: "known@example.com", name: "Typed Name", language: "en" });

      expect(await prisma.user.count({ where: { email: "known@example.com" } })).toBe(1);
      expect(await prisma.accountToken.count()).toBe(0);
      const outbox = email.getEmailOutbox();
      expect(outbox).toHaveLength(1);
      expect(outbox[0].to).toBe("known@example.com");
      expect(outbox[0].subject).toBe("Du hast bereits ein TravelBlogs-Konto");
      expect(outbox[0].text).toContain("Hallo Stored Name,");
      expect(outbox[0].text).not.toContain("Typed Name");
      expect(outbox[0].text).toContain(
        `https://blogs.example.test/sign-in?callbackUrl=%2Ftrips%2Fshare%2F${shareToken}`,
      );
      expect(outbox[0].text).toContain("„Passwort vergessen?“");
      expect(outbox[0].text).not.toContain("set-password");
    });

    it("mails the English notice to an English account", async () => {
      await createAccount("known@example.com", { preferredLanguage: "en" });
      await run({ email: "known@example.com" });
      const [mail] = email.getEmailOutbox();
      expect(mail.subject).toBe("You already have a TravelBlogs account");
      expect(mail.text).toContain('"Forgot password?"');
    });

    it("sends nothing for an inactive account, the env creator or an open admin invitation", async () => {
      vi.stubEnv("CREATOR_EMAIL", "boss@example.com");
      await createAccount("inactive@example.com", { isActive: false });
      await createAccount("invited@example.com", { invitationPending: true });

      for (const address of ["inactive@example.com", "boss@example.com", "invited@example.com"]) {
        const response = await post({ name: "A", email: address, language: "en" });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ data: { accepted: true }, error: null });
        await run({ email: address });
      }

      expect(email.getEmailOutbox()).toHaveLength(0);
      expect(await prisma.user.count({ where: { email: "boss@example.com" } })).toBe(0);
      expect(await prisma.accountToken.count()).toBe(0);
    });

    it("sends a pending self-registration a fresh link and throttles repeats", async () => {
      await run({ name: "First Name" });
      selfRegistration.resetSelfRegistrationThrottleForTests();
      await run({ name: "Second Name", language: "de" });

      const outbox = email.getEmailOutbox();
      expect(outbox).toHaveLength(2);
      expect(outbox[1].text.startsWith("Hallo,\n")).toBe(true);
      expect(outbox[1].text).not.toContain("Second Name");
      expect((await prisma.user.findUniqueOrThrow({ where: { email: "nora@example.com" } })).name).toBe(
        "First Name",
      );
      expect(await prisma.user.count({ where: { email: "nora@example.com" } })).toBe(1);
      expect(await prisma.accountToken.count({ where: { type: "signup" } })).toBe(2);
      // Both links still work until they expire.
      expect(await accountToken.findUsableAccountToken(tokenFromMail(0))).not.toBeNull();
      expect(await accountToken.findUsableAccountToken(tokenFromMail(1))).not.toBeNull();

      // Within 5 minutes: nothing more.
      await run();
      expect(email.getEmailOutbox()).toHaveLength(2);
      expect(await prisma.accountToken.count()).toBe(2);
    });

    it("throttles per address for 5 minutes", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        await createAccount("known@example.com");
        await run({ email: "known@example.com" });
        await run({ email: "known@example.com" });
        expect(email.getEmailOutbox()).toHaveLength(1);
        vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1);
        await run({ email: "known@example.com" });
        expect(email.getEmailOutbox()).toHaveLength(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("revoked or regenerated share link", () => {
    it("a regenerated link kills an unused signup link; access already granted stays", async () => {
      await run({ email: "early@example.com" });
      const early = tokenFromMail(0);
      await redeemToken(early);
      await run({ email: "late@example.com" });
      const late = tokenFromMail(1);

      await prisma.tripShareLink.update({
        where: { tripId },
        data: { token: "share-token-2", createdAt: new Date(Date.now() + 1000) },
      });

      expect(await accountToken.findUsableAccountToken(late)).toBeNull();
      const response = await redeemToken(late);
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe("TOKEN_INVALID");
      const lateUser = await prisma.user.findUniqueOrThrow({ where: { email: "late@example.com" } });
      expect(lateUser.invitationPending).toBe(true);
      expect(await prisma.tripAccess.count({ where: { userId: lateUser.id } })).toBe(0);

      const earlyUser = await prisma.user.findUniqueOrThrow({ where: { email: "early@example.com" } });
      expect(await prisma.tripAccess.count({ where: { userId: earlyUser.id } })).toBe(1);

      const old = await post({ name: "A", email: "x@example.com" });
      expect(old.status).toBe(404);
    });

    it("a revoked link kills an unused signup link", async () => {
      await run();
      const raw = tokenFromMail();
      await prisma.tripShareLink.delete({ where: { tripId } });
      expect(await accountToken.findUsableAccountToken(raw)).toBeNull();
      expect((await redeemToken(raw)).status).toBe(400);
      expect(await prisma.tripAccess.count()).toBe(0);
    });

    it("the real regenerate and revoke routes kill unused signup links", async () => {
      getToken.mockResolvedValue({ sub: "owner", role: "creator" });
      await run();
      const first = tokenFromMail(0);
      await new Promise((resolve) => setTimeout(resolve, 5));

      const rotated = await shareLinkRoute.PATCH(
        new Request(`http://localhost/api/trips/${tripId}/share-link`, { method: "PATCH" }) as never,
        { params: { id: tripId } },
      );
      expect(rotated.status).toBe(200);
      expect(await accountToken.findUsableAccountToken(first)).toBeNull();

      const newToken = (await prisma.tripShareLink.findUniqueOrThrow({ where: { tripId } })).token;
      selfRegistration.resetSelfRegistrationThrottleForTests();
      await run({ shareToken: newToken });
      const second = tokenFromMail(1);
      expect(await accountToken.findUsableAccountToken(second)).not.toBeNull();

      const revoked = await shareLinkRoute.DELETE(
        new Request(`http://localhost/api/trips/${tripId}/share-link`, { method: "DELETE" }) as never,
        { params: { id: tripId } },
      );
      expect(revoked.status).toBe(200);
      expect(await accountToken.findUsableAccountToken(second)).toBeNull();
      expect((await redeemToken(second)).status).toBe(400);
    });

    it("leaves no working link when the share link changed while the registration ran", async () => {
      // The route resolved the trip through "share-token-1"; by the time the detached work runs, the
      // owner has regenerated the link.
      await prisma.tripShareLink.update({
        where: { tripId },
        data: { token: "share-token-2", createdAt: new Date(Date.now() - 1000) },
      });

      await run();

      expect(email.getEmailOutbox()).toHaveLength(0);
      expect(await prisma.user.count({ where: { email: "nora@example.com" } })).toBe(0);
      expect(await prisma.accountToken.count()).toBe(0);

      // A pending registration that asks again through the dead link keeps its account, gets no link.
      await createAccount("pending@example.com", { invitationPending: true, selfRegistered: true });
      await run({ email: "pending@example.com" });
      expect(email.getEmailOutbox()).toHaveLength(0);
      expect(await prisma.accountToken.count()).toBe(0);
      expect(await prisma.user.count({ where: { email: "pending@example.com" } })).toBe(1);
    });

    it("deleting the trip deletes its signup tokens", async () => {
      await run();
      expect(await prisma.accountToken.count()).toBe(1);
      await prisma.trip.delete({ where: { id: tripId } });
      expect(await prisma.accountToken.count()).toBe(0);
    });

    it("never treats a signup token without a trip as valid", async () => {
      await run();
      const raw = tokenFromMail();
      await prisma.accountToken.updateMany({ data: { tripId: null } });
      expect(await accountToken.findUsableAccountToken(raw)).toBeNull();
      expect((await redeemToken(raw)).status).toBe(400);
    });
  });

  describe("failures", () => {
    it("does nothing without NEXTAUTH_URL and logs one fixed line", async () => {
      vi.stubEnv("NEXTAUTH_URL", "");
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await run();
      expect(await prisma.user.count({ where: { email: "nora@example.com" } })).toBe(0);
      expect(email.getEmailOutbox()).toHaveLength(0);
      expect(errors).toHaveBeenCalledTimes(1);
      expect(errors.mock.calls[0]).toEqual([
        "self-registration: NEXTAUTH_URL not set; registration mail not sent",
      ]);
    });
  });

  describe("purging unconfirmed registrations", () => {
    const seed = async () => {
      const stale = await createAccount("stale@example.com", {
        invitationPending: true,
        selfRegistered: true,
        createdAt: new Date(Date.now() - 8 * DAY_MS),
      });
      await prisma.accountToken.create({
        data: {
          userId: stale.id,
          type: "signup",
          tripId,
          tokenHash: "stale-hash",
          expiresAt: new Date(Date.now() - DAY_MS),
          createdAt: new Date(Date.now() - 8 * DAY_MS),
        },
      });
      const live = await createAccount("live@example.com", {
        invitationPending: true,
        selfRegistered: true,
        createdAt: new Date(Date.now() - 8 * DAY_MS),
      });
      await prisma.accountToken.create({
        data: {
          userId: live.id,
          type: "signup",
          tripId,
          tokenHash: "live-hash",
          expiresAt: new Date(Date.now() + DAY_MS),
        },
      });
      await createAccount("young@example.com", {
        invitationPending: true,
        selfRegistered: true,
        createdAt: new Date(Date.now() - 6 * DAY_MS),
      });
      await createAccount("invited@example.com", {
        invitationPending: true,
        createdAt: new Date(Date.now() - 30 * DAY_MS),
      });
      await createAccount("confirmed@example.com", {
        selfRegistered: true,
        createdAt: new Date(Date.now() - 30 * DAY_MS),
      });
    };

    const remaining = async () =>
      (await prisma.user.findMany({ select: { email: true }, orderBy: { email: "asc" } })).map(
        (user) => user.email,
      );

    it("runs on the next registration", async () => {
      await seed();
      await run({ email: "someone@example.com" });
      expect(await remaining()).toEqual([
        "confirmed@example.com",
        "invited@example.com",
        "live@example.com",
        "owner@example.com",
        "someone@example.com",
        "young@example.com",
      ]);
      expect(await prisma.accountToken.count({ where: { tokenHash: "stale-hash" } })).toBe(0);
    });

    it("runs when an administrator loads the user list", async () => {
      await seed();
      getToken.mockResolvedValue({ sub: "owner", role: "administrator" });
      await prisma.user.update({ where: { id: "owner" }, data: { role: "administrator" } });
      const response = await listUsers(new Request("http://localhost/api/users") as never);
      expect(response.status).toBe(200);
      const emails = ((await response.json()).data as { email: string }[]).map((user) => user.email);
      expect(emails).not.toContain("stale@example.com");
      expect(emails).toEqual(expect.arrayContaining(["live@example.com", "young@example.com", "invited@example.com"]));
    });

    it("a failing purge never breaks the user list", async () => {
      getToken.mockResolvedValue({ sub: "owner", role: "administrator" });
      await prisma.user.update({ where: { id: "owner" }, data: { role: "administrator" } });
      vi.spyOn(prisma.user, "deleteMany").mockRejectedValueOnce(new Error("disk <a@b.c> full"));
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const response = await listUsers(new Request("http://localhost/api/users") as never);
      expect(response.status).toBe(200);
      expect(errors.mock.calls[0][0]).toBe("self-registration: purge failed");
      expect(JSON.stringify(errors.mock.calls)).not.toContain("a@b.c");
    });
  });

  it("a password reset is never sent to a pending self-registration", async () => {
    const { requestPasswordReset } = await import("../../../src/utils/password-reset");
    await run();
    email.clearEmailOutbox();
    await requestPasswordReset("nora@example.com");
    expect(email.getEmailOutbox()).toHaveLength(0);
    expect(await prisma.accountToken.count({ where: { type: "reset" } })).toBe(0);
  });
});
