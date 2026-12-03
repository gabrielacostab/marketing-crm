import { NextResponse, type NextRequest } from "next/server";

// Barreira rápida: sem cookie de sessão → login. A validação real da sessão acontece no servidor (requireUser).
export function proxy(req: NextRequest) {
  if (!req.cookies.has("pl_session")) {
    const url = new URL("/login", req.url);
    if (req.nextUrl.pathname !== "/") url.searchParams.set("next", req.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!login|api|_next/static|_next/image|favicon.ico|robots.txt).*)"],
};
