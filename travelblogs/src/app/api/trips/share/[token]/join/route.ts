import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { Prisma } from "@prisma/client";

import { prisma } from "../../../../../../utils/db";
import { canViewTripAsUser } from "../../../../../../utils/comments";
import { ensureDefaultCreator } from "../../../../../../utils/default-creator";
import { describeSendFailure } from "../../../../../../utils/email";
import { ensureActiveAccount } from "../../../../../../utils/roles";

export const runtime = "nodejs";

const jsonError = (status: number, code: string, message: string) =>
  NextResponse.json({ data: null, error: { code, message } }, { status });

/**
 * Story 19.5 (FR53): a signed-in user joins a trip as a reader through its share link. Idempotent;
 * never changes `selfRegistered`, sends no mail. Access is decided from the database, not the JWT.
 */
export const POST = async (
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> | { token: string } },
) => {
  try {
    const session = await getToken({ req: request });
    const userId = session?.sub;
    if (!userId) {
      return jsonError(401, "UNAUTHORIZED", "Authentication required.");
    }
    if (!(await ensureActiveAccount(userId))) {
      return jsonError(403, "FORBIDDEN", "Account is inactive.");
    }

    const { token } = await params;
    const shareLink = await prisma.tripShareLink.findUnique({
      where: { token },
      select: { tripId: true, trip: { select: { ownerId: true } } },
    });
    if (!shareLink) {
      return jsonError(404, "NOT_FOUND", "Share link not found.");
    }
    const { tripId } = shareLink;

    if (await canViewTripAsUser(tripId, shareLink.trip.ownerId, userId)) {
      return NextResponse.json({ data: { tripId, joined: false }, error: null });
    }

    if (userId === "creator") {
      // TripAccess needs a User row; the env-managed creator may not have one yet.
      await ensureDefaultCreator();
    } else {
      // ensureActiveAccount admits unknown ids; a deleted account's JWT must not get a row.
      const exists = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!exists) {
        return jsonError(403, "FORBIDDEN", "Account not found.");
      }
    }

    try {
      await prisma.tripAccess.create({
        data: { tripId, userId, canContribute: false },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return NextResponse.json({ data: { tripId, joined: false }, error: null });
      }
      // The trip (or the account) was deleted between the lookups and the insert.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        return jsonError(404, "NOT_FOUND", "Share link not found.");
      }
      throw error;
    }

    return NextResponse.json({ data: { tripId, joined: true }, error: null });
  } catch (error) {
    console.error("share-join: join failed", describeSendFailure(error));
    return jsonError(500, "INTERNAL_SERVER_ERROR", "Unable to join this trip.");
  }
};
