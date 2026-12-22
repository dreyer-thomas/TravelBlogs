import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

import { prisma } from "../../../../utils/db";
import {
  canModerateComments,
  canSeePrivateComments,
  canViewTripAsUser,
} from "../../../../utils/comments";
import { ensureActiveAccount } from "../../../../utils/roles";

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

const getUserId = async (request: NextRequest) => {
  try {
    const token = await getToken({ req: request });
    return token?.sub ?? null;
  } catch {
    return null;
  }
};

const notFound = () => jsonError(404, "NOT_FOUND", "Comment not found.");

/**
 * Delete a comment (Story 19.3, decision D-E): the writer deletes their own; the trip owner and
 * administrators delete any comment on the trip. A comment the caller cannot see answers 404 like
 * an unknown one, so private comments are not revealed. Replies go with their parent through the
 * schema cascade.
 */
export const DELETE = async (request: NextRequest, context: RouteContext) => {
  try {
    const { id } = await context.params;

    const userId = await getUserId(request);
    if (!userId) {
      return jsonError(401, "UNAUTHORIZED", "Authentication required.");
    }
    if (!(await ensureActiveAccount(userId))) {
      return jsonError(403, "FORBIDDEN", "Account is inactive.");
    }

    const comment = await prisma.comment.findUnique({
      where: { id },
      select: {
        id: true,
        authorId: true,
        visibility: true,
        entry: { select: { tripId: true, trip: { select: { ownerId: true } } } },
      },
    });
    if (!comment) {
      return notFound();
    }

    const { tripId } = comment.entry;
    const tripOwnerId = comment.entry.trip.ownerId;
    if (!(await canViewTripAsUser(tripId, tripOwnerId, userId))) {
      return notFound();
    }

    const isWriter = comment.authorId === userId;
    if (
      comment.visibility === "private" &&
      !isWriter &&
      !(await canSeePrivateComments(tripId, tripOwnerId, userId))
    ) {
      return notFound();
    }

    if (!isWriter && !(await canModerateComments(tripOwnerId, userId))) {
      return jsonError(403, "FORBIDDEN", "Not allowed to delete this comment.");
    }

    // `deleteMany` instead of `delete`: a concurrent delete leaves nothing to remove, which is a
    // 404 here rather than a "record not found" error. Replies go through the schema cascade.
    const { count } = await prisma.comment.deleteMany({ where: { id } });
    if (count === 0) {
      return notFound();
    }

    return NextResponse.json({ data: { id }, error: null }, { status: 200 });
  } catch (error) {
    console.error("Failed to delete comment", error);
    return jsonError(500, "INTERNAL_SERVER_ERROR", "Unable to delete comment.");
  }
};
