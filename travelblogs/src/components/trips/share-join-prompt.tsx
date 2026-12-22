"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useTranslation } from "../../utils/use-translation";

/** Mirrors ShareViewerState in src/utils/comments.ts (a server-only module). */
type ShareViewer = "anonymous" | "member" | "signedIn";

type ShareJoinPromptProps = {
  token: string;
  viewer: ShareViewer;
  /** Where to go after joining; defaults to the trip in the app. */
  redirectTo?: string;
  /** Where "Sign in" returns to; defaults to the share trip page. */
  signInCallbackUrl?: string;
  /** Overrides the anonymous prompt text (the comment section words it for commenting). */
  anonymousPromptKey?: string;
  /** Overrides the button labels for anonymous visitors. */
  createAccountKey?: string;
  signInKey?: string;
  /** Drops the card frame when embedded in another card. */
  bare?: boolean;
};

const buttonClass =
  "inline-flex rounded-full bg-[#1F6F78] px-5 py-2 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0 disabled:hover:shadow-none";
const secondaryButtonClass =
  "inline-flex rounded-full border border-[#1F6F78] px-5 py-2 text-sm font-semibold text-[#1F6F78] transition hover:-translate-y-0.5 hover:shadow-md";

/** The signed-in half: only this part needs the router. */
const JoinButton = ({
  token,
  redirectTo,
  frameClass,
}: {
  token: string;
  redirectTo?: string;
  frameClass: string;
}) => {
  const { t } = useTranslation();
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleJoin = async () => {
    setError(null);
    setJoining(true);
    try {
      const response = await fetch(`/api/trips/share/${token}/join`, { method: "POST" });
      const body = (await response.json().catch(() => null)) as {
        data?: { tripId?: string };
      } | null;
      if (response.ok && body?.data?.tripId) {
        router.push(redirectTo ?? `/trips/${body.data.tripId}`);
        return;
      }
      if (response.status === 401) {
        // The session expired since the page was rendered: sign in again and come back here.
        router.push(
          `/sign-in?callbackUrl=${encodeURIComponent(
            `${window.location.pathname}${window.location.search}`,
          )}`,
        );
        return;
      }
      setError(response.status === 404 ? t("share.join.linkInvalid") : t("share.join.failed"));
    } catch {
      setError(t("share.join.failed"));
    }
    setJoining(false);
  };

  return (
    <div className={frameClass}>
      <p className="text-sm text-[#2D2A26]">{t("share.join.signedInPrompt")}</p>
      <button type="button" onClick={handleJoin} disabled={joining} className={buttonClass}>
        {joining ? t("share.join.joining") : t("share.join.joinButton")}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-[#B34A3C]">
          {error}
        </p>
      ) : null}
    </div>
  );
};

/**
 * Story 19.5: on a share page, anonymous visitors may create an account or sign in; signed-in users
 * who are not yet readers of the trip may join it. Members see nothing.
 */
const ShareJoinPrompt = ({
  token,
  viewer,
  redirectTo,
  signInCallbackUrl,
  anonymousPromptKey = "share.join.anonymousPrompt",
  createAccountKey = "share.join.createAccount",
  signInKey = "share.join.signIn",
  bare = false,
}: ShareJoinPromptProps) => {
  const { t } = useTranslation();

  if (viewer === "member") {
    return null;
  }

  const frameClass = bare
    ? "space-y-3"
    : "space-y-3 rounded-2xl border border-black/10 bg-white p-5 shadow-sm";

  if (viewer === "signedIn") {
    return <JoinButton token={token} redirectTo={redirectTo} frameClass={frameClass} />;
  }

  const signInHref = `/sign-in?callbackUrl=${encodeURIComponent(
    signInCallbackUrl ?? `/trips/share/${token}`,
  )}`;
  return (
    <div className={frameClass}>
      <p className="text-sm text-[#2D2A26]">{t(anonymousPromptKey)}</p>
      <div className="flex flex-wrap gap-3">
        <Link href={`/trips/share/${token}/register`} className={buttonClass}>
          {t(createAccountKey)}
        </Link>
        <Link href={signInHref} className={secondaryButtonClass}>
          {t(signInKey)}
        </Link>
      </div>
    </div>
  );
};

export default ShareJoinPrompt;
