import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { z } from "zod";

import { prisma } from "../../../../../utils/db";
import {
  buildVisibleCommentsWhere,
  canSeePrivateComments,
  commentSelect,
  commentTextMaxLength,
  serializeComment,
} from "../../../../../utils/comments";
import { ensureDefaultCreator } from "../../../../../utils/default-creator";
import { ensureActiveAccount } from "../../../../../utils/roles";
import { hasTripAccess } from "../../../../../utils/trip-access";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> | { id: string } };

const jsonError = (status: number, code: string, message: string) => {
  return NextResponse.json(
    {
      data: null,
      error: { code, message },
    },
    { status },
  );
};

const accountExists = async (userId: string) => {
  if (userId === "creator") {
    return true;
  }
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  return Boolean(account);
};

const getUser = async (request: NextRequest) => {
  try {
    const token = await getToken({ req: request });
    if (!token?.sub) {
      return null;
    }
    return {
      id: token.sub,
      role:
        typeof token.role === "string"
          ? token.role
          : token.sub === "creator"
            ? "creator"
            : null,
    };
  } catch {
    return null;
  }
};

// `.strict()`: a `parentId` (or any other key) is a 400 until replies arrive in Story 19.3.
const createCommentSchema = z
  .object({
    text: z
      .string({ message: "Comment text is required." })
      .trim()
      .min(1, "Comment text is required.")
      .max(
        commentTextMaxLength,
        `Comment must be ${commentTextMaxLength} characters or fewer.`,
      ),
    visibility: z.enum(["private", "public"], {
      message: "Visibility must be private or public.",
    }),
  })
  .strict();

/**
 * Same order and codes as GET /api/entries/[id]: 401 no session, 403 inactive, 404 unknown entry,
 * 403 no access to the trip.
 */
const authorize = async (request: NextRequest, context: RouteContext) => {
  const { id } = await context.params;

  const user = await getUser(request);
  if (!user) {
    return { error: jsonError(401, "UNAUTHORIZED", "Authentication required.") };
  }
  if (!(await ensureActiveAccount(user.id))) {
    return { error: jsonError(403, "FORBIDDEN", "Account is inactive.") };
  }

  const entry = await prisma.entry.findUnique({
    where: { id },
    select: { id: true, tripId: true, trip: { select: { ownerId: true } } },
  });
  if (!entry) {
    return { error: jsonError(404, "NOT_FOUND", "Entry not found.") };
  }

  // Decide from the database, never from the JWT role: `hasTripAccess` reloads the account, so a
  // stale token of a deleted or demoted administrator ends here with 403 instead of reaching a
  // foreign-key error on create. It already covers administrators and invited users; the owner
  // check keeps an owner whose role changed able to open their own trip's comments.
  const canView =
    (entry.trip.ownerId === user.id && (await accountExists(user.id))) ||
    (await hasTripAccess(entry.tripId, user.id));
  if (!canView) {
    return {
      error: jsonError(403, "FORBIDDEN", "Not authorized to view this entry."),
    };
  }

  return { user, entry };
};

export const GET = async (request: NextRequest, context: RouteContext) => {
  try {
    const auth = await authorize(request, context);
    if (auth.error) {
      return auth.error;
    }
    const { user, entry } = auth;

    const privileged = await canSeePrivateComments(
      entry.tripId,
      entry.trip.ownerId,
      user.id,
    );
    const comments = await prisma.comment.findMany({
      where: buildVisibleCommentsWhere(entry.id, user.id, privileged),
      orderBy: { createdAt: "asc" },
      select: commentSelect,
    });

    return NextResponse.json(
      {
        data: {
          comments: comments.map((comment) =>
            serializeComment(comment, entry.trip.ownerId),
          ),
        },
        error: null,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("Failed to load comments", error);
    return jsonError(500, "INTERNAL_SERVER_ERROR", "Unable to load comments.");
  }
};

export const POST = async (request: NextRequest, context: RouteContext) => {
  try {
    const auth = await authorize(request, context);
    if (auth.error) {
      return auth.error;
    }
    const { user, entry } = auth;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
    }

    const parsed = createCommentSchema.safeParse(body);
    if (!parsed.success) {
      const message =
        parsed.error.issues.map((issue) => issue.message).join(" ") ||
        "Comment is invalid.";
      return jsonError(400, "VALIDATION_ERROR", message);
    }

    // `Comment.authorId` is a foreign key; the env creator only gets its row lazily.
    if (user.id === "creator" && !(await ensureDefaultCreator())) {
      return jsonError(
        403,
        "FORBIDDEN",
        "The creator account is not configured; it cannot write comments.",
      );
    }

    const comment = await prisma.comment.create({
      data: {
        entryId: entry.id,
        authorId: user.id,
        visibility: parsed.data.visibility,
        text: parsed.data.text,
      },
      select: commentSelect,
    });

    return NextResponse.json(
      {
        data: { comment: serializeComment(comment, entry.trip.ownerId) },
        error: null,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Failed to create comment", error);
    return jsonError(500, "INTERNAL_SERVER_ERROR", "Unable to create comment.");
  }
};
