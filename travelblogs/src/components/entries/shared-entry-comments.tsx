"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";

import { useTranslation } from "../../utils/use-translation";
import CommentList, { type EntryComment } from "./comment-list";
import ShareJoinPrompt from "../trips/share-join-prompt";

/** Mirrors ShareViewerState in src/utils/comments.ts (a server-only module). */
type ShareViewer = "anonymous" | "member" | "signedIn";

type SharedEntryCommentsProps = {
  token: string;
  entryId: string;
  viewer: ShareViewer;
};

type LoadState = "loading" | "ready" | "error";

/**
 * Read-only public comments on the share page (Story 19.2). Never a form: anonymous visitors are
 * invited to sign in or create an account, signed-in non-readers to join the trip (Story 19.5), and
 * members are sent to the entry in the app, where 19.1's form lives.
 */
const SharedEntryComments = ({ token, entryId, viewer }: SharedEntryCommentsProps) => {
  const { t } = useTranslation();
  const headingId = useId();
  const [comments, setComments] = useState<EntryComment[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(
          `/api/trips/share/${token}/entries/${entryId}/comments`,
          { cache: "no-store" },
        );
        const body = await response.json().catch(() => null);
        if (cancelled) {
          return;
        }
        if (!response.ok || body?.error || !Array.isArray(body?.data?.comments)) {
          setLoadState("error");
          return;
        }
        setComments(body.data.comments as EntryComment[]);
        setLoadState("ready");
      } catch {
        if (!cancelled) {
          setLoadState("error");
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [token, entryId]);

  const buttonClass =
    "inline-flex rounded-full bg-[#1F6F78] px-5 py-2 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:shadow-md";

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-2xl border border-black/10 bg-white p-6 shadow-sm"
    >
      <div className="space-y-5">
        <h2
          id={headingId}
          className="text-xs uppercase tracking-[0.2em] text-[#6B635B]"
        >
          {t("comments.title")}
        </h2>

        {loadState === "loading" ? (
          <p className="text-sm text-[#6B635B]">{t("comments.loading")}</p>
        ) : loadState === "error" ? (
          <p className="text-sm text-[#B34A3C]">{t("comments.loadError")}</p>
        ) : (
          <CommentList comments={comments} />
        )}

        {viewer === "anonymous" || viewer === "signedIn" ? (
          <div className="border-t border-black/5 pt-4">
            <ShareJoinPrompt
              token={token}
              viewer={viewer}
              bare
              anonymousPromptKey="comments.shareSignInPrompt"
              createAccountKey="comments.shareCreateAccount"
              signInKey="comments.shareSignIn"
              signInCallbackUrl={`/trips/share/${token}/entries/${entryId}`}
              redirectTo={`/entries/${entryId}`}
            />
          </div>
        ) : viewer === "member" ? (
          <div className="border-t border-black/5 pt-4">
            <Link href={`/entries/${entryId}`} className={buttonClass}>
              {t("comments.shareOpenInApp")}
            </Link>
          </div>
        ) : null}
      </div>
    </section>
  );
};

export default SharedEntryComments;
