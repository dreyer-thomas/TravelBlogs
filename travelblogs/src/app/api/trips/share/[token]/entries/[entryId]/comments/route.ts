import { NextResponse } from "next/server";
import { unstable_noStore as noStore } from "next/cache";

import { prisma } from "../../../../../../../../utils/db";
import {
  buildPublicCommentsWhere,
  commentSelect,
  serializeComment,
} from "../../../../../../../../utils/comments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cacheHeaders = {
  "Cache-Control": "no-store",
};

const jsonError = (status: number, code: string, message: string) => {
  return NextResponse.json(
    {
      data: null,
      error: { code, message },
    },
    { status, headers: cacheHeaders },
  );
};

/**
 * Public comments of a shared entry (Story 19.2). Same gate as the share entry route: the token
 * must exist and the entry must belong to its trip, else the same 404. No session is read, so the
 * answer is identical for everyone.
 */
export const GET = async (
  request: Request,
  {
    params,
  }: {
    params: Promise<{ token: string; entryId: string }> | {
      token: string;
      entryId: string;
    };
  },
) => {
  try {
    noStore();
    const { token, entryId } = await params;

    if (!token || !entryId) {
      return jsonError(404, "NOT_FOUND", "Share link not found.");
    }

    const shareLink = await prisma.tripShareLink.findUnique({
      where: { token },
      select: { tripId: true },
    });

    if (!shareLink) {
      return jsonError(404, "NOT_FOUND", "Share link not found.");
    }

    const entry = await prisma.entry.findUnique({
      where: { id: entryId },
      select: { id: true, tripId: true, trip: { select: { ownerId: true } } },
    });

    if (!entry || entry.tripId !== shareLink.tripId) {
      return jsonError(404, "NOT_FOUND", "Share link not found.");
    }

    const comments = await prisma.comment.findMany({
      where: buildPublicCommentsWhere(entry.id),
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
      { status: 200, headers: cacheHeaders },
    );
  } catch (error) {
    console.error("Failed to load shared comments", error);
    return jsonError(500, "INTERNAL_SERVER_ERROR", "Unable to load comments.");
  }
};
