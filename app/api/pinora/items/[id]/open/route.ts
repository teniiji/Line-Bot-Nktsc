import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { LOCKED_ERROR, currentViewer, logOpen } from "@/lib/pinoraAccess";

export const dynamic = "force-dynamic";

// A card's link, through here when it is marked มีข้อมูลสมาชิก: the viewer is
// checked, the opening logged, then the browser sent on to the link.
export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const item = await prisma.pinItem.findUnique({ where: { id: params.id }, select: { id: true, title: true, url: true, memberData: true } });
  if (!item?.url) return NextResponse.json({ error: "ไม่พบลิงก์ของรายการนี้" }, { status: 404 });
  const { actor, canOpen } = await currentViewer();
  if (item.memberData && !canOpen) return NextResponse.json({ error: LOCKED_ERROR }, { status: 403 });
  if (item.memberData) await logOpen(actor, item, "link");
  return NextResponse.redirect(item.url, 302);
}
