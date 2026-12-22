// Signed out: the public pages, or /login. Signed in: a public page leads to the role's own start page.
// Also keeps each role out of pages it cannot use.
// /api/* checks the session itself and answers 401, so it is not redirected here.
import { NextResponse, type NextRequest } from "next/server";
import { canOpen, homeOf } from "@/lib/roles";
import { COOKIE, readToken } from "@/lib/server/token";
import { getUser } from "@/lib/server/users";

const PUBLIC = new Set(["/", "/en", "/demo", "/contact", "/login", "/signup"]);

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // An invitation works whoever is signed in on this computer; the page checks its own token.
  if (pathname === "/invite") return NextResponse.next();
  const claims = readToken(req.cookies.get(COOKIE)?.value);
  // A lookup, so a disabled account or changed role takes effect (on the live site within ~10 s, see users.ts).
  const u = claims ? await getUser(claims.u, claims.v) : null;
  const ok = !!u && u.active && u.sessionVersion === claims!.v;

  if (PUBLIC.has(pathname)) {
    return ok ? NextResponse.redirect(new URL(homeOf(u.role), req.url)) : NextResponse.next();
  }
  if (!ok) {
    const to = new URL("/login", req.url);
    to.searchParams.set("next", pathname + search);
    const res = NextResponse.redirect(to);
    if (claims) res.cookies.delete(COOKIE);
    return res;
  }
  if (!canOpen(u, pathname)) return NextResponse.redirect(new URL(homeOf(u.role), req.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)"],
};
