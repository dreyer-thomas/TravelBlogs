"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { useTranslation } from "../../utils/use-translation";
import CommentList, { type CommentVisibility, type EntryComment } from "./comment-list";

type EntryCommentsProps = {
  entryId: string;
};

const commentTextMaxLength = 2000;

type LoadState = "loading" | "ready" | "error";
type FormError =
  | "empty"
  | "tooLong"
  | "signedOut"
  | "forbidden"
  | "replyGone"
  | "generic"
  | null;

/** What the server says this user may offer (GET `data.viewer`, Story 19.3). */
type CommentsViewer = { id: string; canReply: boolean; canModerate: boolean };

const errorKeys: Record<Exclude<FormError, null>, string> = {
  empty: "comments.errorEmpty",
  tooLong: "comments.errorTooLong",
  signedOut: "comments.errorSignedOut",
  forbidden: "comments.errorForbidden",
  replyGone: "comments.errorReplyGone",
  generic: "comments.errorGeneric",
};

/** Map by status, error code and the input, never by the English server message. */
const mapPostError = (
  status: number,
  code: string | undefined,
  trimmedLength: number,
  isReply: boolean,
): Exclude<FormError, null> => {
  if (status === 401) {
    return "signedOut";
  }
  if (status === 403) {
    return "forbidden";
  }
  if (code === "VALIDATION_ERROR") {
    if (trimmedLength > commentTextMaxLength) {
      return "tooLong";
    }
    if (trimmedLength === 0) {
      return "empty";
    }
    // A valid reply refused with 400: its parent was deleted (or is no longer a top-level comment).
    if (isReply) {
      return "replyGone";
    }
  }
  return "generic";
};

const formatCount = (template: string, count: number) =>
  template.replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
    key === "count" ? String(count) : key === "max" ? String(commentTextMaxLength) : match,
  );

const textareaClass =
  "w-full rounded-xl border border-black/10 bg-[#FBF7F1] px-4 py-3 text-[15px] text-[#2D2A26] focus:border-[#1F6F78] focus:outline-none";
const primaryButtonClass =
  "rounded-full bg-[#1F6F78] px-5 py-2 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass =
  "rounded-full border border-black/10 px-4 py-2 text-sm font-semibold text-[#2D2A26] transition hover:bg-black/5";
const actionButtonClass =
  "text-xs font-semibold uppercase tracking-[0.15em] text-[#1F6F78] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F6F78]";

type ReplyFormProps = {
  entryId: string;
  parent: EntryComment;
  onPosted: (reply: EntryComment) => void;
  /** The parent was deleted meanwhile (the server refused the reply with 400). */
  onParentGone: (parentId: string) => void;
  onCancel: () => void;
};

/** Inline reply under a top-level comment; the reply takes the parent's visibility (Story 19.3). */
const ReplyForm = ({ entryId, parent, onPosted, onParentGone, onCancel }: ReplyFormProps) => {
  const { t } = useTranslation();
  const fieldId = useId();
  const [text, setText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<FormError>(null);
  const sendingRef = useRef(false);
  const trimmedLength = text.trim().length;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sendingRef.current) {
      return;
    }
    if (trimmedLength === 0) {
      setError("empty");
      return;
    }
    sendingRef.current = true;
    setIsSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/entries/${entryId}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, visibility: parent.visibility, parentId: parent.id }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || body?.error || !body?.data?.comment) {
        const mapped = mapPostError(response.status, body?.error?.code, trimmedLength, true);
        if (mapped === "replyGone") {
          onParentGone(parent.id);
          return;
        }
        setError(mapped);
        return;
      }
      onPosted(body.data.comment as EntryComment);
    } catch {
      setError("generic");
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="ml-6 space-y-2 pl-4" noValidate>
      <label htmlFor={fieldId} className="block text-sm font-semibold text-[#2D2A26]">
        {t("comments.replyLabel")}
      </label>
      <textarea
        id={fieldId}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
        maxLength={commentTextMaxLength}
        rows={3}
        className={textareaClass}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B635B]">
        <span>
          {parent.visibility === "private"
            ? t("comments.replyVisibleToAuthors")
            : t("comments.replyVisibleToEveryone")}
        </span>
        <span>{formatCount(t("comments.characterCount"), text.length)}</span>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-[#B34A3C]">
          {t(errorKeys[error])}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={isSending || trimmedLength === 0}
          className={primaryButtonClass}
        >
          {isSending ? t("comments.sending") : t("comments.replySubmit")}
        </button>
        <button type="button" onClick={onCancel} className={secondaryButtonClass}>
          {t("comments.replyCancel")}
        </button>
      </div>
    </form>
  );
};

type DeleteCommentDialogProps = {
  comment: EntryComment;
  hasReplies: boolean;
  onDeleted: (id: string) => void;
  onClose: () => void;
};

/** Confirmation before deleting, modelled on delete-entry-modal.tsx. */
const DeleteCommentDialog = ({ comment, hasReplies, onDeleted, onClose }: DeleteCommentDialogProps) => {
  const { t } = useTranslation();
  const titleId = useId();
  const textId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const deletingRef = useRef(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  // While deleting both buttons are disabled and the focus falls to the page; bring it back so
  // Escape and Tab keep working in the dialog after a failure.
  useEffect(() => {
    if (error) {
      cancelRef.current?.focus();
    }
  }, [error]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && !deletingRef.current) {
      onClose();
    }
  };

  const handleDelete = async () => {
    if (deletingRef.current) {
      return;
    }
    deletingRef.current = true;
    setIsDeleting(true);
    setError(null);
    try {
      const response = await fetch(`/api/comments/${comment.id}`, { method: "DELETE" });
      // 404: already gone (deleted elsewhere, or with its parent); remove it here too.
      if (response.ok || response.status === 404) {
        onDeleted(comment.id);
        return;
      }
      setError(response.status === 401 ? "comments.deleteSignedOut" : "comments.deleteError");
    } catch {
      setError("comments.deleteError");
    } finally {
      deletingRef.current = false;
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 px-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        onKeyDown={handleKeyDown}
        className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
      >
        <h3 id={titleId} className="text-lg font-semibold text-[#2D2A26]">
          {t("comments.deleteTitle")}
        </h3>
        <p id={textId} className="text-sm text-[#6B635B]">
          {hasReplies ? t("comments.deleteConfirmWithReplies") : t("comments.deleteConfirm")}
        </p>
        {error ? (
          <p role="alert" className="text-sm text-[#B34A3C]">
            {t(error)}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className={secondaryButtonClass}
          >
            {t("comments.deleteCancel")}
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={isDeleting}
            className="rounded-full bg-[#B64A3A] px-5 py-2 text-sm font-semibold text-white transition hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isDeleting ? t("comments.deleting") : t("comments.delete")}
          </button>
        </div>
      </div>
    </div>
  );
};

const EntryComments = ({ entryId }: EntryCommentsProps) => {
  const { t } = useTranslation();
  const formId = useId();
  const [comments, setComments] = useState<EntryComment[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [text, setText] = useState("");
  const [visibility, setVisibility] = useState<CommentVisibility>("public");
  const [isSending, setIsSending] = useState(false);
  const [formError, setFormError] = useState<FormError>(null);
  const [viewer, setViewer] = useState<CommentsViewer | null>(null);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EntryComment | null>(null);
  const [listNotice, setListNotice] = useState<string | null>(null);
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const composeButtonRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // State updates land on the next render; the ref closes the window for a second submit in the
  // same tick (double click, Enter + click).
  const sendingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`/api/entries/${entryId}/comments`, {
          cache: "no-store",
        });
        const body = await response.json().catch(() => null);
        if (cancelled) {
          return;
        }
        if (!response.ok || body?.error || !Array.isArray(body?.data?.comments)) {
          setLoadState("error");
          return;
        }
        setComments(body.data.comments as EntryComment[]);
        setViewer((body.data.viewer ?? null) as CommentsViewer | null);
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
  }, [entryId]);

  const trimmedLength = text.trim().length;

  const openComposer = () => {
    setFormError(null);
    setIsComposerOpen(true);
  };

  // The draft (text and visibility) stays in state, so closing the window never loses it.
  const closeComposer = () => {
    setIsComposerOpen(false);
    // After the dialog unmounts; the button is rendered again only while the list is ready.
    window.setTimeout(() => composeButtonRef.current?.focus(), 0);
  };

  useEffect(() => {
    if (isComposerOpen) {
      textareaRef.current?.focus();
    }
  }, [isComposerOpen]);

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && !sendingRef.current) {
      event.stopPropagation();
      closeComposer();
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sendingRef.current) {
      return;
    }
    if (trimmedLength === 0) {
      setFormError("empty");
      return;
    }

    sendingRef.current = true;
    setIsSending(true);
    setFormError(null);
    try {
      const response = await fetch(`/api/entries/${entryId}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, visibility }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || body?.error || !body?.data?.comment) {
        setFormError(mapPostError(response.status, body?.error?.code, trimmedLength, false));
        return;
      }
      setComments((current) => [...current, body.data.comment as EntryComment]);
      setText("");
      setVisibility("public");
      closeComposer();
    } catch {
      setFormError("generic");
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }
  };

  const errorMessage = formError ? t(errorKeys[formError]) : null;

  const canDelete = (comment: EntryComment) =>
    Boolean(viewer && (comment.author.id === viewer.id || viewer.canModerate));

  const renderCommentActions = (comment: EntryComment) => {
    const showReply = Boolean(viewer?.canReply) && comment.parentId === null;
    const showDelete = canDelete(comment);
    if (!showReply && !showDelete) {
      return null;
    }
    return (
      <div className="flex gap-4 pt-1">
        {showReply ? (
          <button
            type="button"
            onClick={() => {
              setListNotice(null);
              setReplyingTo((current) => (current === comment.id ? null : comment.id));
            }}
            aria-expanded={replyingTo === comment.id}
            className={actionButtonClass}
          >
            {t("comments.reply")}
          </button>
        ) : null}
        {showDelete ? (
          <button
            type="button"
            onClick={() => setDeleteTarget(comment)}
            className={`${actionButtonClass} text-[#B64A3A]`}
          >
            {t("comments.delete")}
          </button>
        ) : null}
      </div>
    );
  };

  const renderAfterComment = (comment: EntryComment) =>
    replyingTo === comment.id ? (
      <ReplyForm
        key={comment.id}
        entryId={entryId}
        parent={comment}
        onPosted={(reply) => {
          setComments((current) => [...current, reply]);
          // Only close this form: another one may have been opened while this reply was sending.
          setReplyingTo((current) => (current === comment.id ? null : current));
        }}
        onParentGone={(parentId) => {
          removeThread(parentId);
          setListNotice("comments.errorReplyGone");
        }}
        onCancel={() => setReplyingTo(null)}
      />
    ) : null;

  // Replies go with their parent on the server (schema cascade); mirror that here.
  const removeThread = (id: string) => {
    setComments((current) =>
      current.filter((comment) => comment.id !== id && comment.parentId !== id),
    );
    setReplyingTo((current) => (current === id ? null : current));
  };

  const handleDeleted = (id: string) => {
    removeThread(id);
    setListNotice(null);
    setDeleteTarget(null);
  };

  return (
    <section
      aria-labelledby={`${formId}-title`}
      className="rounded-2xl border border-black/10 bg-white p-6 shadow-sm"
    >
      <div className="space-y-5">
        <h2
          id={`${formId}-title`}
          className="text-xs uppercase tracking-[0.2em] text-[#6B635B]"
        >
          {t("comments.title")}
        </h2>

        {loadState === "loading" ? (
          <p className="text-sm text-[#6B635B]">{t("comments.loading")}</p>
        ) : loadState === "error" ? (
          <p className="text-sm text-[#B34A3C]">{t("comments.loadError")}</p>
        ) : (
          <>
            <CommentList
              comments={comments}
              renderCommentActions={renderCommentActions}
              renderAfterComment={renderAfterComment}
            />
            {listNotice ? (
              <p role="status" className="text-sm text-[#B34A3C]">
                {t(listNotice)}
              </p>
            ) : null}
          </>
        )}

        {/* Only once the list is loaded: a late GET would overwrite a fresh comment, and after a
            load error a posted comment would stay hidden and invite a duplicate post. */}
        {loadState === "ready" ? (
          <div>
            <button
              ref={composeButtonRef}
              type="button"
              onClick={openComposer}
              aria-haspopup="dialog"
              className={`${primaryButtonClass} inline-flex items-center gap-2`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              {t("comments.compose")}
            </button>
            {trimmedLength > 0 && !isComposerOpen ? (
              <p className="mt-2 text-xs text-[#6B635B]">{t("comments.draftKept")}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      {isComposerOpen && loadState === "ready" ? (
        <div
          className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/40 px-4 pb-4 sm:items-center sm:pb-0"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !sendingRef.current) {
              closeComposer();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${formId}-dialog-title`}
            onKeyDown={handleComposerKeyDown}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
          >
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div className="flex items-start justify-between gap-4">
                <h3
                  id={`${formId}-dialog-title`}
                  className="text-lg font-semibold text-[#2D2A26]"
                >
                  {t("comments.compose")}
                </h3>
                <button
                  type="button"
                  onClick={closeComposer}
                  disabled={isSending}
                  aria-label={t("comments.composeClose")}
                  className="-mr-2 -mt-1 rounded-full p-2 text-[#6B635B] transition hover:bg-black/5 disabled:opacity-50"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-5 w-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor={`${formId}-text`}
                  className="block text-sm font-semibold text-[#2D2A26]"
                >
                  {t("comments.label")}
                </label>
                <textarea
                  ref={textareaRef}
                  id={`${formId}-text`}
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    setFormError(null);
                  }}
                  maxLength={commentTextMaxLength}
                  rows={5}
                  placeholder={t("comments.placeholder")}
                  className={textareaClass}
                />
                <p className="text-right text-xs text-[#6B635B]">
                  {formatCount(t("comments.characterCount"), text.length)}
                </p>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold text-[#2D2A26]">
                  {t("comments.visibilityLabel")}
                </legend>
                {(
                  [
                    ["public", "comments.visibilityPublic", "comments.visibilityPublicHint"],
                    ["private", "comments.visibilityPrivate", "comments.visibilityPrivateHint"],
                  ] as const
                ).map(([value, labelKey, hintKey]) => (
                  <div key={value} className="flex items-start gap-2">
                    <input
                      type="radio"
                      id={`${formId}-${value}`}
                      name={`${formId}-visibility`}
                      value={value}
                      checked={visibility === value}
                      onChange={() => setVisibility(value)}
                      aria-describedby={`${formId}-${value}-hint`}
                      className="mt-1 accent-[#1F6F78]"
                    />
                    <div>
                      <label htmlFor={`${formId}-${value}`} className="text-sm text-[#2D2A26]">
                        {t(labelKey)}
                      </label>
                      <p id={`${formId}-${value}-hint`} className="text-xs text-[#6B635B]">
                        {t(hintKey)}
                      </p>
                    </div>
                  </div>
                ))}
              </fieldset>

              {errorMessage ? (
                <p role="alert" className="text-sm text-[#B34A3C]">
                  {errorMessage}
                </p>
              ) : null}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeComposer}
                  disabled={isSending}
                  className={secondaryButtonClass}
                >
                  {t("comments.composeCancel")}
                </button>
                <button
                  type="submit"
                  disabled={isSending || trimmedLength === 0}
                  className={primaryButtonClass}
                >
                  {isSending ? t("comments.sending") : t("comments.submit")}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {deleteTarget ? (
        <DeleteCommentDialog
          comment={deleteTarget}
          hasReplies={comments.some((comment) => comment.parentId === deleteTarget.id)}
          onDeleted={handleDeleted}
          onClose={() => setDeleteTarget(null)}
        />
      ) : null}
    </section>
  );
};

export default EntryComments;
