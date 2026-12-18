// Who is making the current request, as the middleware named them
// (middleware.ts → ACTOR_HEADERS). Server code only.

import { ACTOR_HEADERS } from "./staffSession";

export interface RequestActor {
  kind: "staff" | "shared";
  // StaffUser.id; null for the shared account.
  id: string | null;
  name: string;
  role: "staff" | "admin";
  // "POST /api/member-bank-accounts"
  request: string | null;
  // The tabs the session allows (lib/permissions.ts encoded); null: all.
  perms: string | null;
}

interface HeaderSource {
  get(name: string): string | null;
}

export function actorFromHeaders(h: HeaderSource): RequestActor | null {
  const kind = h.get(ACTOR_HEADERS.kind);
  if (kind !== "staff" && kind !== "shared") return null;
  let name = h.get(ACTOR_HEADERS.name) ?? "";
  try {
    name = decodeURIComponent(name);
  } catch {
    // left as sent
  }
  return {
    kind,
    id: h.get(ACTOR_HEADERS.id),
    name: name || "ไม่ทราบชื่อ",
    role: h.get(ACTOR_HEADERS.role) === "admin" ? "admin" : "staff",
    request: h.get(ACTOR_HEADERS.request),
    perms: h.get(ACTOR_HEADERS.perms),
  };
}

// The actor of the request being handled, or null outside one (a script, a
// test, the LINE webhook — which the middleware does not cover).
export async function currentActor(): Promise<RequestActor | null> {
  try {
    const { headers } = await import("next/headers");
    return actorFromHeaders(headers());
  } catch {
    return null;
  }
}

export const canManageStaff = (actor: RequestActor | null) => actor?.role === "admin";
