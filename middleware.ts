import { NextRequest, NextResponse } from "next/server";
import { checkBasicAuth } from "@/lib/basicAuth";
import { basicAuthEnabled, lineLoginEnabled, SHARED_ACCOUNT_NAME } from "@/lib/authConfig";
import { ACTOR_HEADERS, SESSION_COOKIE, verifySession } from "@/lib/staffSession";
import { apiAccess, decodePermissions } from "@/lib/permissions";

// Who may use the staff dashboard and its APIs: a member of staff signed in
// with LINE Login (a session cookie, lib/staffSession.ts), or — until it is
// switched off — the shared Basic Auth account (lib/authConfig.ts).
//
// Whoever it is, the middleware names them to the routes in the
// x-nktsc-actor-* headers (dropping any a client sent), which is how the
// audit log knows who changed what.
//
// The LINE webhook is excluded — LINE's servers can't send credentials, and
// that route already authenticates every request via signature validation.
// api/blob is excluded too — it's how LINE fetches forwarded slip/document
// images (see app/api/blob/[...path]/route.ts); LINE can't send credentials
// there either, and the path itself is the only access control (unguessable,
// not indexed anywhere) — same posture the old public Vercel Blob URLs had.
export const config = {
  matcher: ["/((?!api/line/webhook|api/blob/|_next/|favicon.ico|icon.svg).*)"],
};

// Reachable without signing in: the sign-in page and the LINE Login round trip.
const PUBLIC_PATHS = new Set(["/login", "/api/auth/line/login", "/api/auth/line/callback"]);

interface Actor {
  kind: "staff" | "shared";
  id: string | null;
  name: string;
  role: "staff" | "admin";
  perms?: string;
}

export async function middleware(request: NextRequest) {
  const lineLogin = lineLoginEnabled();
  const basicAuth = basicAuthEnabled();

  // Fail closed: with no way to sign in configured the dashboard stays
  // inaccessible instead of silently open — this data is members' financial
  // records.
  if (!lineLogin && !basicAuth) {
    return new NextResponse(
      "Dashboard is disabled. Set DASHBOARD_USER and DASHBOARD_PASSWORD, or LINE Login (LINE_LOGIN_CHANNEL_ID, LINE_LOGIN_CHANNEL_SECRET, SESSION_SECRET).",
      { status: 503 }
    );
  }

  const headers = new Headers(request.headers);
  for (const h of Object.values(ACTOR_HEADERS)) headers.delete(h);
  const pass = (actor?: Actor) => {
    if (actor) {
      headers.set(ACTOR_HEADERS.kind, actor.kind);
      if (actor.id) headers.set(ACTOR_HEADERS.id, actor.id);
      // Header values are Latin-1; Thai names travel percent-encoded.
      headers.set(ACTOR_HEADERS.name, encodeURIComponent(actor.name));
      headers.set(ACTOR_HEADERS.role, actor.role);
      headers.set(ACTOR_HEADERS.request, `${request.method} ${request.nextUrl.pathname}`);
      if (actor.perms !== undefined) headers.set(ACTOR_HEADERS.perms, actor.perms);
    }
    return NextResponse.next({ request: { headers } });
  };

  // The sign-in page and the LINE round trip act for no one: what they write
  // (the staff list on sign-in) is not anyone's edit.
  const path = request.nextUrl.pathname;
  if (PUBLIC_PATHS.has(path)) return pass();

  if (lineLogin) {
    const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET);
    if (session) {
      // The tabs an admin set for this member of staff (lib/permissions.ts):
      // their API calls outside those tabs, or writes to a tab they may only
      // view, are refused here. Admins may do everything.
      if (session.role === "staff" && path.startsWith("/api/")) {
        const access = apiAccess(decodePermissions(session.perms), request.method, path);
        if (!access.ok) return NextResponse.json({ error: access.error }, { status: 403 });
      }
      return pass({
        kind: "staff",
        id: session.sid,
        name: session.name,
        role: session.role,
        ...(session.role === "staff" && session.perms !== undefined ? { perms: session.perms } : {}),
      });
    }
  }

  if (basicAuth && checkBasicAuth(request.headers.get("authorization") ?? "", process.env.DASHBOARD_USER!, process.env.DASHBOARD_PASSWORD!)) {
    // The shared account manages staff while it exists: it is how the first
    // admin gets approved.
    return pass({ kind: "shared", id: null, name: SHARED_ACCOUNT_NAME, role: "admin" });
  }

  // The browser's password box: always without LINE Login, and with it only
  // when asked for (/?basic=1 from the sign-in page). Asked at "/" so the
  // browser sends the password with every page afterwards.
  if (basicAuth && (!lineLogin || request.nextUrl.searchParams.get("basic") === "1")) {
    return new NextResponse("Authentication required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="NKTSC Dashboard"' },
    });
  }

  if (path.startsWith("/api/")) {
    return NextResponse.json({ error: "ต้องเข้าสู่ระบบก่อน" }, { status: 401 });
  }
  const login = new URL("/login", request.url);
  const next = path + request.nextUrl.search;
  if (next !== "/") login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}
