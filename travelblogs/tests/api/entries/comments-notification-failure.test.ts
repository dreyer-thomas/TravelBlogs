import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { execSync } from "node:child_process";
import type { PrismaClient } from "@prisma/client";

const getToken = vi.hoisted(() => vi.fn());
const sendEmail = vi.hoisted(() => vi.fn());

vi.mock("next-auth/jwt", () => ({
  getToken,
}));

const testDatabaseUrl = "file:./prisma/test-comments-notification-failing.db";

describe("POST /api/entries/[id]/comments when the mail fails", () => {
  let prisma: PrismaClient;
  let post: (request: Request, context: { params: { id: string } }) => Promise<Response>;

  beforeAll(async () => {
    vi.resetModules();
    vi.doMock("../../../src/utils/email", async (importOriginal) => {
      const original = await importOriginal<typeof import("../../../src/utils/email")>();
      return {
        ...original,
        sendEmail: sendEmail.mockRejectedValue(
          Object.assign(new Error("550 5.1.1 <owner.person@example.com> unknown"), {
            code: "EENVELOPE",
            responseCode: 550,
          }),
        ),
      };
    });
    process.env.DATABASE_URL = testDatabaseUrl;
    execSync("npx prisma migrate deploy", {
      stdio: "ignore",
      env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    });
    ({ prisma } = await import("../../../src/utils/db"));
    ({ POST: post } = await import("../../../src/app/api/entries/[id]/comments/route"));
  });

  afterAll(async () => {
    vi.doUnmock("../../../src/utils/email");
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await prisma.$disconnect();
  });

  it("still saves the comment, answers 201 and logs one safe line", async () => {
    vi.stubEnv("NEXTAUTH_URL", "https://blogs.example.test");
    await prisma.comment.deleteMany();
    await prisma.entry.deleteMany();
    await prisma.tripAccess.deleteMany();
    await prisma.trip.deleteMany();
    await prisma.user.deleteMany();
    const owner = await prisma.user.create({
      data: {
        email: "owner.person@example.com",
        name: "Olivia Owner",
        role: "creator",
        passwordHash: "hash",
      },
    });
    const reader = await prisma.user.create({
      data: {
        email: "reader.person@example.com",
        name: "Rita Reader",
        role: "viewer",
        passwordHash: "hash",
      },
    });
    const trip = await prisma.trip.create({
      data: {
        title: "Secret Iceland Trip",
        startDate: new Date("2025-04-01"),
        endDate: new Date("2025-04-02"),
        ownerId: owner.id,
      },
    });
    await prisma.tripAccess.create({ data: { tripId: trip.id, userId: reader.id } });
    const entry = await prisma.entry.create({
      data: { tripId: trip.id, title: "Hidden Lagoon Day", text: "Hello" },
    });
    getToken.mockResolvedValue({ sub: reader.id, role: "viewer" });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await post(
      new Request(`http://localhost/api/entries/${entry.id}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "Confidential question text", visibility: "private" }),
      }),
      { params: { id: entry.id } },
    );

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.error).toBeNull();
    expect(body.data).toEqual({
      comment: {
        id: expect.any(String),
        entryId: entry.id,
        parentId: null,
        visibility: "private",
        text: "Confidential question text",
        createdAt: expect.any(String),
        author: { id: reader.id, name: "Rita Reader", isTripOwner: false, isContributor: false },
      },
    });
    expect(await prisma.comment.count({ where: { entryId: entry.id } })).toBe(1);

    await vi.waitFor(() => expect(consoleError).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(consoleError).toHaveBeenCalledTimes(1);
    // The failure must come from the send itself, so the leak checks below cover the SMTP error.
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "owner.person@example.com" }),
    );
    expect(consoleError.mock.calls[0][0]).toBe("comment-notice: comment mail not sent");
    const logged = JSON.stringify(consoleError.mock.calls[0]);
    for (const secret of [
      "owner.person@example.com",
      "reader.person@example.com",
      "Olivia Owner",
      "Rita Reader",
      "Secret Iceland Trip",
      "Hidden Lagoon Day",
      "Confidential question text",
      "/entries/",
      "blogs.example.test",
    ]) {
      expect(logged).not.toContain(secret);
    }
  });
});
