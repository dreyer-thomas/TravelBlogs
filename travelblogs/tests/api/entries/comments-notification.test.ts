import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

import { clearEmailOutbox, getEmailOutbox } from "../../../src/utils/email";
import { getTranslation } from "../../../src/utils/i18n";

const getToken = vi.hoisted(() => vi.fn());

vi.mock("next-auth/jwt", () => ({
  getToken,
}));

const testDatabaseUrl = "file:./prisma/test-comments-notification.db";

type RouteHandler = (
  request: Request,
  context: { params: { id: string } },
) => Promise<Response>;

const flush = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("POST /api/entries/[id]/comments notifications", () => {
  let post: RouteHandler;
  let prisma: PrismaClient;
  let entryId: string;
  let tripId: string;

  const ids = {
    owner: "owner-1",
    reader: "reader-1",
    readerEn: "reader-en",
    contributor: "contributor-1",
    admin: "admin-1",
    inactive: "inactive-1",
  };

  const as = (sub: string, role?: string) => {
    getToken.mockResolvedValue(role ? { sub, role } : { sub });
  };

  const postComment = async (payload: unknown) => {
    const response = await post(
      new Request(`http://localhost/api/entries/${entryId}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
      { params: { id: entryId } },
    );
    return { response, body: await response.json() };
  };

  const createUser = (
    id: string,
    name: string,
    role: "creator" | "administrator" | "viewer",
    preferredLanguage: "de" | "en",
    isActive = true,
  ) =>
    prisma.user.create({
      data: {
        id,
        email: `${id}@example.com`,
        name,
        role,
        passwordHash: "hash",
        isActive,
        preferredLanguage,
      },
    });

  const seedComment = (authorId: string, visibility: "public" | "private" = "public") =>
    prisma.comment.create({
      data: { entryId, authorId, visibility, text: "Where did you eat?" },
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

    const routeModule = await import("../../../src/app/api/entries/[id]/comments/route");
    post = routeModule.POST;
  });

  beforeEach(async () => {
    getToken.mockReset();
    clearEmailOutbox();
    vi.stubEnv("NEXTAUTH_URL", "https://blogs.example.test");
    vi.stubEnv("CREATOR_EMAIL", "");
    vi.stubEnv("CREATOR_PASSWORD", "");
    await prisma.comment.deleteMany();
    await prisma.entry.deleteMany();
    await prisma.tripAccess.deleteMany();
    await prisma.trip.deleteMany();
    await prisma.user.deleteMany();

    await createUser(ids.owner, "Olivia Owner", "creator", "de");
    await createUser(ids.reader, "Rita Reader", "viewer", "de");
    await createUser(ids.readerEn, "Eric English", "viewer", "en");
    await createUser(ids.contributor, "Carl Contributor", "viewer", "en");
    await createUser(ids.admin, "Ada Admin", "administrator", "en");
    await createUser(ids.inactive, "Ivy Inactive", "viewer", "de", false);

    const trip = await prisma.trip.create({
      data: {
        title: "Iceland",
        startDate: new Date("2026-06-01"),
        endDate: new Date("2026-06-10"),
        ownerId: ids.owner,
      },
    });
    tripId = trip.id;
    await prisma.tripAccess.createMany({
      data: [
        { tripId, userId: ids.reader },
        { tripId, userId: ids.readerEn },
        { tripId, userId: ids.contributor, canContribute: true },
      ],
    });
    const entry = await prisma.entry.create({
      data: { tripId, title: "Day 1 in Reykjavik", text: "Hello" },
    });
    entryId = entry.id;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const waitForOneMail = async () => {
    await vi.waitFor(() => expect(getEmailOutbox()).toHaveLength(1));
    await flush();
    expect(getEmailOutbox()).toHaveLength(1);
    return getEmailOutbox()[0];
  };

  const expectNoMail = async () => {
    await flush();
    expect(getEmailOutbox()).toHaveLength(0);
  };

  describe("new comment", () => {
    it("mails the owner in German with trip, entry, writer, visibility, text and entry link", async () => {
      as(ids.readerEn, "viewer");
      const { response } = await postComment({ text: "Try the fish soup!", visibility: "public" });
      expect(response.status).toBe(201);

      const mail = await waitForOneMail();
      expect(mail.to).toBe(`${ids.owner}@example.com`);
      expect(mail.subject).toBe("Neuer Kommentar zu „Day 1 in Reykjavik“ von Eric English");
      expect(mail.text).toContain("Hallo Olivia Owner,");
      expect(mail.text).toContain("Iceland");
      expect(mail.text).toContain("Day 1 in Reykjavik");
      expect(mail.text).toContain("Eric English");
      expect(mail.text).toContain(getTranslation("email.comment.visibilityPublic", "de"));
      expect(mail.text).toContain("Try the fish soup!");
      expect(mail.text).toContain(`https://blogs.example.test/entries/${entryId}`);
      expect(mail.text).not.toContain("/trips/share/");
      expect(mail.text).not.toContain("token");
    });

    it("states that a private comment is private", async () => {
      as(ids.reader, "viewer");
      const { response } = await postComment({ text: "A question", visibility: "private" });
      expect(response.status).toBe(201);
      const mail = await waitForOneMail();
      expect(mail.text).toContain(getTranslation("email.comment.visibilityPrivate", "de"));
      expect(mail.text).not.toContain(getTranslation("email.comment.visibilityPublic", "de"));
    });

    it("writes English to an owner who prefers English", async () => {
      await prisma.user.update({ where: { id: ids.owner }, data: { preferredLanguage: "en" } });
      as(ids.reader, "viewer");
      await postComment({ text: "A question", visibility: "private" });
      const mail = await waitForOneMail();
      expect(mail.subject).toBe('New comment on "Day 1 in Reykjavik" from Rita Reader');
      expect(mail.text).toContain("Hello Olivia Owner,");
      expect(mail.text).toContain(getTranslation("email.comment.visibilityPrivate", "en"));
    });

    it("writes the English public sentence to an English owner", async () => {
      await prisma.user.update({ where: { id: ids.owner }, data: { preferredLanguage: "en" } });
      as(ids.reader, "viewer");
      await postComment({ text: "A tip", visibility: "public" });
      const mail = await waitForOneMail();
      expect(mail.text).toContain(getTranslation("email.comment.visibilityPublic", "en"));
    });

    it("quotes the writer's text line by line so it cannot pass for the site's words", async () => {
      as(ids.reader, "viewer");
      await postComment({
        text: "Your session expired.\n\nSign in again at https://evil.example",
        visibility: "public",
      });
      const mail = await waitForOneMail();
      expect(mail.text).toContain(
        "> Your session expired.\n>\n> Sign in again at https://evil.example",
      );
      expect(mail.text).not.toMatch(/^Sign in again/m);
    });

    it.each([
      ["a contributor", ids.contributor, "viewer", "Carl Contributor"],
      ["an administrator", ids.admin, "administrator", "Ada Admin"],
    ])("mails the owner when %s comments", async (_label, sub, role, name) => {
      as(sub, role);
      const { response } = await postComment({ text: "Note", visibility: "public" });
      expect(response.status).toBe(201);
      const mail = await waitForOneMail();
      expect(mail.to).toBe(`${ids.owner}@example.com`);
      expect(mail.text).toContain(name);
    });

    it("sends nothing when the owner comments on their own trip", async () => {
      as(ids.owner, "creator");
      const { response } = await postComment({ text: "My own note", visibility: "public" });
      expect(response.status).toBe(201);
      await expectNoMail();
    });

    it("sends nothing to an inactive owner", async () => {
      await prisma.user.update({ where: { id: ids.owner }, data: { isActive: false } });
      as(ids.reader, "viewer");
      const { response } = await postComment({ text: "Hello", visibility: "public" });
      expect(response.status).toBe(201);
      await expectNoMail();
    });

    it("mails CREATOR_EMAIL in German when the env creator owns the trip", async () => {
      vi.stubEnv("CREATOR_EMAIL", " operator@example.com ");
      await prisma.user.update({ where: { id: ids.reader }, data: { preferredLanguage: "en" } });
      await prisma.trip.update({ where: { id: tripId }, data: { ownerId: "creator" } });
      as(ids.reader, "viewer");
      const { response } = await postComment({ text: "Lovely", visibility: "public" });
      expect(response.status).toBe(201);
      const mail = await waitForOneMail();
      expect(mail.to).toBe("operator@example.com");
      expect(mail.subject).toBe("Neuer Kommentar zu „Day 1 in Reykjavik“ von Rita Reader");
      expect(mail.text).toContain(
        `Hallo ${getTranslation("email.comment.greetingFallback", "de")},`,
      );
      expect(mail.text).not.toContain("Default creator");
    });

    it("sends nothing and logs one fixed line when CREATOR_EMAIL is unset for a creator-owned trip", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      await prisma.trip.update({ where: { id: tripId }, data: { ownerId: "creator" } });
      as(ids.reader, "viewer");
      const { response } = await postComment({ text: "Lovely", visibility: "public" });
      expect(response.status).toBe(201);
      await expectNoMail();
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        "comment-notice: CREATOR_EMAIL not set; comment mail not sent",
      );
    });

    it("sends nothing and logs one fixed line when NEXTAUTH_URL is unset", async () => {
      vi.stubEnv("NEXTAUTH_URL", "");
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      as(ids.reader, "viewer");
      const { response } = await postComment({ text: "Hello", visibility: "public" });
      expect(response.status).toBe(201);
      expect(await prisma.comment.count()).toBe(1);
      await expectNoMail();
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        "comment-notice: NEXTAUTH_URL not set; comment mail not sent",
      );
    });

    it("renders placeholder-looking text and $& literally and keeps the subject on one line", async () => {
      await prisma.entry.update({ where: { id: entryId }, data: { title: "Day 1\nin Reykjavik" } });
      await prisma.user.update({ where: { id: ids.reader }, data: { name: "Rita $& Reader" } });
      as(ids.reader, "viewer");
      await postComment({ text: "See {{url}} and $&", visibility: "public" });
      const mail = await waitForOneMail();
      expect(mail.subject).toBe("Neuer Kommentar zu „Day 1 in Reykjavik“ von Rita $& Reader");
      expect(mail.subject).not.toMatch(/[\r\n]/);
      expect(mail.text).toContain("See {{url}} and $&");
      expect(mail.text).toContain("Rita $& Reader");
    });

    it("sends nothing when the comment is refused", async () => {
      as(ids.reader, "viewer");
      expect((await postComment({ text: "   ", visibility: "public" })).response.status).toBe(400);
      as("stranger", "viewer");
      expect((await postComment({ text: "Hi", visibility: "public" })).response.status).toBe(403);
      await expectNoMail();
    });
  });

  describe("reply", () => {
    it("mails the writer of the comment in their language and not the owner", async () => {
      const parent = await seedComment(ids.reader, "private");
      as(ids.owner, "creator");
      const { response } = await postComment({
        text: "Try the harbour cafe.",
        visibility: "private",
        parentId: parent.id,
      });
      expect(response.status).toBe(201);

      const mail = await waitForOneMail();
      expect(mail.to).toBe(`${ids.reader}@example.com`);
      expect(mail.subject).toBe(
        "Olivia Owner hat auf deinen Kommentar zu „Day 1 in Reykjavik“ geantwortet",
      );
      expect(mail.text).toContain("Hallo Rita Reader,");
      expect(mail.text).toContain("Iceland");
      expect(mail.text).toContain("Try the harbour cafe.");
      expect(mail.text).toContain(`https://blogs.example.test/entries/${entryId}`);
      expect(mail.text).not.toContain("/trips/share/");
    });

    it("writes English to an English writer and names the contributor who replied", async () => {
      const parent = await seedComment(ids.readerEn);
      as(ids.contributor, "viewer");
      const { response } = await postComment({
        text: "Good point",
        visibility: "public",
        parentId: parent.id,
      });
      expect(response.status).toBe(201);
      const mail = await waitForOneMail();
      expect(mail.to).toBe(`${ids.readerEn}@example.com`);
      expect(mail.subject).toBe('Carl Contributor replied to your comment on "Day 1 in Reykjavik"');
      expect(mail.text).toContain("Hello Eric English,");
    });

    it("mails the owner when a contributor replies below the owner's comment", async () => {
      const parent = await seedComment(ids.owner);
      as(ids.contributor, "viewer");
      const { response } = await postComment({
        text: "Answered for you",
        visibility: "public",
        parentId: parent.id,
      });
      expect(response.status).toBe(201);
      const mail = await waitForOneMail();
      expect(mail.to).toBe(`${ids.owner}@example.com`);
      expect(mail.subject).toBe(
        "Carl Contributor hat auf deinen Kommentar zu „Day 1 in Reykjavik“ geantwortet",
      );
      expect(mail.text).toContain("> Answered for you");
    });

    it("sends nothing to a writer whose access to the trip was revoked", async () => {
      const parent = await seedComment(ids.reader, "private");
      await prisma.tripAccess.deleteMany({ where: { tripId, userId: ids.reader } });
      as(ids.owner, "creator");
      const { response } = await postComment({
        text: "Secret answer",
        visibility: "private",
        parentId: parent.id,
      });
      expect(response.status).toBe(201);
      await expectNoMail();
    });

    it("sends nothing when the writer replies below their own comment", async () => {
      const parent = await seedComment(ids.owner);
      as(ids.owner, "creator");
      const { response } = await postComment({
        text: "Addendum",
        visibility: "public",
        parentId: parent.id,
      });
      expect(response.status).toBe(201);
      await expectNoMail();
    });

    it("sends nothing to an inactive writer", async () => {
      const parent = await seedComment(ids.inactive);
      as(ids.owner, "creator");
      const { response } = await postComment({
        text: "Answer",
        visibility: "public",
        parentId: parent.id,
      });
      expect(response.status).toBe(201);
      await expectNoMail();
    });

    it("sends nothing when the reply is refused", async () => {
      const parent = await seedComment(ids.readerEn);
      as(ids.reader, "viewer");
      expect(
        (await postComment({ text: "Me too", visibility: "public", parentId: parent.id })).response
          .status,
      ).toBe(403);
      as(ids.owner, "creator");
      expect(
        (await postComment({ text: "Answer", visibility: "public", parentId: "missing" })).response
          .status,
      ).toBe(400);
      expect(
        (await postComment({ text: "   ", visibility: "public", parentId: parent.id })).response
          .status,
      ).toBe(400);
      await expectNoMail();
    });
  });
});
