import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/staffSession";

export const dynamic = "force-dynamic";

// Signing out: the session cookie goes, and the browser is sent to the
// sign-in page. (The shared Basic Auth account has no sign-out — the browser
// keeps that password until it is closed.)
export async function POST(request: NextRequest) {
  const res = NextResponse.redirect(new URL("/login?status=signed-out", request.url), 303);
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
