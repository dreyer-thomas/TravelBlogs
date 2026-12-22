import type { Prisma } from "@prisma/client";

import { prisma } from "./db";
import { ensureActiveAccount } from "./roles";
import { canContributeToTrip, hasTripAccess } from "./trip-access";

export const commentTextMaxLength = 2000;

export type CommentVisibility = "private" | "public";

export type CommentDto = {
  id: string;
  entryId: string;
  parentId: string | null;
  visibility: CommentVisibility;
  text: string;
  createdAt: string;
  author: {
    id: string;
    /** null for the env-managed creator, whose row only carries the placeholder "Default creator". */
    name: string | null;
    isTripOwner: boolean;
  };
};

/**
 * Who may read private comments besides their writer (decision D-A): the trip owner, the trip's
 * contributors and administrators. `canContributeToTrip` covers contributors, administrators and
 * an owner with the creator role; the explicit owner check keeps an owner whose role changed from
 * losing sight of the private questions on their own trip.
 */
export const canSeePrivateComments = async (
  tripId: string,
  tripOwnerId: string,
  userId: string,
) => tripOwnerId === userId || canContributeToTrip(tripId, userId);

export const buildVisibleCommentsWhere = (
  entryId: string,
  userId: string,
  privileged: boolean,
): Prisma.CommentWhereInput =>
  privileged
    ? { entryId }
    : { entryId, OR: [{ visibility: "public" }, { authorId: userId }] };

/**
 * What the public share page may show (Story 19.2): public top-level comments, and public replies
 * directly under one of them. Replies inherit their parent's visibility and are one level deep
 * (19.3); the parent condition keeps anything under a private comment, or nested deeper, hidden
 * even if the data were ever inconsistent.
 */
export const buildPublicCommentsWhere = (
  entryId: string,
): Prisma.CommentWhereInput => ({
  entryId,
  visibility: "public",
  OR: [{ parentId: null }, { parent: { visibility: "public", parentId: null } }],
});

/**
 * How the share page treats a signed-in visitor: "member" may open the entry in the app (the same
 * people /api/entries/[id]/comments lets in), "signedIn" may not. Decided from the database, never
 * from the JWT role.
 */
export type ShareViewerState = "anonymous" | "member" | "signedIn";

export const getShareViewerState = async (
  tripId: string,
  userId: string,
): Promise<Exclude<ShareViewerState, "anonymous">> => {
  if (!(await ensureActiveAccount(userId))) {
    return "signedIn";
  }
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { ownerId: true },
  });
  if (!trip) {
    return "signedIn";
  }
  if (trip.ownerId === userId) {
    // `ensureActiveAccount` is true for unknown ids; the owner must still have an account.
    const ownerExists =
      userId === "creator" ||
      Boolean(
        await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }),
      );
    if (ownerExists) {
      return "member";
    }
  }
  return (await hasTripAccess(tripId, userId)) ? "member" : "signedIn";
};

/** Never add `email` here: comment payloads may only carry id and display name. */
export const commentSelect = {
  id: true,
  entryId: true,
  parentId: true,
  visibility: true,
  text: true,
  createdAt: true,
  author: {
    select: {
      id: true,
      name: true,
    },
  },
} satisfies Prisma.CommentSelect;

type SelectedComment = Prisma.CommentGetPayload<{ select: typeof commentSelect }>;

export const serializeComment = (
  comment: SelectedComment,
  tripOwnerId: string,
): CommentDto => ({
  id: comment.id,
  entryId: comment.entryId,
  parentId: comment.parentId,
  visibility: comment.visibility,
  text: comment.text,
  createdAt: comment.createdAt.toISOString(),
  author: {
    id: comment.author.id,
    name: comment.author.id === "creator" ? null : comment.author.name,
    isTripOwner: comment.author.id === tripOwnerId,
  },
});
