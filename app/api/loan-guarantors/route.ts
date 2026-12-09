import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkUploadedFile, describeReadError, readAllSheetRows } from "@/lib/excelUpload";
import { GuarantorSheetError, parseGuarantorSheet } from "@/lib/guarantorImport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// 36,000 rows written in slices.
export const maxDuration = 60;

// GET — the guarantor list now loaded, if any.
export async function GET() {
  const last = await prisma.guarantorImport.findFirst({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({ last });
}

// POST (multipart: file) — คนค้ำประกันสัญญา.xlsx from the main program. It
// lists every contract's guarantors, so it replaces the list loaded before.
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const checked = checkUploadedFile(form.get("file"));
  if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });

  let parsed;
  try {
    parsed = parseGuarantorSheet(await readAllSheetRows(checked.file));
  } catch (err) {
    const message = err instanceof GuarantorSheetError ? err.message : describeReadError(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const SLICE = 5000;
  const created = await prisma.$transaction(
    async (tx) => {
      await tx.loanGuarantor.deleteMany({});
      for (let i = 0; i < parsed.rows.length; i += SLICE) {
        await tx.loanGuarantor.createMany({ data: parsed.rows.slice(i, i + SLICE) });
      }
      return tx.guarantorImport.create({
        data: { fileName: checked.file.name, rows: parsed.rows.length, contracts: parsed.contracts },
      });
    },
    { timeout: 55_000, maxWait: 10_000 }
  );
  return NextResponse.json({
    import: created,
    shareCollateral: parsed.rows.filter((r) => r.shareCollateral).length,
  });
}
