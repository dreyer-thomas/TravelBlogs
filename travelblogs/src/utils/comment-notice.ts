import type { PreferredLanguage } from "@prisma/client";

import { prisma } from "./db";
import { isCreatorAccount } from "./account-token";
import { canViewTripAsUser } from "./comments";
import { describeSendFailure, sendEmail } from "./email";
import { getTranslation } from "./i18n";
import { buildAppUrl, fillMailTemplate, toHeaderValue } from "./mail-template";

export type CommentNoticeInput = {
  tripId: string;
  entryId: string;
  entryTitle: string;
  tripTitle: string;
  tripOwnerId: string;
  /** The writer of the new comment or reply. */
  authorId: string;
  text: string;
  visibility: "private" | "public";
  /** Set for a reply: the writer of the comment it answers. */
  parent: { authorId: string } | null;
};

type Recipient = {
  email: string;
  /** null when there is no usable name (the env-managed creator). */
  name: string | null;
  locale: PreferredLanguage;
};

/** The authenticated entry page a comment mail links to (Story 19.4) - never the share link. */
export const buildEntryUrl = (entryId: string): string | null =>
  buildAppUrl(`/entries/${encodeURIComponent(entryId)}`);

const recipientSelect = {
  id: true,
  email: true,
  name: true,
  isActive: true,
  preferredLanguage: true,
} as const;

const creatorEmail = () => process.env.CREATOR_EMAIL?.trim() || null;

/**
 * The trip owner for a new comment. The env creator (decision D-B) is mailed at `CREATOR_EMAIL` in
 * German; it may own trips without having a `User` row yet. Null means "send nothing".
 */
const resolveOwner = async (tripOwnerId: string): Promise<Recipient | null> => {
  if (tripOwnerId === "creator") {
    const email = creatorEmail();
    if (!email) {
      console.error("comment-notice: CREATOR_EMAIL not set; comment mail not sent");
      return null;
    }
    return { email, name: null, locale: "de" };
  }
  const owner = await prisma.user.findUnique({ where: { id: tripOwnerId }, select: recipientSelect });
  if (!owner || !owner.isActive) {
    return null;
  }
  if (isCreatorAccount(owner)) {
    return { email: creatorEmail() ?? owner.email, name: null, locale: "de" };
  }
  return { email: owner.email, name: owner.name, locale: owner.preferredLanguage };
};

/**
 * The writer of the comment a reply answers. The env creator gets no reply mail: D-B lifts the
 * Epic 18 non-goal for the owner mail only. A writer who can no longer open the trip (access
 * revoked) gets nothing either: the mail would hand them the reply after the revocation.
 */
const resolveParentWriter = async (
  authorId: string,
  tripId: string,
  tripOwnerId: string,
): Promise<Recipient | null> => {
  const writer = await prisma.user.findUnique({ where: { id: authorId }, select: recipientSelect });
  if (!writer || !writer.isActive || isCreatorAccount(writer)) {
    return null;
  }
  if (!(await canViewTripAsUser(tripId, tripOwnerId, writer.id))) {
    return null;
  }
  return { email: writer.email, name: writer.name, locale: writer.preferredLanguage };
};

/**
 * The writer's text, quoted line by line, so that it cannot pass for the site's own words (a
 * reader could otherwise write "sign in again at …" into an official-looking mail).
 */
export const quoteMailText = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => (line.length > 0 ? `> ${line}` : ">"))
    .join("\n");

/** "Default creator" is a placeholder row name; never put it, or an address, in a mail. */
const resolveActorName = async (authorId: string, locale: PreferredLanguage) => {
  const someone = getTranslation("email.comment.someone", locale);
  if (authorId === "creator") {
    return someone;
  }
  const actor = await prisma.user.findUnique({ where: { id: authorId }, select: { name: true } });
  return actor?.name ?? someone;
};

/**
 * Builds and sends the new-comment mail (to the trip owner) or the reply mail (to the writer of
 * the answered comment). Nobody is mailed about their own comment. Throws when it could not be
 * sent; `startCommentNotice` turns that into one safe log line. Nothing here logs an address, a
 * name, a title, the link or the text.
 */
export const sendCommentNotice = async (input: CommentNoticeInput): Promise<void> => {
  const url = buildEntryUrl(input.entryId);
  if (url === null) {
    console.error("comment-notice: NEXTAUTH_URL not set; comment mail not sent");
    return;
  }

  const isReply = input.parent !== null;
  let recipient: Recipient | null;
  if (input.parent) {
    if (input.authorId === input.parent.authorId) {
      return;
    }
    recipient = await resolveParentWriter(input.parent.authorId, input.tripId, input.tripOwnerId);
  } else {
    if (input.authorId === input.tripOwnerId) {
      return;
    }
    recipient = await resolveOwner(input.tripOwnerId);
  }
  if (!recipient) {
    return;
  }

  const { locale } = recipient;
  const actorName = await resolveActorName(input.authorId, locale);
  const values = {
    name: recipient.name ?? getTranslation("email.comment.greetingFallback", locale),
    actor: actorName,
    trip: input.tripTitle,
    entry: input.entryTitle,
    visibility: getTranslation(
      input.visibility === "private"
        ? "email.comment.visibilityPrivate"
        : "email.comment.visibilityPublic",
      locale,
    ),
    text: quoteMailText(input.text),
    url,
  };
  const subjectValues = {
    ...values,
    actor: toHeaderValue(actorName),
    trip: toHeaderValue(input.tripTitle),
    entry: toHeaderValue(input.entryTitle),
  };
  const subjectKey = isReply ? "email.comment.replySubject" : "email.comment.newSubject";
  const bodyKey = isReply ? "email.comment.replyBody" : "email.comment.newBody";

  await sendEmail({
    to: recipient.email,
    subject: fillMailTemplate(getTranslation(subjectKey, locale), subjectValues),
    text: fillMailTemplate(getTranslation(bodyKey, locale), values),
  });
};

/**
 * What the comments route calls, without awaiting. The `.catch` is mandatory - an unhandled
 * rejection would put the raw error (which can carry the recipient) in the journal. Returns the
 * caught promise so tests can await it.
 */
export const startCommentNotice = (input: CommentNoticeInput): Promise<void> =>
  sendCommentNotice(input).catch((error: unknown) => {
    console.error("comment-notice: comment mail not sent", describeSendFailure(error));
  });
