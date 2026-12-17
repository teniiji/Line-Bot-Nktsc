// Who is looking at Pinora, whether they may open items marked มีข้อมูลสมาชิก
// (lib/pinoraFiles.ts canOpenMemberData), and the log of each opening.
// Server code only.

import { prisma } from "./prisma";
import { currentActor, type RequestActor } from "./actor";
import { canOpenMemberData, type PinViewer } from "./pinoraFiles";

export async function currentViewer(): Promise<{ actor: RequestActor | null; viewer: PinViewer | null; canOpen: boolean }> {
  const actor = await currentActor();
  if (!actor) return { actor, viewer: null, canOpen: false };
  let memberData = false;
  if (actor.kind === "staff" && actor.id) {
    const s = await prisma.staffUser.findUnique({ where: { id: actor.id }, select: { pinoraMemberData: true, status: true } });
    memberData = !!s && s.status === "active" && s.pinoraMemberData;
  }
  const viewer: PinViewer = { kind: actor.kind, role: actor.role, memberData };
  return { actor, viewer, canOpen: canOpenMemberData(viewer) };
}

export const LOCKED_ERROR = "รายการนี้มีข้อมูลสมาชิก — เปิดได้เฉพาะผู้ดูแลระบบและเจ้าหน้าที่ที่ได้รับสิทธิ์ (ตั้งในหน้าเจ้าหน้าที่)";

// One AuditLog row per opening of an item's link or file: who, when, which.
export async function logOpen(actor: RequestActor | null, item: { id: string; title: string; memberData: boolean }, what: "link" | "file") {
  try {
    await prisma.auditLog.create({
      data: {
        actorKind: actor?.kind ?? "unknown",
        actorId: actor?.id ?? null,
        actorName: actor?.name ?? "ไม่ทราบชื่อ",
        method: actor?.request?.split(" ")[0] ?? null,
        path: actor?.request?.split(" ").slice(1).join(" ") ?? null,
        model: "PinItem",
        action: what === "file" ? "openFile" : "openLink",
        recordId: item.id,
        after: { title: item.title, memberData: item.memberData },
      },
    });
  } catch (err) {
    console.error("[pinora] open log failed", err);
  }
}
