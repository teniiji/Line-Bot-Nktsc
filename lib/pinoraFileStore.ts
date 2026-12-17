// Keeping a Pinora file: checked (lib/pinoraFiles.ts), put in the private
// Blob store, and a card made for it. Server code only.

import { put } from "@vercel/blob";
import { prisma } from "./prisma";
import { checkFile, storageName } from "./pinoraFiles";

export async function storePinFile(input: {
  bytes: Uint8Array;
  name: string;
  max: number;
  title?: string | null;
  boardId?: string | null;
  tags?: string[];
  memberData?: boolean;
  createdById?: string | null;
  createdByName?: string | null;
}): Promise<{ ok: true; id: string; title: string } | { ok: false; error: string }> {
  const check = checkFile(input.name, input.bytes, input.max);
  if (!check.ok) return check;
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { ok: false, error: "ยังไม่ได้ตั้งที่เก็บไฟล์ (BLOB_READ_WRITE_TOKEN)" };
  const safe = storageName(input.name);
  const key = `pinora/${Date.now()}-${Math.random().toString(36).slice(2, 8)}/${safe}`;
  await put(key, Buffer.from(input.bytes), { access: "private", contentType: check.contentType, addRandomSuffix: false });
  const title = (input.title?.trim() || input.name.replace(/\.[^.]*$/, "")).slice(0, 200);
  const item = await prisma.pinItem.create({
    data: {
      kind: "file",
      title,
      tags: input.tags ?? [],
      boardId: input.boardId ?? null,
      memberData: input.memberData ?? false,
      fileKey: key,
      fileName: input.name.slice(0, 200),
      fileSize: input.bytes.length,
      fileType: check.contentType,
      createdById: input.createdById ?? null,
      createdByName: input.createdByName ?? null,
    },
  });
  return { ok: true, id: item.id, title };
}
