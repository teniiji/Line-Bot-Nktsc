import { NextRequest, NextResponse } from "next/server";
import { get } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { LOCKED_ERROR, currentViewer, logOpen } from "@/lib/pinoraAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A Pinora file, streamed from the private store to a signed-in member of
// staff — never through the open /api/blob route. ?download=1 saves it
// instead of showing it.
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const item = await prisma.pinItem.findUnique({
    where: { id: params.id },
    select: { id: true, title: true, memberData: true, fileKey: true, fileName: true, fileType: true },
  });
  if (!item?.fileKey) return NextResponse.json({ error: "ไม่พบไฟล์ของรายการนี้" }, { status: 404 });
  const { actor, canOpen } = await currentViewer();
  if (item.memberData && !canOpen) return NextResponse.json({ error: LOCKED_ERROR }, { status: 403 });
  const result = await get(item.fileKey, { access: "private" }).catch(() => null);
  if (!result || result.statusCode !== 200) return NextResponse.json({ error: "ไฟล์หายจากที่เก็บ" }, { status: 404 });
  if (item.memberData) await logOpen(actor, item, "file");
  const name = item.fileName ?? "file";
  const disposition = request.nextUrl.searchParams.get("download") === "1" ? "attachment" : "inline";
  return new NextResponse(result.stream, {
    headers: {
      "Content-Type": item.fileType ?? "application/octet-stream",
      "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
