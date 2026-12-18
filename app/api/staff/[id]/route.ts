import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canManageStaff, currentActor } from "@/lib/actor";
import { basicAuthEnabled } from "@/lib/authConfig";
import { blockedChange, parseStaffChange } from "@/lib/staffRules";

export const dynamic = "force-dynamic";

// Approving, disabling, or changing the role or tabs of a member of staff. A change
// takes effect at their next sign-in (a session lasts one working day).
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const actor = await currentActor();
  if (!canManageStaff(actor)) return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบ" }, { status: 403 });

  const change = parseStaffChange(await request.json().catch(() => null));
  if (!change) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });

  const target = await prisma.staffUser.findUnique({ where: { id: params.id } });
  if (!target) return NextResponse.json({ error: "ไม่พบเจ้าหน้าที่" }, { status: 404 });

  const otherActiveAdmins = await prisma.staffUser.count({
    where: { status: "active", role: "admin", id: { not: target.id } },
  });
  const blocked = blockedChange({ target, change, otherActiveAdmins, sharedAccountOn: basicAuthEnabled() });
  if (blocked) return NextResponse.json({ error: blocked }, { status: 409 });

  const approving = change.status === "active" && target.status !== "active";
  const { permissions, ...rest } = change;
  const updated = await prisma.staffUser.update({
    where: { id: target.id },
    data: {
      ...rest,
      ...(permissions !== undefined ? { permissions: permissions === null ? Prisma.DbNull : permissions } : {}),
      ...(approving ? { approvedAt: new Date(), approvedBy: actor!.name } : {}),
    },
  });
  return NextResponse.json(updated);
}
