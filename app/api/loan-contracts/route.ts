import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkUploadedFile, describeReadError, readAllSheetRows } from "@/lib/excelUpload";
import { ContractSheetError, parseContractSheet } from "@/lib/loanContractImport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET — the contract list now loaded, if any.
export async function GET() {
  const last = await prisma.contractImport.findFirst({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({ last });
}

// POST (multipart: file) — หนี้คงเหลือ.xlsx from the main program: every
// contract's approval date and amount. The whole list, so it replaces the
// one loaded before.
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const checked = checkUploadedFile(form.get("file"));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });

  let rows;
  try {
    rows = parseContractSheet(await readAllSheetRows(checked.file));
  } catch (err) {
    const message = err instanceof ContractSheetError ? err.message : describeReadError(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const SLICE = 5000;
  const created = await prisma.$transaction(
    async (tx) => {
      await tx.loanContract.deleteMany({});
      for (let i = 0; i < rows.length; i += SLICE) {
        await tx.loanContract.createMany({
          data: rows.slice(i, i + SLICE).map((r) => ({
            ...r,
            approvedAt: r.approvedAt ? new Date(`${r.approvedAt}T00:00:00Z`) : null,
          })),
        });
      }
      return tx.contractImport.create({ data: { fileName: checked.file.name, rows: rows.length } });
    },
    { timeout: 55_000, maxWait: 10_000 }
  );
  return NextResponse.json({ import: created });
}
