// Taking a หน่วยงาน out of a deduction round — one that should not be there,
// most often made by "แยกเป็นหน่วยงานของไฟล์นี้" from a file whose name
// carried its month ("ร.ร.พรเจริญวิทยา ธค"). Its file, if it has one, can go to
// the unit it really belongs to.
//
// The unit leaves the unit list as well, so the next round does not list it
// again, and so do its empty rows in other rounds. Rows of other rounds that
// hold a file or were sent stay: they are what was sent, under the name it
// was sent under. A row already sent in this round cannot be removed.

import { prisma } from "./prisma";

export class UnitRemoveError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function removeRoundUnit(
  roundId: string,
  unitName: string,
  moveTo: string | null
): Promise<{ moved: boolean; unitDeleted: boolean }> {
  const row = await prisma.deductionUnitFile.findUnique({ where: { roundId_unitName: { roundId, unitName } } });
  if (!row) throw new UnitRemoveError("ไม่พบหน่วยงานนี้ในรอบ", 404);
  if (row.sendStatus === "sent") throw new UnitRemoveError("ส่งไฟล์ของหน่วยงานนี้แล้ว — เก็บไว้เป็นประวัติ ลบไม่ได้", 409);

  let target: { id: string; filePath: string | null; sendStatus: string } | null = null;
  if (moveTo !== null) {
    if (moveTo === unitName) throw new UnitRemoveError("เลือกหน่วยงานอื่นที่จะย้ายไฟล์ไป", 400);
    target = await prisma.deductionUnitFile.findUnique({
      where: { roundId_unitName: { roundId, unitName: moveTo } },
      select: { id: true, filePath: true, sendStatus: true },
    });
    if (!target) throw new UnitRemoveError(`ไม่พบ "${moveTo}" ในรอบนี้`, 404);
    if (row.filePath && target.filePath) {
      throw new UnitRemoveError(`"${moveTo}" มีไฟล์ของรอบนี้อยู่แล้ว — ลบไฟล์ใดไฟล์หนึ่งก่อน`, 409);
    }
    if (target.sendStatus === "sent") throw new UnitRemoveError(`ส่งไฟล์ของ "${moveTo}" แล้ว`, 409);
  }
  const moving = Boolean(target && row.filePath);

  const unit = await prisma.organizationUnit.findUnique({ where: { name: unitName }, select: { id: true } });
  await prisma.$transaction([
    ...(moving
      ? [
          prisma.deductionUnitFile.update({
            where: { id: target!.id },
            data: {
              fileName: row.fileName,
              filePath: row.filePath,
              amount: row.amount,
              memberCount: row.memberCount,
              sendStatus: "pending",
              sendError: null,
            },
          }),
        ]
      : []),
    prisma.deductionUnitFile.delete({ where: { id: row.id } }),
    // The same unit's empty rows in other rounds.
    prisma.deductionUnitFile.deleteMany({
      where: { unitName, roundId: { not: roundId }, filePath: null, sendStatus: { not: "sent" } },
    }),
    // File names remembered for it now name the unit its file went to, or
    // nothing.
    moveTo !== null
      ? prisma.deductionFileAlias.updateMany({ where: { unitName }, data: { unitName: moveTo } })
      : prisma.deductionFileAlias.deleteMany({ where: { unitName } }),
    ...(unit ? [prisma.organizationUnit.delete({ where: { id: unit.id } })] : []),
  ]);
  return { moved: moving, unitDeleted: Boolean(unit) };
}
