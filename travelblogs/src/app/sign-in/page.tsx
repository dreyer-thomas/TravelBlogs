"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { toRelative } from "../../utils/relative-url";
import { useTranslation } from "../../utils/use-translation";

/** A post-sign-in target; one that leads back to this form would look like a failed sign-in. */
const toTarget = (url: string | null | undefined) => {
  const relative = toRelative(url);
  if (!relative) {
    return null;
  }
  return new URL(relative, "http://localhost").pathname === "/sign-in"
    ? "/trips"
    : relative;
};

const SignInContent = () => {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = toTarget(searchParams.get("callbackUrl")) ?? "/trips";
  const authError = searchParams.get("error");
  const formatAuthError = (code?: string | null) => {
    switch (code) {
      case "INVALID_CREDENTIALS":
      case "CredentialsSignin":
        return t("auth.invalidCredentials");
      case "ACCOUNT_INACTIVE":
        return t("auth.accountInactive");
      case "ACCOUNT_NOT_FOUND":
        return t("auth.accountNotFound");
      default:
        return code ? t("auth.unableSignIn") : null;
    }
  };
  const authErrorMessage = formatAuthError(authError);
  const passwordReset = searchParams.get("passwordReset") === "1";
  const invitationAccepted = searchParams.get("invitationAccepted") === "1";
  const registrationConfirmed = searchParams.get("registrationConfirmed") === "1";

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    if (!email || !password) {
      setError(t("auth.credentialsRequired"));
      setSubmitting(false);
      return;
    }

    const result = await signIn("credentials", {
      redirect: false,
      email,
      password,
      callbackUrl,
    });

    if (!result) {
      setError(t("auth.unableSignIn"));
      setSubmitting(false);
      return;
    }

    if (result.error) {
      setError(formatAuthError(result.error));
      setSubmitting(false);
      return;
    }

    const targetUrl = toTarget(result.url) ?? callbackUrl;
    router.push(targetUrl);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FBF7F1] px-6">
      <main className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-8 shadow-sm">
        <header className="space-y-2 text-center">
          <p className="text-xs uppercase tracking-[0.2em] text-[#6B635B]">
            {t("auth.accountAccess")}
          </p>
          <h1 className="text-3xl font-semibold text-[#2D2A26]">
            {t("auth.signIn")}
          </h1>
          <p className="text-sm text-[#6B635B]">
            {t("auth.signInDescription")}
          </p>
        </header>

        {passwordReset ? (
          <p
            role="status"
            className="mt-6 rounded-xl border border-[#1F6F78]/30 bg-[#1F6F78]/10 px-3 py-2 text-sm text-[#1F6F78]"
          >
            {t("auth.passwordResetSuccess")}
          </p>
        ) : null}

        {invitationAccepted ? (
          <p
            role="status"
            className="mt-6 rounded-xl border border-[#1F6F78]/30 bg-[#1F6F78]/10 px-3 py-2 text-sm text-[#1F6F78]"
          >
            {t("auth.invitationAccepted")}
          </p>
        ) : null}

        {registrationConfirmed ? (
          <p
            role="status"
            className="mt-6 rounded-xl border border-[#1F6F78]/30 bg-[#1F6F78]/10 px-3 py-2 text-sm text-[#1F6F78]"
          >
            {t("auth.registrationConfirmed")}
          </p>
        ) : null}

        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <label className="block text-sm text-[#2D2A26]">
            {t("auth.email")}
            <input
              name="email"
              type="email"
              autoComplete="email"
              className="mt-2 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:border-[#1F6F78] focus:outline-none focus:ring-2 focus:ring-[#1F6F78]/20"
              placeholder={t("auth.emailPlaceholder")}
            />
          </label>

          <label className="block text-sm text-[#2D2A26]">
            {t("auth.password")}
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              className="mt-2 w-full rounded-xl border border-black/10 px-3 py-2 text-sm focus:border-[#1F6F78] focus:outline-none focus:ring-2 focus:ring-[#1F6F78]/20"
              placeholder={t("auth.passwordPlaceholder")}
            />
          </label>
          <p className="-mt-2 text-right text-sm">
            <Link href="/forgot-password" className="text-[#1F6F78] hover:underline">
              {t("auth.forgotPassword")}
            </Link>
          </p>

          {error ?? authErrorMessage ? (
            <p className="rounded-xl border border-[#B34A3C]/30 bg-[#B34A3C]/10 px-3 py-2 text-sm text-[#B34A3C]">
              {error ?? authErrorMessage}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-[#1F6F78] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#195C63] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {submitting ? t("auth.signingIn") : t("auth.signIn")}
          </button>
        </form>
      </main>
    </div>
  );
};

const SignInPage = () => {
  const { t } = useTranslation();
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#FBF7F1] px-6">
          <main className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-8 shadow-sm">
            <p className="text-center text-sm text-[#6B635B]">
              {t("common.loading")}
            </p>
          </main>
        </div>
      }
    >
      <SignInContent />
    </Suspense>
  );
};

export default SignInPage;
