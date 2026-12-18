import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { lineLoginEnabled } from "@/lib/authConfig";
import { callbackUrl, exchangeCode, LineLoginError, OAUTH_COOKIE, safeNext, verifyIdToken } from "@/lib/lineLogin";
import { SESSION_COOKIE, SESSION_TTL_SECONDS, signSession } from "@/lib/staffSession";
import { encodePermissions, parsePermissions } from "@/lib/permissions";

export const dynamic = "force-dynamic";

// LINE sends the browser back here after signing in. Whoever it is, they are
// on the staff list from now on; only an approved (active) member gets a
// session. Everyone else is told where they stand on the sign-in page.
export async function GET(request: NextRequest) {
  const toLogin = (status: string) => {
    const res = NextResponse.redirect(new URL(`/login?status=${status}`, request.url));
    res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/auth/line" });
    return res;
  };
  if (!lineLoginEnabled()) return toLogin("not-configured");

  const q = request.nextUrl.searchParams;
  if (q.get("error")) return toLogin("cancelled");

  let saved: { state?: string; nonce?: string; next?: string } = {};
  try {
    saved = JSON.parse(request.cookies.get(OAUTH_COOKIE)?.value ?? "{}");
  } catch {
    // treated as missing
  }
  const code = q.get("code");
  if (!code || !saved.state || !saved.nonce || q.get("state") !== saved.state) return toLogin("error");

  let profile;
  try {
    const clientId = process.env.LINE_LOGIN_CHANNEL_ID!;
    const idToken = await exchangeCode({
      code,
      redirectUri: callbackUrl(request.nextUrl.origin),
      clientId,
      clientSecret: process.env.LINE_LOGIN_CHANNEL_SECRET!,
    });
    profile = await verifyIdToken({ idToken, clientId, nonce: saved.nonce });
  } catch (err) {
    console.error("LINE Login failed", err instanceof LineLoginError ? err.message : err);
    return toLogin("error");
  }

  const staff = await prisma.staffUser.upsert({
    where: { lineUserId: profile.lineUserId },
    create: { lineUserId: profile.lineUserId, displayName: profile.displayName, pictureUrl: profile.pictureUrl },
    update: { displayName: profile.displayName, pictureUrl: profile.pictureUrl },
  });
  if (staff.status === "pending") return toLogin("pending");
  if (staff.status !== "active") return toLogin("disabled");

  await prisma.staffUser.update({ where: { id: staff.id }, data: { lastLoginAt: new Date() } });
  const role = staff.role === "admin" ? "admin" : "staff";
  // Admins may use every tab; for staff the session carries what they may.
  const perms = role === "staff" ? encodePermissions(parsePermissions(staff.permissions) ?? null) : null;
  const token = await signSession(
    {
      sid: staff.id,
      name: staff.displayName,
      role,
      ...(perms !== null ? { perms } : {}),
      exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
    },
    process.env.SESSION_SECRET!
  );
  const res = NextResponse.redirect(new URL(safeNext(saved.next), request.url));
  res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/auth/line" });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return res;
}
