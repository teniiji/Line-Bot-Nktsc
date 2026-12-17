import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentActor } from "@/lib/actor";
import { nextRoundTitle } from "@/lib/pinora";
import { LOCKED_ERROR, currentViewer } from "@/lib/pinoraAccess";

// The next round of a checklist: the same steps, none done, the month in
// its title moved on. The round it came from stays as it was.
export async function POST(_request: NextRequest, { params }: { params: { id: string } }) {
  const from = await prisma.pinItem.findUnique({ where: { id: params.id }, include: { steps: { orderBy: { position: "asc" } } } });
  if (!from) return NextResponse.json({ error: "ไม่พบรายการนี้" }, { status: 404 });
  if (from.memberData && !(await currentViewer()).canOpen) return NextResponse.json({ error: LOCKED_ERROR }, { status: 403 });
  if (from.kind !== "checklist") return NextResponse.json({ error: "รายการนี้ไม่ใช่ Checklist" }, { status: 400 });
  const actor = await currentActor();
  const item = await prisma.pinItem.create({
    data: {
      kind: "checklist",
      title: nextRoundTitle(from.title),
      body: from.body,
      tags: from.tags,
      pinned: from.pinned,
      memberData: from.memberData,
      boardId: from.boardId,
      createdById: actor?.id ?? null,
      createdByName: actor?.name ?? null,
      steps: { create: from.steps.map((s, i) => ({ position: i, title: s.title, hint: s.hint })) },
    },
  });
  // The pin moves to the new round: one pinned card per checklist.
  if (from.pinned) await prisma.pinItem.update({ where: { id: from.id }, data: { pinned: false } });
  return NextResponse.json(item, { status: 201 });
}
