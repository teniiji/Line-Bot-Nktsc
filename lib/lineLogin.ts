// LINE Login (OAuth 2.1 / OpenID Connect) for staff signing in to the
// dashboard. Uses a LINE Login channel — not the bot's Messaging API channel —
// set up in the LINE Developers console with the callback URL
// https://<dashboard domain>/api/auth/line/callback.
//
// The endpoints can be pointed elsewhere for testing (LINE_LOGIN_AUTH_URL,
// LINE_LOGIN_API_BASE); in production they are LINE's.

export const OAUTH_COOKIE = "nktsc_oauth";
export const OAUTH_COOKIE_TTL_SECONDS = 10 * 60;

const authUrl = () => process.env.LINE_LOGIN_AUTH_URL ?? "https://access.line.me/oauth2/v2.1/authorize";
const apiBase = () => process.env.LINE_LOGIN_API_BASE ?? "https://api.line.me";

// Where LINE sends the browser back to; must match the channel's setting.
export const callbackUrl = (origin: string) =>
  process.env.LINE_LOGIN_REDIRECT_URI ?? `${origin}/api/auth/line/callback`;

export function authorizeUrl(p: { clientId: string; redirectUri: string; state: string; nonce: string }): string {
  const url = new URL(authUrl());
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", p.clientId);
  url.searchParams.set("redirect_uri", p.redirectUri);
  url.searchParams.set("state", p.state);
  url.searchParams.set("scope", "profile openid");
  url.searchParams.set("nonce", p.nonce);
  return url.toString();
}

export class LineLoginError extends Error {}

export async function exchangeCode(p: { code: string; redirectUri: string; clientId: string; clientSecret: string }): Promise<string> {
  const res = await fetch(`${apiBase()}/oauth2/v2.1/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: p.code,
      redirect_uri: p.redirectUri,
      client_id: p.clientId,
      client_secret: p.clientSecret,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { id_token?: string; error_description?: string };
  if (!res.ok || !body.id_token) throw new LineLoginError(body.error_description ?? `token endpoint ${res.status}`);
  return body.id_token;
}

export interface LineProfile {
  lineUserId: string;
  displayName: string;
  pictureUrl: string | null;
}

// LINE checks the id token's signature, audience, expiry and nonce for us.
export async function verifyIdToken(p: { idToken: string; clientId: string; nonce: string }): Promise<LineProfile> {
  const res = await fetch(`${apiBase()}/oauth2/v2.1/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ id_token: p.idToken, client_id: p.clientId, nonce: p.nonce }),
  });
  const body = (await res.json().catch(() => ({}))) as { sub?: string; name?: string; picture?: string; error_description?: string };
  if (!res.ok || !body.sub) throw new LineLoginError(body.error_description ?? `verify endpoint ${res.status}`);
  return { lineUserId: body.sub, displayName: body.name?.trim() || "ไม่มีชื่อ", pictureUrl: body.picture ?? null };
}

// Where to go after signing in: a path on this site only, never another host.
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}

export function randomToken(bytes = 16): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
