import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/contracts";
import { activeSession } from "@/server/auth/session";

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/_next/") || pathname.startsWith("/assets/") || /\.(?:svg|png|jpg|jpeg|webp|gif|ico|woff2?)$/i.test(pathname)) {
    return NextResponse.next();
  }
  const login = pathname === "/login";
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  let authenticated = false;

  if (url && key) {
    const db = createServerClient<Database>(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookies, headers) {
          for (const { name, value } of cookies) request.cookies.set(name, value);
          const updated = NextResponse.next({ request });
          for (const cookie of response.cookies.getAll()) updated.cookies.set(cookie);
          for (const { name, value, options } of cookies) updated.cookies.set(name, value, options);
          for (const [name, value] of Object.entries(headers)) updated.headers.set(name, value);
          response = updated;
        },
      },
    });
    try {
      const { data, error } = await db.auth.getUser();
      authenticated = !error && !!data.user && !!await activeSession(db, data.user);
    } catch {
      authenticated = false;
    }
  }

  if (authenticated !== login) return response;
  const destination = new URL(authenticated ? "/" : "/login", request.url);
  if (!authenticated) destination.searchParams.set("next", pathname + search);
  const redirect = NextResponse.redirect(destination);
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}

export const config = {
  matcher: ["/((?!_next/|assets/|.*\\.(?:svg|png|jpg|jpeg|webp|gif|ico|woff2?)$).*)"],
};
