import { NextRequest, NextResponse } from "next/server";
import { lineLoginEnabled } from "@/lib/authConfig";
import { authorizeUrl, callbackUrl, OAUTH_COOKIE, OAUTH_COOKIE_TTL_SECONDS, randomToken, safeNext } from "@/lib/lineLogin";

export const dynamic = "force-dynamic";

// Sends the browser to LINE to sign in, remembering (in a short-lived cookie)
// the state and nonce to check on the way back, and where to return to.
export async function GET(request: NextRequest) {
  if (!lineLoginEnabled()) return NextResponse.redirect(new URL("/login?status=not-configured", request.url));
  const state = randomToken();
  const nonce = randomToken();
  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const res = NextResponse.redirect(
    authorizeUrl({ clientId: process.env.LINE_LOGIN_CHANNEL_ID!, redirectUri: callbackUrl(request.nextUrl.origin), state, nonce })
  );
  res.cookies.set(OAUTH_COOKIE, JSON.stringify({ state, nonce, next }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/line",
    maxAge: OAUTH_COOKIE_TTL_SECONDS,
  });
  return res;
}
