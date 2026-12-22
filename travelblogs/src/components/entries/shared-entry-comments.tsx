"use client";

import { useEffect, useId, useState } from "react";

import { useTranslation } from "../../utils/use-translation";
import CommentList, { type EntryComment } from "./comment-list";
import EntryComments from "./entry-comments";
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
 * The comment section of a share page. Readers of the trip (`member`) get the app's own comment
 * section with its form, so they can comment right here (Tommy, after Story 19.5). Everybody else
 * sees the read-only public comments (Story 19.2): anonymous visitors are invited to create an
 * account or sign in, signed-in non-readers to join the trip (Story 19.5).
 */
const SharedEntryComments = ({ token, entryId, viewer }: SharedEntryCommentsProps) =>
  viewer === "member" ? (
    <EntryComments entryId={entryId} />
  ) : (
    <PublicEntryComments token={token} entryId={entryId} viewer={viewer} />
  );

const PublicEntryComments = ({
  token,
  entryId,
  viewer,
}: {
  token: string;
  entryId: string;
  viewer: Exclude<ShareViewer, "member">;
}) => {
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

        <div className="border-t border-black/5 pt-4">
          <ShareJoinPrompt
            token={token}
            viewer={viewer}
            bare
            anonymousPromptKey="comments.shareSignInPrompt"
            createAccountKey="comments.shareCreateAccount"
            signInKey="comments.shareSignIn"
            signInCallbackUrl={`/trips/share/${token}/entries/${entryId}`}
          />
        </div>
      </div>
    </section>
  );
};

export default SharedEntryComments;
