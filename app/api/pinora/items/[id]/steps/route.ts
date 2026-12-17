import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getItem } from "@/lib/pinoraStore";
import { LOCKED_ERROR, currentViewer } from "@/lib/pinoraAccess";

// A step added at the end of a checklist.
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const title = String(b?.title ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!title) return NextResponse.json({ error: "ต้องมีชื่อขั้นตอน" }, { status: 400 });
  const item = await prisma.pinItem.findUnique({ where: { id: params.id }, select: { kind: true, memberData: true } });
  if (!item) return NextResponse.json({ error: "ไม่พบรายการนี้" }, { status: 404 });
  if (item.memberData && !(await currentViewer()).canOpen) return NextResponse.json({ error: LOCKED_ERROR }, { status: 403 });
  if (item.kind !== "checklist") return NextResponse.json({ error: "รายการนี้ไม่ใช่ Checklist" }, { status: 400 });
  const last = await prisma.pinChecklistStep.aggregate({ where: { itemId: params.id }, _max: { position: true } });
  const hint = String(b?.hint ?? "").trim().slice(0, 500);
  await prisma.pinChecklistStep.create({
    data: { itemId: params.id, position: (last._max.position ?? -1) + 1, title, hint: hint || null },
  });
  return NextResponse.json(await getItem(params.id), { status: 201 });
}
