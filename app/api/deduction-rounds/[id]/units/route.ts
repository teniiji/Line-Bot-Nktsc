import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { UnitRemoveError, removeRoundUnit } from "@/lib/unitRemove";

export const dynamic = "force-dynamic";

// Adds a recipient this round's list does not have — a file arrived for an
// agency the unit list was never told about (ศึกษาธิการเลย, sent on with
// ตจว3's files). It becomes an OrganizationUnit too, so the next round lists
// it from the start and its LINE or email can be filled in under
// "ผู้รับรายการหัก". body: { name }
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const round = await prisma.deductionRound.findUnique({ where: { id: params.id } });
  if (!round) return NextResponse.json({ error: "ไม่พบรอบนี้" }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim() : "";
  if (name.length < 2) {
    return NextResponse.json({ error: "ต้องระบุชื่อหน่วยงาน" }, { status: 400 });
  }

  await prisma.organizationUnit.upsert({
    where: { name },
    create: { name },
    update: {},
  });
  const existing = await prisma.deductionUnitFile.findUnique({
    where: { roundId_unitName: { roundId: round.id, unitName: name } },
  });
  if (!existing) {
    await prisma.deductionUnitFile.create({ data: { roundId: round.id, unitName: name } });
  }
  return NextResponse.json({ ok: true, unitName: name, created: !existing });
}

// Takes a unit that should not be there out of this round and the unit list
// (lib/unitRemove.ts). body: { unitName, moveTo? } — moveTo names the unit in
// this round its file belongs to.
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const body = await request.json().catch(() => ({}));
  const unitName = typeof body.unitName === "string" ? body.unitName : "";
  const moveTo = typeof body.moveTo === "string" && body.moveTo ? body.moveTo : null;
  if (!unitName) return NextResponse.json({ error: "ต้องระบุหน่วยงาน" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await removeRoundUnit(params.id, unitName, moveTo)) });
  } catch (err) {
    if (err instanceof UnitRemoveError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
