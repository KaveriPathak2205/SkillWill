import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const session = request.cookies.get("sl_session")?.value;
  const { pathname } = request.nextUrl;
  const needsAuth = pathname.startsWith("/app") || pathname.startsWith("/onboarding") || pathname.startsWith("/verify");
  if (needsAuth && !session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (session && (pathname === "/" || pathname === "/login" || pathname === "/register")) {
    return NextResponse.redirect(new URL("/app", request.url));
  }
  const response = NextResponse.next();
  if (!request.cookies.get("sl_csrf")) {
    response.cookies.set("sl_csrf", crypto.randomUUID(), {
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      httpOnly: false,
    });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
