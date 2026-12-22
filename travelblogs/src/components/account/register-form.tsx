"use client";

import Link from "next/link";
import { useState } from "react";

import { useTranslation } from "../../utils/use-translation";

type RegisterFormProps = {
  token: string;
  tripTitle: string;
};

const inputClass =
  "mt-2 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:border-[#1F6F78] focus:outline-none focus:ring-2 focus:ring-[#1F6F78]/20";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Story 19.5: a visitor with a share link asks for an account. The answer is the same whether the
 * address is new or known; the mail decides what happens next.
 */
const RegisterForm = ({ token, tripTitle }: RegisterFormProps) => {
  const { t, locale } = useTranslation();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const formData = new FormData(event.currentTarget);
    const name = String(formData.get("name") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim();

    if (!name) {
      setError(t("register.nameRequired"));
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setError(t("register.emailInvalid"));
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch(`/api/trips/share/${token}/registrations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, language: locale }),
      });
      if (response.ok) {
        setSentTo(email);
        return;
      }
      if (response.status === 404) {
        setError(t("register.linkInvalid"));
      } else if (response.status === 400) {
        setError(t("register.emailInvalid"));
      } else {
        setError(t("register.failed"));
      }
    } catch {
      setError(t("register.failed"));
    }
    setSubmitting(false);
  };

  const signInHref = `/sign-in?callbackUrl=${encodeURIComponent(`/trips/share/${token}`)}`;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FBF7F1] px-6">
      <main className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-8 shadow-sm">
        {sentTo ? (
          <header className="space-y-2 text-center" role="status">
            <h1 className="text-2xl font-semibold text-[#2D2A26]">
              {t("register.checkEmailTitle")}
            </h1>
            <p className="text-sm text-[#6B635B]">
              {t("register.checkEmailBody").split("{{email}}").join(sentTo)}
            </p>
          </header>
        ) : (
          <>
            <header className="space-y-2 text-center">
              <p className="text-xs uppercase tracking-[0.2em] text-[#6B635B]">
                {t("auth.accountAccess")}
              </p>
              <h1 className="text-3xl font-semibold text-[#2D2A26]">{t("register.title")}</h1>
              <p className="text-sm text-[#6B635B]">
                {t("register.subtitle").split("{{trip}}").join(tripTitle)}
              </p>
            </header>

            <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
              <label className="block text-sm text-[#2D2A26]">
                {t("register.name")}
                <input
                  name="name"
                  type="text"
                  autoComplete="name"
                  maxLength={100}
                  className={inputClass}
                />
              </label>

              <label className="block text-sm text-[#2D2A26]">
                {t("register.email")}
                <input name="email" type="email" autoComplete="email" className={inputClass} />
              </label>

              {error ? (
                <p className="rounded-xl border border-[#B34A3C]/30 bg-[#B34A3C]/10 px-3 py-2 text-sm text-[#B34A3C]">
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#1F6F78] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#195C63] disabled:cursor-not-allowed disabled:opacity-70"
              >
                {submitting ? t("register.submitting") : t("register.submit")}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-[#6B635B]">
              {t("register.haveAccount")}{" "}
              <Link href={signInHref} className="text-[#1F6F78] hover:underline">
                {t("register.signIn")}
              </Link>
            </p>
          </>
        )}
      </main>
    </div>
  );
};

export default RegisterForm;
