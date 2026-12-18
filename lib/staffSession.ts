// A signed-in member of staff, carried in a cookie.
//
// The token is the session as base64url JSON, a dot, and an HMAC-SHA256 of
// that part under SESSION_SECRET. Only the server holds the secret, so a
// token cannot be made up or altered; changing the secret signs everyone out.
//
// Web Crypto only (no Node crypto, no Buffer), so the middleware — which runs
// in the Edge runtime — can check it on every request without a database.
// Because of that the middleware cannot see a staff member being disabled:
// a session lasts SESSION_TTL_SECONDS (one working day) and then the member
// signs in again, which is when LINE Login and the staff list are checked.

export const SESSION_COOKIE = "nktsc_staff";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

export interface StaffSession {
  // StaffUser.id
  sid: string;
  name: string;
  role: "staff" | "admin";
  // The tabs a member of staff may use, as lib/permissions.ts
  // encodePermissions writes them; absent when they may use every tab.
  perms?: string;
  // Seconds since the epoch.
  exp: number;
}

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array | null {
  try {
    const binary = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(data)));
}

// Compares every byte whatever the first difference (no early return).
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export async function signSession(session: StaffSession, secret: string): Promise<string> {
  const body = toBase64Url(encoder.encode(JSON.stringify(session)));
  return `${body}.${toBase64Url(await hmac(secret, body))}`;
}

// The session in a token, or null when it is malformed, forged or expired.
export async function verifySession(
  token: string | undefined | null,
  secret: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<StaffSession | null> {
  if (!token || !secret) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const given = fromBase64Url(sig);
  if (!given || !sameBytes(given, await hmac(secret, body))) return null;
  const bytes = fromBase64Url(body);
  if (!bytes) return null;
  try {
    const s = JSON.parse(new TextDecoder().decode(bytes)) as StaffSession;
    if (typeof s.sid !== "string" || typeof s.name !== "string" || typeof s.exp !== "number") return null;
    if (s.role !== "staff" && s.role !== "admin") return null;
    if (s.perms !== undefined && typeof s.perms !== "string") return null;
    if (s.exp <= nowSeconds) return null;
    return s;
  } catch {
    return null;
  }
}

// The headers the middleware hands the routes, naming who is making the
// request. Anything a client sends under these names is dropped first.
export const ACTOR_HEADERS = {
  kind: "x-nktsc-actor-kind",
  id: "x-nktsc-actor-id",
  name: "x-nktsc-actor-name",
  role: "x-nktsc-actor-role",
  // "POST /api/member-bank-accounts", for the audit log.
  request: "x-nktsc-request",
  // The session's tab permissions (StaffSession.perms), when it has them.
  perms: "x-nktsc-actor-perms",
} as const;
