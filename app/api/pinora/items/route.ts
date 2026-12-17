import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentActor } from "@/lib/actor";
import { CHECKLIST_TEMPLATES, PIN_KINDS, itemFields, parseCapture, titleForMonth, type PinKind } from "@/lib/pinora";
import { listItems } from "@/lib/pinoraStore";
import { currentViewer } from "@/lib/pinoraAccess";

export const dynamic = "force-dynamic";

// ?board=<id> · ?q=<words> · ?kind=link|note|checklist · ?pinned=1 · ?take=N
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const kind = p.get("kind");
  const { canOpen } = await currentViewer();
  const items = await listItems({
    canOpen,
    boardId: p.get("board"),
    q: p.get("q") ?? undefined,
    kind: PIN_KINDS.includes(kind as PinKind) ? (kind as PinKind) : null,
    pinned: p.get("pinned") === "1",
    take: p.get("take") ? Number(p.get("take")) : undefined,
  });
  return NextResponse.json({ items });
}

// Three ways in:
//   { capture: "<what was typed into เก็บด่วน>", boardId }
//   { templateId, boardId }                → a checklist from a template
//   { kind, title, url?, body?, tags?, boardId?, steps?: [{title, hint}] }
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: "อ่านข้อมูลที่ส่งมาไม่ได้" }, { status: 400 });
  const actor = await currentActor();
  const by = { createdById: actor?.id ?? null, createdByName: actor?.name ?? null };
  const boardId = typeof b.boardId === "string" && b.boardId ? b.boardId : null;
  if (boardId && !(await prisma.pinBoard.findUnique({ where: { id: boardId }, select: { id: true } }))) {
    return NextResponse.json({ error: "ไม่พบบอร์ดนี้" }, { status: 404 });
  }

  if (typeof b.capture === "string") {
    const c = parseCapture(b.capture);
    if (!c) return NextResponse.json({ error: "พิมพ์ลิงก์หรือข้อความก่อน" }, { status: 400 });
    const item = await prisma.pinItem.create({ data: { ...c, boardId, memberData: b.memberData === true, ...by } });
    return NextResponse.json(item, { status: 201 });
  }

  if (typeof b.templateId === "string") {
    const t = CHECKLIST_TEMPLATES.find((x) => x.id === b.templateId);
    if (!t) return NextResponse.json({ error: "ไม่พบแม่แบบนี้" }, { status: 404 });
    const item = await prisma.pinItem.create({
      data: {
        kind: "checklist",
        title: titleForMonth(t.name, new Date()),
        tags: [],
        boardId,
        ...by,
        steps: { create: t.steps.map((s, i) => ({ position: i, title: s.title, hint: s.hint })) },
      },
    });
    return NextResponse.json(item, { status: 201 });
  }

  const kind = b.kind as PinKind;
  if (!PIN_KINDS.includes(kind)) return NextResponse.json({ error: "ไม่รู้จักประเภทรายการ" }, { status: 400 });
  // A file comes in through POST /api/pinora/files, which checks it.
  if (kind === "file") return NextResponse.json({ error: "ไฟล์ต้องอัปโหลดผ่านช่องแนบไฟล์" }, { status: 400 });
  const f = itemFields({ ...b, title: b.title ?? "" }, kind);
  if ("error" in f) return NextResponse.json({ error: f.error }, { status: 400 });
  if (kind === "link" && !f.fields.url) return NextResponse.json({ error: "ลิงก์ต้องมี URL" }, { status: 400 });
  const steps = Array.isArray(b.steps) ? b.steps : [];
  const item = await prisma.pinItem.create({
    data: {
      kind,
      title: f.fields.title!,
      url: f.fields.url ?? null,
      body: f.fields.body ?? null,
      tags: f.fields.tags ?? [],
      pinned: f.fields.pinned ?? false,
      memberData: f.fields.memberData ?? false,
      boardId,
      ...by,
      ...(kind === "checklist" && steps.length
        ? {
            steps: {
              create: steps
                .map((s) => s as Record<string, unknown>)
                .filter((s) => String(s?.title ?? "").trim())
                .slice(0, 100)
                .map((s, i) => ({ position: i, title: String(s.title).trim().slice(0, 200), hint: s.hint ? String(s.hint).trim().slice(0, 500) : null })),
            },
          }
        : {}),
    },
  });
  return NextResponse.json(item, { status: 201 });
}
