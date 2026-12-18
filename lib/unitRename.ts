// Renaming a หน่วยงาน (OrganizationUnit.name).
//
// Other tables point at a unit by its name rather than by an id (see the
// DeductionUnitFile comment), so a rename carries the name with it to the
// rows that are this unit's: its file in every deduction round, and the file
// names remembered for it (DeductionFileAlias). A member's own unit text,
// as the roster and the uploaded files have it, is theirs and stays.

import { prisma } from "./prisma";

export const normalizeUnitName = (raw: unknown) => (typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "");

export function unitNameProblem(name: string): string | null {
  if (name.length < 2) return "ต้องระบุชื่อหน่วยงาน";
  if (name.length > 200) return "ชื่อหน่วยงานยาวเกินไป";
  return null;
}

export class UnitRenameError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function renameUnit(id: string, rawName: unknown): Promise<{ from: string; to: string; files: number; aliases: number }> {
  const to = normalizeUnitName(rawName);
  const problem = unitNameProblem(to);
  if (problem) throw new UnitRenameError(problem, 400);
  const unit = await prisma.organizationUnit.findUnique({ where: { id }, select: { name: true } });
  if (!unit) throw new UnitRenameError("ไม่พบหน่วยงานนี้", 404);
  const from = unit.name;
  if (from === to) return { from, to, files: 0, aliases: 0 };

  const taken = await prisma.organizationUnit.findUnique({ where: { name: to }, select: { id: true } });
  if (taken) throw new UnitRenameError(`มีหน่วยงานชื่อ "${to}" อยู่แล้ว`, 409);
  // A round can list each name once: one already holding the new name
  // would end up with the unit twice.
  const clash = await prisma.deductionUnitFile.findFirst({
    where: { unitName: to, roundId: { in: (await prisma.deductionUnitFile.findMany({ where: { unitName: from }, select: { roundId: true } })).map((r) => r.roundId) } },
    select: { id: true },
  });
  if (clash) throw new UnitRenameError(`รอบรายการหักบางรอบมีชื่อ "${to}" อยู่แล้ว — ลบแถวนั้นในรอบก่อน แล้วค่อยเปลี่ยนชื่อ`, 409);

  const [, files, aliases] = await prisma.$transaction([
    prisma.organizationUnit.update({ where: { id }, data: { name: to } }),
    prisma.deductionUnitFile.updateMany({ where: { unitName: from }, data: { unitName: to } }),
    prisma.deductionFileAlias.updateMany({ where: { unitName: from }, data: { unitName: to } }),
  ]);
  return { from, to, files: files.count, aliases: aliases.count };
}
