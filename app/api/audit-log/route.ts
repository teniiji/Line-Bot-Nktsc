import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { AUDITED_MODELS } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

// The audit log, newest first, optionally narrowed to one table or one person.
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const model = q.get("model");
  const actor = q.get("actor");
  const page = Math.max(1, Number(q.get("page")) || 1);
  const where = {
    ...(model && AUDITED_MODELS.has(model) ? { model } : {}),
    ...(actor ? { actorName: actor } : {}),
  };
  const [total, data, actors] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    prisma.auditLog.findMany({ distinct: ["actorName"], select: { actorName: true }, orderBy: { actorName: "asc" } }),
  ]);
  return NextResponse.json({ data, total, page, pageSize: PAGE_SIZE, actors: actors.map((a) => a.actorName) });
}
