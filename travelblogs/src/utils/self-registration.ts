import { randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
import { Prisma, type PreferredLanguage } from "@prisma/client";

import { prisma } from "./db";
import {
  ACCOUNT_TOKEN_TTL_MS,
  buildSetPasswordUrl,
  createAccountToken,
  hashAccountToken,
  isCreatorAccount,
} from "./account-token";
import { describeSendFailure, sendEmail } from "./email";
import { getTranslation } from "./i18n";
import { buildAppUrl, fillMailTemplate, toHeaderValue } from "./mail-template";
import { PASSWORD_RESET_THROTTLE_MS } from "./password-reset";

/**
 * Story 19.5: self-registration through a share link. The route answers the same thing for every
 * well-formed request and calls `startSelfRegistration` detached; everything that depends on the
 * address happens here. Nothing in this module logs the address, the name, the trip title, a link,
 * a token or a mail body.
 */

export type SelfRegistrationInput = {
  tripId: string;
  shareToken: string;
  name: string;
  /** Already trimmed and lowercased by the route. */
  email: string;
  /** The UI locale at submit time: the language of a new account and its mail. */
  language: PreferredLanguage;
};

const PASSWORD_HASH_COST = 12;

/**
 * Per-address throttle, the 18.2 rule: at most one mail per address per 5 minutes. In memory, so it
 * is per process - enough for the single-server deployment; a restart only resets it.
 */
const recentRequests = new Map<string, number>();

const isThrottled = (email: string, now: number) => {
  for (const [address, at] of recentRequests) {
    if (now - at >= PASSWORD_RESET_THROTTLE_MS) {
      recentRequests.delete(address);
    }
  }
  if (recentRequests.has(email)) {
    return true;
  }
  recentRequests.set(email, now);
  return false;
};

/** Tests only: forget all throttled addresses. */
export const resetSelfRegistrationThrottleForTests = () => {
  recentRequests.clear();
};

/**
 * Deletes pending self-registrations whose signup links have all expired: older than 7 days and no
 * unused, unexpired signup token. Their tokens go with them (cascade). Admin-invited pending accounts
 * are never touched. There is no scheduler; this runs on each registration request and when an
 * administrator loads the user list (the privacy text says so).
 */
export const purgeExpiredSelfRegistrations = async () => {
  const now = new Date();
  const result = await prisma.user.deleteMany({
    where: {
      selfRegistered: true,
      invitationPending: true,
      createdAt: { lt: new Date(now.getTime() - ACCOUNT_TOKEN_TTL_MS.signup) },
      accountTokens: { none: { type: "signup", usedAt: null, expiresAt: { gt: now } } },
    },
  });
  return result.count;
};

/**
 * Called after the signup token exists: a share link regenerated or revoked while this detached work
 * ran must not leave a working link behind. Regenerating after this check makes the share link newer
 * than the token, which `isSignupLinkCurrent` then rejects.
 */
const isShareLinkStillValid = async (input: SelfRegistrationInput) => {
  const shareLink = await prisma.tripShareLink.findUnique({
    where: { token: input.shareToken },
    select: { tripId: true },
  });
  return shareLink?.tripId === input.tripId;
};

/**
 * The registration mail greets neutrally: the typed name is whatever the requester chose and the
 * mail goes to an address they named, so it must not carry their text (review of 19.5).
 */
const sendRegistrationMail = async (
  to: string,
  locale: PreferredLanguage,
  values: { trip: string; url: string },
) => {
  await sendEmail({
    to,
    subject: toHeaderValue(
      fillMailTemplate(getTranslation("email.registration.subject", locale), values),
    ),
    text: fillMailTemplate(getTranslation("email.registration.body", locale), values),
  });
};

/**
 * The detached half of `POST /api/trips/share/[token]/registrations`. Returns silently whenever no
 * mail is due; throws when a mail could not be sent (after cleaning up what it created).
 */
export const requestSelfRegistration = async (input: SelfRegistrationInput): Promise<void> => {
  try {
    await purgeExpiredSelfRegistrations();
  } catch (error) {
    console.error("self-registration: purge failed", describeSendFailure(error));
  }

  const email = input.email.trim().toLowerCase();
  if (isThrottled(email, Date.now())) {
    return;
  }

  if (buildSetPasswordUrl("probe") === null) {
    console.error("self-registration: NEXTAUTH_URL not set; registration mail not sent");
    return;
  }

  const trip = await prisma.trip.findUnique({
    where: { id: input.tripId },
    select: { title: true },
  });
  if (!trip) {
    return;
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      isActive: true,
      invitationPending: true,
      selfRegistered: true,
      preferredLanguage: true,
    },
  });

  try {
    if (!existing) {
      if (isCreatorAccount({ id: "", email })) {
        return;
      }
      await registerNewAccount({ ...input, email }, trip.title);
      return;
    }

    if (!existing.isActive || isCreatorAccount(existing)) {
      return;
    }

    if (existing.invitationPending) {
      if (!existing.selfRegistered) {
        // Admin-invited and not yet accepted: the invitation mail is the way in.
        return;
      }
      await resendSignupLink(existing, input, trip.title);
      return;
    }

    await sendAccountExistsMail(existing, input.shareToken, trip.title);
  } catch (error) {
    // Nothing went out: a retry must not be swallowed by the throttle.
    recentRequests.delete(email);
    throw error;
  }
};

const registerNewAccount = async (input: SelfRegistrationInput, tripTitle: string) => {
  // A random password nobody knows: the account cannot sign in until the link sets a real one.
  const passwordHash = await hash(randomBytes(32).toString("base64url"), PASSWORD_HASH_COST);

  let userId: string;
  try {
    const user = await prisma.user.create({
      data: {
        email: input.email,
        name: input.name,
        role: "viewer",
        passwordHash,
        invitationPending: true,
        preferredLanguage: input.language,
        selfRegistered: true,
        registeredViaTripId: input.tripId,
      },
      select: { id: true },
    });
    userId = user.id;
  } catch (error) {
    // A parallel request created the account first; that request sends the mail.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return;
    }
    throw error;
  }

  // Nothing reached the visitor unless the mail went out: on any failure keep nothing (the user
  // delete cascades to the token too).
  const discard = () => prisma.user.deleteMany({ where: { id: userId } }).catch(() => undefined);
  try {
    const raw = await createAccountToken(userId, "signup", { tripId: input.tripId });
    if (!(await isShareLinkStillValid(input))) {
      await discard();
      return;
    }
    await sendRegistrationMail(input.email, input.language, {
      trip: tripTitle,
      url: buildSetPasswordUrl(raw) as string,
    });
  } catch (error) {
    await discard();
    throw error;
  }
};

const resendSignupLink = async (
  user: { id: string; email: string },
  input: SelfRegistrationInput,
  tripTitle: string,
) => {
  // Older signup links stay valid until they expire. Confirming any one of them also joins the
  // trips of the others that are still current (see `redeemAccountToken`).
  const raw = await createAccountToken(user.id, "signup", { tripId: input.tripId });
  const discard = () =>
    prisma.accountToken
      .deleteMany({ where: { tokenHash: hashAccountToken(raw) } })
      .catch(() => undefined);
  try {
    if (!(await isShareLinkStillValid(input))) {
      await discard();
      return;
    }
    await sendRegistrationMail(user.email, input.language, {
      trip: tripTitle,
      url: buildSetPasswordUrl(raw) as string,
    });
  } catch (error) {
    await discard();
    throw error;
  }
};

const sendAccountExistsMail = async (
  user: { email: string; name: string; preferredLanguage: PreferredLanguage },
  shareToken: string,
  tripTitle: string,
) => {
  const url = buildAppUrl(
    `/sign-in?callbackUrl=${encodeURIComponent(`/trips/share/${shareToken}`)}`,
  );
  if (!url) {
    console.error("self-registration: NEXTAUTH_URL not set; registration mail not sent");
    return;
  }
  // The stored name, never the typed one: whoever typed this address is not necessarily its owner.
  const values = { name: user.name, trip: tripTitle, url };
  const locale = user.preferredLanguage;
  await sendEmail({
    to: user.email,
    subject: toHeaderValue(
      fillMailTemplate(getTranslation("email.registrationExists.subject", locale), values),
    ),
    text: fillMailTemplate(getTranslation("email.registrationExists.body", locale), values),
  });
};

/**
 * What the route calls: fire and forget. The returned promise never rejects (tests await it). The
 * `.catch` is mandatory - an unhandled rejection would put the raw error, which can carry the
 * recipient, in the journal.
 */
export const startSelfRegistration = (input: SelfRegistrationInput) =>
  requestSelfRegistration(input).catch((error: unknown) => {
    console.error("self-registration: registration mail not sent", describeSendFailure(error));
  });
