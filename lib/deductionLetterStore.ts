// Loading the letters and a round's files for them. Server code only.

import { get } from "@vercel/blob";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { parseRows, type LetterSpec, type RoundFile } from "./deductionLetter";
import { readFirstSheetRows, readNamedSheetRows } from "./excelUpload";
import { deductionFileTotal } from "./deductionFileTotal";
import { fileLines, isSummarySheet, parseSummary, type SummaryLine } from "./summarySheet";

export async function listLetters(): Promise<LetterSpec[]> {
  const rows = await prisma.deductionLetter.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return rows.map((r) => ({ id: r.id, position: r.position, recipient: r.recipient, body: r.body, account: r.account, rows: parseRows(r.rows) }));
}

// A file's lines — its สรุป page and the blocks of its main page ([] with
// neither) — and its total, read from the stored copy.
export async function readStoredFile(
  filePath: string,
  fileName: string | null
): Promise<{ summary: SummaryLine[]; amount: number | null; memberCount: number | null }> {
  const blob = await get(filePath, { access: "private" });
  if (!blob || blob.statusCode !== 200) throw new Error("not found");
  const bytes = await new Response(blob.stream).arrayBuffer();
  const file = new File([bytes], fileName ?? "file.xlsx");
  const main = await readFirstSheetRows(file);
  const total = deductionFileTotal(main);
  return {
    summary: fileLines(await readNamedSheetRows(file, isSummarySheet), main),
    amount: total?.amount ?? null,
    memberCount: total?.memberCount ?? null,
  };
}

// The สรุป page of each file uploaded before it was read on upload, read once
// from storage and kept. A few at a time: a round has sixty-odd files.
async function readMissingSummaries(roundId: string): Promise<void> {
  const files = await prisma.deductionUnitFile.findMany({
    where: { roundId, filePath: { not: null }, summary: { equals: Prisma.DbNull } },
    select: { id: true, unitName: true, filePath: true, fileName: true, amount: true },
  });
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(
      files.slice(i, i + 6).map(async (f) => {
        let summary: SummaryLine[] = [];
        // A total the upload could not read (a heading it did not know
        // then) is read again with the file.
        let total: { amount: number; memberCount: number | null } | null = null;
        try {
          const read = await readStoredFile(f.filePath as string, f.fileName);
          summary = read.summary;
          if (f.amount === null && read.amount !== null) total = { amount: read.amount, memberCount: read.memberCount };
        } catch (err) {
          // Kept as none, so a file that cannot be read is not tried on every
          // visit; uploading it again reads it afresh.
          console.warn(`[deduction-letters] read lines ${f.unitName}:`, err);
        }
        await prisma.deductionUnitFile.update({
          where: { id: f.id },
          data: { summary: summary as unknown as Prisma.InputJsonValue, ...(total ?? {}) },
        });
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
    hasFile: Boolean(f.filePath),
  }));
}
