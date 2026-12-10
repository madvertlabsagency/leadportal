import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { requireSupabaseConfig } from "@/lib/env";

// /api/cron authenticates with its own bearer token; /bot explains our collector to site owners;
// /opt-out is the signed link in our cold emails (recipients have no account).
const PUBLIC_PATHS = ["/login", "/auth", "/api/cron", "/bot", "/opt-out"];

function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Refreshes the Supabase session cookie on every request and performs an optimistic
 * redirect to /login for signed-out visitors. Real authorization happens in the data
 * layer (requireMember) and in Postgres RLS.
 */
export async function updateSession(request: NextRequest) {
  const { url, key } = requireSupabaseConfig();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [header, value] of Object.entries(headers ?? {})) response.headers.set(header, value);
      },
    },
  });

  // Must run before anything else: validates the JWT and refreshes it if needed.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const { pathname, search } = request.nextUrl;

  if (!signedIn && !isPublicPath(pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return redirectWithCookies(loginUrl, response);
  }

  // Signed-in visitors skip the login page, unless they were sent there with an error
  // (e.g. a deactivated member whose session hasn't expired yet): bouncing them back
  // to the portal would loop, so let them see the message instead.
  if (signedIn && pathname === "/login" && !request.nextUrl.searchParams.has("error")) {
    const home = request.nextUrl.clone();
    home.pathname = "/";
    home.search = "";
    return redirectWithCookies(home, response);
  }

  return response;
}

function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  for (const cookie of from.cookies.getAll()) redirect.cookies.set(cookie);
  return redirect;
}
