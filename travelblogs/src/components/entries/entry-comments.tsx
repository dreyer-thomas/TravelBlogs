"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { useTranslation } from "../../utils/use-translation";
import CommentList, { type CommentVisibility, type EntryComment } from "./comment-list";

type EntryCommentsProps = {
  entryId: string;
};

const commentTextMaxLength = 2000;

type LoadState = "loading" | "ready" | "error";
type FormError = "empty" | "tooLong" | "signedOut" | "forbidden" | "generic" | null;

const EntryComments = ({ entryId }: EntryCommentsProps) => {
  const { t } = useTranslation();
  const formId = useId();
  const [comments, setComments] = useState<EntryComment[]>([]);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [text, setText] = useState("");
  const [visibility, setVisibility] = useState<CommentVisibility>("public");
  const [isSending, setIsSending] = useState(false);
  const [formError, setFormError] = useState<FormError>(null);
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
        // Map by status, error code and the input, never by the English server message.
        if (response.status === 401) {
          setFormError("signedOut");
        } else if (response.status === 403) {
          setFormError("forbidden");
        } else if (body?.error?.code === "VALIDATION_ERROR" && trimmedLength > commentTextMaxLength) {
          setFormError("tooLong");
        } else if (body?.error?.code === "VALIDATION_ERROR" && trimmedLength === 0) {
          setFormError("empty");
        } else {
          setFormError("generic");
        }
        return;
      }
      setComments((current) => [...current, body.data.comment as EntryComment]);
      setText("");
      setVisibility("public");
    } catch {
      setFormError("generic");
    } finally {
      sendingRef.current = false;
      setIsSending(false);
    }
  };

  const errorMessage =
    formError === "empty"
      ? t("comments.errorEmpty")
      : formError === "tooLong"
        ? t("comments.errorTooLong")
        : formError === "signedOut"
          ? t("comments.errorSignedOut")
          : formError === "forbidden"
            ? t("comments.errorForbidden")
            : formError === "generic"
              ? t("comments.errorGeneric")
              : null;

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
          <CommentList comments={comments} />
        )}

        {/* Only once the list is loaded: a late GET would overwrite a fresh comment, and after a
            load error a posted comment would stay hidden and invite a duplicate post. */}
        {loadState === "ready" ? (
          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
            <label htmlFor={`${formId}-text`} className="block text-sm font-semibold text-[#2D2A26]">
              {t("comments.label")}
            </label>
            <textarea
              id={`${formId}-text`}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setFormError(null);
              }}
              maxLength={commentTextMaxLength}
              rows={4}
              placeholder={t("comments.placeholder")}
              className="w-full rounded-xl border border-black/10 bg-[#FBF7F1] px-4 py-3 text-[15px] text-[#2D2A26] focus:border-[#1F6F78] focus:outline-none"
            />
            <p className="text-right text-xs text-[#6B635B]">
              {t("comments.characterCount").replace(/\{\{(\w+)\}\}/g, (match, key: string) =>
                key === "count"
                  ? String(text.length)
                  : key === "max"
                    ? String(commentTextMaxLength)
                    : match,
              )}
            </p>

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

            <button
              type="submit"
              disabled={isSending || trimmedLength === 0}
              className="rounded-full bg-[#1F6F78] px-5 py-2 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSending ? t("comments.sending") : t("comments.submit")}
            </button>
          </form>
        ) : null}
      </div>
    </section>
  );
};

export default EntryComments;
