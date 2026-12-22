import { NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "../../../../../../utils/db";
import { describeSendFailure } from "../../../../../../utils/email";
import { startSelfRegistration } from "../../../../../../utils/self-registration";

export const runtime = "nodejs";

const registrationSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Name is required.")
      .max(100, "Name is too long.")
      // No line breaks or other control characters in a stored account name.
      .refine((value) => !/[\u0000-\u001F\u007F-\u009F]/.test(value), "Name is invalid."),
    email: z
      .string()
      .trim()
      .min(1, "Email is required.")
      .email("Enter a valid email address.")
      .transform((value) => value.toLowerCase()),
    language: z.enum(["de", "en"]).default("de"),
  })
  .strict();

const NO_STORE = { "Cache-Control": "no-store" };

const jsonError = (status: number, code: string, message: string) =>
  NextResponse.json({ data: null, error: { code, message } }, { status, headers: NO_STORE });

/**
 * Story 19.5 (FR52): a visitor with a valid share link asks for an account. Answers the same thing
 * for every well-formed request with a valid share token, and only then - detached, not awaited -
 * looks the address up and sends a mail, so neither the body nor the timing tells a caller whether
 * the address has an account. The session is ignored: signed-in users join instead.
 */
export const POST = async (
  request: Request,
  { params }: { params: Promise<{ token: string }> | { token: string } },
) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }

  const parsed = registrationSchema.safeParse(body);
  if (!parsed.success) {
    // Fixed text: the issues could echo the typed input.
    return jsonError(400, "VALIDATION_ERROR", "Enter a name and a valid email address.");
  }

  const { token } = await params;
  let shareLink: { tripId: string } | null;
  try {
    shareLink = await prisma.tripShareLink.findUnique({
      where: { token },
      select: { tripId: true },
    });
  } catch (error) {
    console.error("self-registration: share link lookup failed", describeSendFailure(error));
    return jsonError(500, "INTERNAL_SERVER_ERROR", "Unable to register.");
  }
  if (!shareLink) {
    return jsonError(404, "NOT_FOUND", "Share link not found.");
  }

  void startSelfRegistration({
    tripId: shareLink.tripId,
    shareToken: token,
    name: parsed.data.name,
    email: parsed.data.email,
    language: parsed.data.language,
  });

  return NextResponse.json(
    { data: { accepted: true }, error: null },
    { status: 200, headers: NO_STORE },
  );
};
