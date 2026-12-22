import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

interface AuthToken {
  mustChangePassword?: boolean;
  sub?: string;
}

const publicTripEntryView = (pathname: string) => {
  if (pathname.startsWith("/trips/share/")) {
    const segments = pathname.split("/").filter(Boolean);
    if (segments.length === 3) {
      return true;
    }
    // Allow /trips/share/{token}/map, /opengraph-image and /register (Story 19.5)
    if (
      segments.length === 4 &&
      (segments[3] === "map" ||
        segments[3] === "opengraph-image" ||
        segments[3] === "register")
    ) {
      return true;
    }
    // Allow /trips/share/{token}/entries/{entryId}
    if (segments.length === 5 && segments[3] === "entries") {
      return true;
    }
    // Allow /trips/share/{token}/entries/{entryId}/opengraph-image
    return (
      segments.length === 6 &&
      segments[3] === "entries" &&
      segments[5] === "opengraph-image"
    );
  }

  if (pathname.startsWith("/trips/view/")) {
    const segments = pathname.split("/").filter(Boolean);
    return segments.length === 3;
  }

  if (pathname.startsWith("/trips/")) {
    return false;
  }

  return false;
};

/** Pages that must work without a session and for must-change users (Story 18.2): requesting and using an account link. */
const isAccountLinkPage = (pathname: string) =>
  pathname === "/forgot-password" || pathname === "/set-password";

const isProtectedPath = (pathname: string) => {
  if (pathname.startsWith("/api/auth")) {
    return false;
  }

  if (pathname.startsWith("/api/")) {
    return false;
  }

  if (pathname === "/sign-in") {
    return false;
  }

  if (isAccountLinkPage(pathname)) {
    return false;
  }

  if (publicTripEntryView(pathname)) {
    return false;
  }

  if (pathname === "/account/password") {
    return true;
  }

  if (pathname.startsWith("/trips")) {
    return true;
  }

  if (pathname.startsWith("/entries")) {
    return true;
  }

  return false;
};

const getCallbackUrl = (request: NextRequest) =>
  `${request.nextUrl.pathname}${request.nextUrl.search}`;

const buildRelativeRedirect = (pathname: string, request: NextRequest) => {
  const callbackUrl = getCallbackUrl(request);
  const absoluteRedirectUrl = new URL(pathname, request.nextUrl.origin);
  absoluteRedirectUrl.searchParams.set("callbackUrl", callbackUrl);
  return NextResponse.redirect(absoluteRedirectUrl);
};

/**
 * A signed-in visitor here only ever wants the app: the site root (any query) or the bare sign-in
 * form. `/sign-in?…` stays reachable on purpose: pages send inactive accounts there with a
 * callbackUrl (following it would loop), and the invitation/reset flows land there so another
 * person can sign in on a shared browser.
 */
const isSignedInEntry = (request: NextRequest) => {
  const { pathname, search } = request.nextUrl;
  return pathname === "/" || (pathname === "/sign-in" && search === "");
};

const isAllowedMustChangeApi = (pathname: string) => {
  if (pathname.startsWith("/api/auth")) {
    return true;
  }

  if (pathname.startsWith("/api/users/") && pathname.endsWith("/password")) {
    return true;
  }

  if (
    pathname === "/api/password-resets" ||
    pathname === "/api/account-tokens/redeem"
  ) {
    return true;
  }

  return false;
};

/**
 * Next.js proxy function that handles authentication and route protection.
 *
 * This proxy:
 * - Sends signed-in visitors of / and the bare /sign-in to /trips (or /account/password)
 * - Redirects users with mustChangePassword flag to /account/password
 * - Protects authenticated routes (trips, entries, account pages)
 * - Allows public access to shared trip views
 * - Redirects unauthenticated users to sign-in with callback URL
 *
 * @param request - The incoming Next.js request
 * @returns NextResponse with redirect or next() to continue
 */
export const proxy = async (request: NextRequest) => {
  const { pathname } = request.nextUrl;

  const token = (await getToken({ req: request })) as AuthToken | null;

  // Without this a signed-in user who opens the site root sees the sign-in form and believes the
  // login was not saved. Page loads only; fixed targets, never the callbackUrl.
  if (
    token &&
    (request.method === "GET" || request.method === "HEAD") &&
    isSignedInEntry(request)
  ) {
    const target = token.mustChangePassword ? "/account/password" : "/trips";
    const response = NextResponse.redirect(new URL(target, request.nextUrl.origin));
    // Per-user answer for a public URL: no shared cache may store it.
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  if (token?.mustChangePassword) {
    if (
      pathname !== "/account/password" &&
      pathname !== "/sign-in" &&
      !isAccountLinkPage(pathname) &&
      !isAllowedMustChangeApi(pathname)
    ) {
      return buildRelativeRedirect("/account/password", request);
    }
  }

  if (!isProtectedPath(pathname)) {
    return NextResponse.next();
  }

  if (token) {
    return NextResponse.next();
  }

  return buildRelativeRedirect("/sign-in", request);
};

export const config = {
  matcher: [
    "/",
    "/sign-in",
    "/trips/:path*",
    "/entries/:path*",
    "/account/:path*",
    "/api/:path*",
  ],
};
