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
    /** On the author side without owning the trip: a contributor of the trip or an administrator. */
    isContributor: boolean;
  };
};

/** `ensureActiveAccount` is true for unknown ids; this checks that the account really exists. */
const accountExists = async (userId: string) =>
  userId === "creator" ||
  Boolean(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }));

/**
 * Who may open a trip's entries and their comments: an active account that owns the trip, or that
 * `hasTripAccess` admits (administrators, the owning creator, invited users). The single rule for
 * /api/entries/[id]/comments, DELETE /api/comments/[id] and the share page's
 * comment form for readers. Decided from the database, never from the JWT role.
 */
export const canViewTripAsUser = async (
  tripId: string,
  tripOwnerId: string,
  userId: string,
) => {
  if (!(await ensureActiveAccount(userId))) {
    return false;
  }
  if (tripOwnerId === userId && (await accountExists(userId))) {
    return true;
  }
  return hasTripAccess(tripId, userId);
};

/**
 * Who may delete any comment on a trip (decision D-E): the trip owner and active administrators,
 * by the database role. Writers may always delete their own comments; that is checked separately.
 */
export const canModerateComments = async (tripOwnerId: string, userId: string) => {
  if (userId === "creator") {
    return tripOwnerId === "creator";
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, isActive: true },
  });
  if (!user || user.isActive === false) {
    return false;
  }
  return tripOwnerId === userId || user.role === "administrator";
};

/**
 * Who may read private comments besides their writer (decision D-A), and also who may reply
 * (decision 2, Story 19.3): the trip owner, the trip's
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
    : {
        entryId,
        // Their own comments, and the replies to them: a private question's answer is private too
        // (it takes the parent's visibility), and the one who asked must be able to read it.
        OR: [{ visibility: "public" }, { authorId: userId }, { parent: { authorId: userId } }],
      };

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
 * How the share page treats a signed-in visitor: "member" gets the comment form (the same people
 * /api/entries/[id]/comments lets in), "signedIn" is offered to join the trip. Decided from the database, never
 * from the JWT role.
 */
export type ShareViewerState = "anonymous" | "member" | "signedIn";

export const getShareViewerState = async (
  tripId: string,
  userId: string,
): Promise<Exclude<ShareViewerState, "anonymous">> => {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: { ownerId: true },
  });
  if (!trip) {
    return "signedIn";
  }
  return (await canViewTripAsUser(tripId, trip.ownerId, userId)) ? "member" : "signedIn";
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

/**
 * Ids among `authorIds` that are on the author side without owning the trip: active contributors
 * of the trip and active administrators. One query each per request, not per comment.
 */
export const loadAuthorSideIds = async (
  tripId: string,
  authorIds: string[],
): Promise<ReadonlySet<string>> => {
  const unique = [...new Set(authorIds)];
  if (unique.length === 0) {
    return new Set();
  }
  const [contributors, administrators] = await Promise.all([
    prisma.tripAccess.findMany({
      where: { tripId, canContribute: true, userId: { in: unique }, user: { isActive: true } },
      select: { userId: true },
    }),
    prisma.user.findMany({
      where: { id: { in: unique }, role: "administrator", isActive: true },
      select: { id: true },
    }),
  ]);
  return new Set([
    ...contributors.map((row) => row.userId),
    ...administrators.map((row) => row.id),
  ]);
};

export const serializeComment = (
  comment: SelectedComment,
  tripOwnerId: string,
  authorSideIds: ReadonlySet<string>,
): CommentDto => {
  const isTripOwner = comment.author.id === tripOwnerId;
  return {
    id: comment.id,
    entryId: comment.entryId,
    parentId: comment.parentId,
    visibility: comment.visibility,
    text: comment.text,
    createdAt: comment.createdAt.toISOString(),
    author: {
      id: comment.author.id,
      name: comment.author.id === "creator" ? null : comment.author.name,
      isTripOwner,
      isContributor: !isTripOwner && authorSideIds.has(comment.author.id),
    },
  };
};

/** Serializes a batch of comments of one trip, loading the author-side ids once. */
export const serializeComments = async (
  comments: SelectedComment[],
  tripId: string,
  tripOwnerId: string,
): Promise<CommentDto[]> => {
  const authorSideIds = await loadAuthorSideIds(
    tripId,
    comments.map((comment) => comment.author.id),
  );
  return comments.map((comment) => serializeComment(comment, tripOwnerId, authorSideIds));
};
