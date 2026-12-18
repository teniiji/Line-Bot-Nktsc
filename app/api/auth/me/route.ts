import { NextResponse } from "next/server";
import { currentActor, canManageStaff } from "@/lib/actor";
import { basicAuthEnabled, lineLoginEnabled } from "@/lib/authConfig";
import { prisma } from "@/lib/prisma";
import { decodePermissions, encodePermissions, parsePermissions } from "@/lib/permissions";

export const dynamic = "force-dynamic";

// Who the dashboard is being used as, for the header and the staff settings.
export async function GET() {
  const actor = await currentActor();
  // The tabs this session may use — the same the middleware checks the API
  // against — and whether an admin has changed them since it signed in (they
  // apply at the next sign-in). Null: every tab, editable.
  const isStaff = actor?.kind === "staff" && actor.role === "staff";
  const permissions = isStaff ? decodePermissions(actor.perms) : null;
  let permissionsChanged = false;
  if (isStaff && actor.id) {
    const staff = await prisma.staffUser.findUnique({ where: { id: actor.id }, select: { permissions: true, role: true } });
    const now = staff?.role === "admin" ? null : parsePermissions(staff?.permissions ?? null) ?? null;
    permissionsChanged = encodePermissions(now) !== (actor.perms ?? null);
  }
  return NextResponse.json({
    actor: actor && { kind: actor.kind, id: actor.id, name: actor.name, role: actor.role },
    canManageStaff: canManageStaff(actor),
    lineLogin: lineLoginEnabled(),
    basicAuth: basicAuthEnabled(),
    permissions,
    permissionsChanged,
  });
}
