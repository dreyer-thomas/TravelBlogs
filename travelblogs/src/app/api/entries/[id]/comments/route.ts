import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { z } from "zod";

import { prisma } from "../../../../../utils/db";
import {
  buildVisibleCommentsWhere,
  canModerateComments,
  canSeePrivateComments,
  canViewTripAsUser,
  commentSelect,
  commentTextMaxLength,
  serializeComments,
} from "../../../../../utils/comments";
import { startCommentNotice } from "../../../../../utils/comment-notice";
import { ensureDefaultCreator } from "../../../../../utils/default-creator";
import { describeSendFailure } from "../../../../../utils/email";
import { ensureActiveAccount } from "../../../../../utils/roles";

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

const isForeignKeyError = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === "P2003";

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

// `.strict()`: any key besides these is a 400. `visibility` is required, but for a reply the server
// stores the parent's visibility instead (Story 19.3).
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
    parentId: z
      .string({ message: "parentId must be a string." })
      .min(1, "parentId must not be empty.")
      .optional(),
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
    select: {
      id: true,
      title: true,
      tripId: true,
      trip: { select: { ownerId: true, title: true } },
    },
  });
  if (!entry) {
    return { error: jsonError(404, "NOT_FOUND", "Entry not found.") };
  }

  // Decide from the database, never from the JWT role: a stale token of a deleted or demoted
  // administrator ends here with 403 instead of reaching a foreign-key error on create.
  const canView = await canViewTripAsUser(entry.tripId, entry.trip.ownerId, user.id);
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
    const [comments, canModerate] = await Promise.all([
      prisma.comment.findMany({
        where: buildVisibleCommentsWhere(entry.id, user.id, privileged),
        orderBy: { createdAt: "asc" },
        select: commentSelect,
      }),
      canModerateComments(entry.trip.ownerId, user.id),
    ]);

    return NextResponse.json(
      {
        data: {
          comments: await serializeComments(comments, entry.tripId, entry.trip.ownerId),
          // What the client may offer; every action is checked again on the server.
          viewer: { id: user.id, canReply: privileged, canModerate },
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

    let visibility = parsed.data.visibility;
    const parentId = parsed.data.parentId ?? null;
    let parentAuthorId: string | null = null;
    if (parentId) {
      // Replies (Story 19.3): only the author side (owner, contributors, administrators), only to a
      // top-level comment of this entry, always with the parent's visibility.
      const mayReply = await canSeePrivateComments(
        entry.tripId,
        entry.trip.ownerId,
        user.id,
      );
      if (!mayReply) {
        return jsonError(403, "FORBIDDEN", "Only the trip's authors can reply.");
      }
      const parent = await prisma.comment.findUnique({
        where: { id: parentId },
        select: { entryId: true, parentId: true, visibility: true, authorId: true },
      });
      if (!parent || parent.entryId !== entry.id || parent.parentId !== null) {
        return jsonError(
          400,
          "VALIDATION_ERROR",
          "Replies are only possible to a comment of this entry.",
        );
      }
      visibility = parent.visibility;
      parentAuthorId = parent.authorId;
    }

    // `Comment.authorId` is a foreign key; the env creator only gets its row lazily.
    if (user.id === "creator" && !(await ensureDefaultCreator())) {
      return jsonError(
        403,
        "FORBIDDEN",
        "The creator account is not configured; it cannot write comments.",
      );
    }

    let comment;
    try {
      comment = await prisma.comment.create({
        data: {
          entryId: entry.id,
          authorId: user.id,
          parentId,
          visibility,
          text: parsed.data.text,
        },
        select: commentSelect,
      });
    } catch (error) {
      // The parent was deleted between the check above and this insert: the same answer as for
      // an unknown parent, so the client can say the comment no longer exists.
      if (parentId && isForeignKeyError(error)) {
        return jsonError(
          400,
          "VALIDATION_ERROR",
          "Replies are only possible to a comment of this entry.",
        );
      }
      throw error;
    }

    const [serialized] = await serializeComments(
      [comment],
      entry.tripId,
      entry.trip.ownerId,
    );

    // Only once the response is ready, so a 500 never follows a mailed comment.
    // New-comment mail to the owner, reply mail to the answered writer (Story 19.4). Not awaited:
    // the mail never changes or delays the response, and its failures are logged inside.
    void startCommentNotice({
      tripId: entry.tripId,
      entryId: entry.id,
      entryTitle: entry.title,
      tripTitle: entry.trip.title,
      tripOwnerId: entry.trip.ownerId,
      authorId: user.id,
      text: comment.text,
      visibility: comment.visibility,
      parent: parentAuthorId ? { authorId: parentAuthorId } : null,
    });

    return NextResponse.json(
      {
        data: { comment: serialized },
        error: null,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Failed to create comment", describeSendFailure(error));
    return jsonError(500, "INTERNAL_SERVER_ERROR", "Unable to create comment.");
  }
};
