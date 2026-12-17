import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentActor } from "@/lib/actor";
import { getItem } from "@/lib/pinoraStore";
import { LOCKED_ERROR, currentViewer } from "@/lib/pinoraAccess";

// { done } ticks a step (who and when are kept); { title, hint } edit it.
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const step = await prisma.pinChecklistStep.findUnique({ where: { id: params.id }, include: { item: { select: { memberData: true } } } });
  if (!step || !b) return NextResponse.json({ error: "ไม่พบขั้นตอนนี้" }, { status: 404 });
  if (step.item.memberData && !(await currentViewer()).canOpen) return NextResponse.json({ error: LOCKED_ERROR }, { status: 403 });
  const data: { done?: boolean; doneAt?: Date | null; doneByName?: string | null; title?: string; hint?: string | null } = {};
  if (typeof b.done === "boolean") {
    const actor = await currentActor();
    data.done = b.done;
    data.doneAt = b.done ? new Date() : null;
    data.doneByName = b.done ? actor?.name ?? null : null;
  }
  if (b.title !== undefined) {
    const t = String(b.title ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!t) return NextResponse.json({ error: "ต้องมีชื่อขั้นตอน" }, { status: 400 });
    data.title = t;
  }
  if (b.hint !== undefined) data.hint = String(b.hint ?? "").trim().slice(0, 500) || null;
  await prisma.pinChecklistStep.update({ where: { id: params.id }, data });
  return NextResponse.json(await getItem(step.itemId));
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  const step = await prisma.pinChecklistStep.findUnique({ where: { id: params.id }, include: { item: { select: { memberData: true } } } });
  if (!step) return NextResponse.json({ error: "ไม่พบขั้นตอนนี้" }, { status: 404 });
  if (step.item.memberData && !(await currentViewer()).canOpen) return NextResponse.json({ error: LOCKED_ERROR }, { status: 403 });
  await prisma.$transaction([
    prisma.pinChecklistStep.delete({ where: { id: params.id } }),
    prisma.pinChecklistStep.updateMany({ where: { itemId: step.itemId, position: { gt: step.position } }, data: { position: { decrement: 1 } } }),
  ]);
  return NextResponse.json(await getItem(step.itemId));
}
