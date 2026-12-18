// Loading the letters and a round's file amounts for them. Server code only.

import { prisma } from "./prisma";
import { parseRows, type LetterSpec, type RoundFile } from "./deductionLetter";

export async function listLetters(): Promise<LetterSpec[]> {
  const rows = await prisma.deductionLetter.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return rows.map((r) => ({ id: r.id, position: r.position, recipient: r.recipient, body: r.body, account: r.account, rows: parseRows(r.rows) }));
}

// Every unit of the round with its file's total: null with no file yet.
export async function roundFiles(roundId: string): Promise<RoundFile[]> {
  const files = await prisma.deductionUnitFile.findMany({ where: { roundId }, select: { unitName: true, amount: true, filePath: true } });
  return files.map((f) => ({ unitName: f.unitName, amount: f.filePath ? f.amount : null }));
}
