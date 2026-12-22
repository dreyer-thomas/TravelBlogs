"use client";

import type { ReactNode } from "react";

import { useTranslation } from "../../utils/use-translation";

// Mirrors CommentDto in src/utils/comments.ts (a server-only module; keep the two in sync).
export type CommentVisibility = "private" | "public";

export type EntryComment = {
  id: string;
  entryId: string;
  parentId: string | null;
  visibility: CommentVisibility;
  text: string;
  createdAt: string;
  author: {
    id: string;
    name: string | null;
    isTripOwner: boolean;
    /** Optional for older payloads; the server sends it since Story 19.3. */
    isContributor?: boolean;
  };
};

type CommentListProps = {
  comments: EntryComment[];
  /** Buttons for one comment (Reply, Delete). Without it the list is read-only, as on the share page. */
  renderCommentActions?: (comment: EntryComment) => ReactNode;
  /** Rendered after a top-level comment's replies, e.g. its inline reply form. */
  renderAfterComment?: (comment: EntryComment) => ReactNode;
};

/**
 * The comment list shared by the entry page (19.1) and the share page (19.2): top-level comments in
 * the given order, replies indented under their parent. Read-only unless the caller passes the
 * action render props (the entry page, Story 19.3); `renderCommentActions` runs for every comment,
 * `renderAfterComment` only for top-level ones.
 */
const CommentList = ({
  comments,
  renderCommentActions,
  renderAfterComment,
}: CommentListProps) => {
  const { t, formatDateTime } = useTranslation();

  const topLevel = comments.filter((comment) => comment.parentId === null);
  const repliesOf = (parentId: string) =>
    comments.filter((comment) => comment.parentId === parentId);

  const renderComment = (comment: EntryComment) => (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-semibold text-[#2D2A26]">
          {comment.author.name ?? t("comments.authorFallback")}
        </span>
        <span className="text-xs text-[#6B635B]">
          {formatDateTime(new Date(comment.createdAt))}
        </span>
        {comment.author.isTripOwner || comment.author.isContributor ? (
          <span className="rounded-full bg-[#1F6F78]/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-[#1F6F78]">
            {comment.author.isTripOwner ? t("comments.badgeTripAuthor") : t("comments.badgeCoAuthor")}
          </span>
        ) : null}
        {comment.visibility === "private" ? (
          <span className="rounded-full bg-[#F3EEE6] px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-[#6B635B]">
            {t("comments.privateBadge")}
          </span>
        ) : null}
      </div>
      {/* Plain text only: React escapes it. Never dangerouslySetInnerHTML, never linkify. */}
      <p className="whitespace-pre-line break-words text-[15px] leading-6 text-[#2D2A26]">
        {comment.text}
      </p>
      {renderCommentActions ? renderCommentActions(comment) : null}
    </div>
  );

  if (topLevel.length === 0) {
    return <p className="text-sm text-[#6B635B]">{t("comments.empty")}</p>;
  }

  return (
    <ul aria-label={t("comments.title")} className="space-y-4">
      {topLevel.map((comment) => (
        <li key={comment.id} className="space-y-3 border-b border-black/5 pb-4 last:border-b-0 last:pb-0">
          {renderComment(comment)}
          {repliesOf(comment.id).map((reply) => (
            <div key={reply.id} className="ml-6 border-l-2 border-[#1F6F78]/30 pl-4">
              {renderComment(reply)}
            </div>
          ))}
          {renderAfterComment ? renderAfterComment(comment) : null}
        </li>
      ))}
    </ul>
  );
};

export default CommentList;
