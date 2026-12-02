import { NextResponse } from "next/server";
import { currentActor, canManageStaff } from "@/lib/actor";
import { basicAuthEnabled, lineLoginEnabled } from "@/lib/authConfig";

export const dynamic = "force-dynamic";

// Who the dashboard is being used as, for the header and the staff settings.
export async function GET() {
  const actor = await currentActor();
  return NextResponse.json({
    actor: actor && { kind: actor.kind, id: actor.id, name: actor.name, role: actor.role },
    canManageStaff: canManageStaff(actor),
    lineLogin: lineLoginEnabled(),
    basicAuth: basicAuthEnabled(),
  });
}
