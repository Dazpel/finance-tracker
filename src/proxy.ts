import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

const NEXT_AUTH_PATH = "/api/auth";
const SIGN_IN_PATH = "/api/auth/signin";

const isWithin = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

// First layer of defence only: it checks that a valid session token exists. Pages, route
// handlers and server actions still check the `authorized` whitelist themselves.
//
// Uses getToken instead of next-auth/middleware because withAuth lets any path that merely
// starts with /_next, /favicon.ico or /api/auth through, and always redirects.
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // NextAuth's own endpoints must be reachable while signed out.
  if (isWithin(pathname, NEXT_AUTH_PATH)) return NextResponse.next();

  const token = await getToken({ req: request });
  if (token) return NextResponse.next();

  if (isWithin(pathname, "/api")) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const signInUrl = new URL(SIGN_IN_PATH, request.nextUrl.origin);
  signInUrl.searchParams.set("callbackUrl", `${pathname}${search}`);
  return NextResponse.redirect(signInUrl);
}

export const config = {
  matcher: [
    // Exclude cronjobs, webhooks, and mobile-bearer-auth endpoints from NextAuth.
    // Mobile endpoints verify Supabase JWT bearer tokens themselves via
    // `requireMobileUser` — they have no NextAuth session cookie.
    // The MCP endpoint verifies its own OAuth bearer tokens, and assistants read the
    // OAuth metadata under /.well-known before they have signed in.
    // Static assets and optimized images are public. Each exclusion ends at a path
    // boundary, so lookalikes such as /api/mobilex still go through the proxy.
    {
      source:
        "/((?!(?:api/cronjob|api/webhooks|api/mobile|api/push-tokens|api/mcp|\\.well-known|_next/static|_next/image)(?:/|$)|favicon\\.ico$).*)",
    },
  ],
};
