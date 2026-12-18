// Loading the letters and a round's files for them. Server code only.

import { get } from "@vercel/blob";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { parseRows, type LetterSpec, type RoundFile } from "./deductionLetter";
import { readNamedSheetRows } from "./excelUpload";
import { isSummarySheet, parseSummary, summaryLines, type SummaryLine } from "./summarySheet";

export async function listLetters(): Promise<LetterSpec[]> {
  const rows = await prisma.deductionLetter.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return rows.map((r) => ({ id: r.id, position: r.position, recipient: r.recipient, body: r.body, account: r.account, rows: parseRows(r.rows) }));
}

// A file's สรุป page by line ([] with none), read from the stored copy.
export async function readStoredSummary(filePath: string, fileName: string | null): Promise<SummaryLine[]> {
  const blob = await get(filePath, { access: "private" });
  if (!blob || blob.statusCode !== 200) throw new Error("not found");
  const bytes = await new Response(blob.stream).arrayBuffer();
  const rows = await readNamedSheetRows(new File([bytes], fileName ?? "file.xlsx"), isSummarySheet);
  return rows ? summaryLines(rows) : [];
}

// The สรุป page of each file uploaded before it was read on upload, read once
// from storage and kept. A few at a time: a round has sixty-odd files.
async function readMissingSummaries(roundId: string): Promise<void> {
  const files = await prisma.deductionUnitFile.findMany({
    where: { roundId, filePath: { not: null }, summary: { equals: Prisma.DbNull } },
    select: { id: true, unitName: true, filePath: true, fileName: true },
  });
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(
      files.slice(i, i + 6).map(async (f) => {
        let summary: SummaryLine[] = [];
        try {
          summary = await readStoredSummary(f.filePath as string, f.fileName);
        } catch (err) {
          // Kept as none, so a file that cannot be read is not tried on every
          // visit; uploading it again reads it afresh.
          console.warn(`[deduction-letters] read สรุป ${f.unitName}:`, err);
        }
        await prisma.deductionUnitFile.update({ where: { id: f.id }, data: { summary: summary as unknown as Prisma.InputJsonValue } });
      })
    );
  }
}

// Every unit of the round with its file's total (null with no file yet) and
// its สรุป lines.
export async function roundFiles(roundId: string): Promise<RoundFile[]> {
  await readMissingSummaries(roundId);
  const files = await prisma.deductionUnitFile.findMany({
    where: { roundId },
    select: { unitName: true, amount: true, filePath: true, summary: true },
  });
  return files.map((f) => ({
    unitName: f.unitName,
    amount: f.filePath ? f.amount : null,
    summary: f.filePath ? parseSummary(f.summary) ?? [] : [],
  }));
}
