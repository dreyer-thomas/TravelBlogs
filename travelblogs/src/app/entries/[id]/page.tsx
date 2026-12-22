import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { headers } from "next/headers";

import EntryComments from "../../../components/entries/entry-comments";
import EntryReader from "../../../components/entries/entry-reader";
import type { EntryApiData } from "../../../utils/entry-reader";
import { mapEntryToReader } from "../../../utils/entry-reader";
import { getLocaleFromAcceptLanguage, getTranslation } from "../../../utils/i18n";

export const dynamic = "force-dynamic";

type EntryPageProps = {
  params: Promise<{ id: string }> | { id: string };
};

type ApiError = {
  code: string;
  message: string;
};

type ApiResponse = {
  data: EntryApiData | null;
  error: ApiError | null;
};

const loadEntry = async (
  baseUrl: string,
  cookieHeader: string,
  id: string,
  t: (key: string) => string,
): Promise<ApiResponse> => {
  const response = await fetch(`${baseUrl}/api/entries/${id}`, {
    method: "GET",
    headers: cookieHeader ? { cookie: cookieHeader } : {},
    cache: "no-store",
  });

  const body = await response.json().catch(() => null);

  if (!response.ok || body?.error) {
    return {
      data: null,
      error: {
        code: body?.error?.code ?? "UNKNOWN_ERROR",
        message: body?.error?.message ?? t("entries.unableLoadEntry"),
      },
    };
  }

  return {
    data: (body?.data ?? null) as EntryApiData | null,
    error: null,
  };
};

const EntryPage = async ({ params }: EntryPageProps) => {
  noStore();

  const { id } = await params;

  const headersList = await headers();
  const locale = getLocaleFromAcceptLanguage(
    headersList.get("accept-language"),
  );
  const t = (key: string) => getTranslation(key, locale);
  const cookieHeader = headersList.get("cookie") ?? "";
  const forwardedHost = headersList.get("x-forwarded-host");
  const host = forwardedHost ?? headersList.get("host") ?? "localhost:3000";
  const protocol = headersList.get("x-forwarded-proto") ?? "http";
  const baseUrl = `${protocol}://${host}`;

  const { data, error } = await loadEntry(baseUrl, cookieHeader, id, t);

  if (error?.code === "NOT_FOUND") {
    notFound();
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#FBF7F1] px-6 py-12">
        <main className="mx-auto w-full max-w-3xl">
          <section className="rounded-2xl border border-black/10 bg-white p-8 text-center">
            <p className="text-sm text-[#B34A3C]">
              {error?.message ?? t("entries.unableLoadEntry")}
            </p>
          </section>
        </main>
      </div>
    );
  }

  return (
    <EntryReader
      entry={mapEntryToReader(data)}
      mapHref={`/trips/${data.tripId}/map`}
      commentsSlot={<EntryComments entryId={data.id} />}
    />
  );
};

export default EntryPage;
