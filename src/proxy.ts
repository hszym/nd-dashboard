import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { Capabilities, Role, capabilities, getRole } from "@/lib/auth";

const PUBLIC_PATHS = ["/login", "/forgot-password", "/reset-password"];
// Private single-use links LPs open without an account (the token in the URL
// is the credential); the API routes behind them only touch that one request.
// /api/agent/ is for Claude on a member's PC: those routes check their own bearer token.
// /s/ and /api/share/<token>/ are the 48-hour presentation links, checked by their signature.
// Creating one (POST /api/share, no trailing slash) still needs a session.
const PUBLIC_PREFIXES = ["/lp-request/", "/api/lp-requests/", "/api/agent/", "/s/", "/api/share/"];

// Publishing a deal's meeting.html from Claude Code: these two routes accept an API token
// and check it (and the caller's role) themselves, so a request carrying a Bearer token skips
// the login redirect. Signed-in browser sessions still go through the normal check.
const BEARER_PATHS = ["/api/presentations", "/api/presentations/upload-url"];

const supabaseUrl =process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!;

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  let response = NextResponse.next({ request });

  // Bound to this request/response pair so a refreshed session's cookies
  // make it back to the browser — required by @supabase/ssr's middleware
  // pattern (see https://supabase.com/docs/guides/auth/server-side/nextjs).
  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (
    PUBLIC_PATHS.includes(pathname) ||
    PUBLIC_PREFIXES.some((p) => pathname.startsWith(p)) ||
    (BEARER_PATHS.includes(pathname) && (request.headers.get("authorization") ?? "").startsWith("Bearer "))
  ) {
    return response;
  }

  if (!user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // An account created or reset with a temporary password must choose its own first.
  if (
    user.user_metadata?.must_change_password === true &&
    pathname !== "/account" &&
    !pathname.startsWith("/api/")
  ) {
    return NextResponse.redirect(new URL("/account?forced=1", request.url));
  }

  // Pages a role can't use are unreachable even by typing the URL (the real role
  // decides here; "view as" only changes what the pages render).
  const isAddLp = /^\/cases\/[^/]+\/track\/new\/?$/.test(pathname);
  const rule: ((c: Capabilities, role: Role) => boolean) | null = pathname.startsWith("/cases/new")
    ? (c) => c.canCreateDeals
    : pathname.startsWith("/users")
      ? (c) => c.canManageUsers
      : isAddLp
        ? (c, role) => c.canEditContent || role === "sales"
        : pathname.startsWith("/tasks") || pathname.startsWith("/tokens")
          ? (c) => c.seesTasks
          : null;
  if (rule) {
    const role = await getRole(supabase, user.id);
    if (!rule(capabilities(role), role)) {
      return NextResponse.redirect(new URL("/", request.url));
    }
  }

  return response;
}

export const config = {
  // apple-icon.png must stay public: iOS fetches it without the user's session
  // when adding the site to the Home Screen, and a login redirect breaks it.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|apple-icon).*)"],
};
