import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canManageStaff, currentActor } from "@/lib/actor";

export const dynamic = "force-dynamic";

// The staff list: everyone who has signed in with LINE, waiting first.
export async function GET() {
  if (!canManageStaff(await currentActor())) {
    return NextResponse.json({ error: "เฉพาะผู้ดูแลระบบ" }, { status: 403 });
  }
  const staff = await prisma.staffUser.findMany({ orderBy: [{ createdAt: "desc" }] });
  const order: Record<string, number> = { pending: 0, active: 1, disabled: 2 };
  staff.sort((a, b) => (order[a.status] ?? 3) - (order[b.status] ?? 3));
  return NextResponse.json({ data: staff });
}
