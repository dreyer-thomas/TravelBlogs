import type { Prisma } from "@prisma/client";

import { canContributeToTrip } from "./trip-access";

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
