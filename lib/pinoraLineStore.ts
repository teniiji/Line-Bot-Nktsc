// A "pin …" message from LINE saved into Pinora, and the files and pictures
// it can pin (lib/pinoraLine.ts has the rules). Server code only; called
// from the LINE webhook.

import { Prisma } from "@prisma/client";
import type { webhook } from "@line/bot-sdk";
import type { Readable } from "stream";
import { prisma } from "./prisma";
import { lineClient, lineBlobClient } from "./lineClient";
import type { GroupRef } from "./lineGroups";
import {
  FILE_WINDOW_MS,
  PIN_USAGE,
  fileMeta,
  fileSavedReply,
  parsePinCommand,
  pinFromLine,
  pinIsForFile,
  pinSavedReply,
} from "./pinoraLine";
import { MAX_LINE_FILE, checkFileName, humanSize } from "./pinoraFiles";
import { storePinFile } from "./pinoraFileStore";

// Who said it, by their LINE name, as Pinora shows it ("สมชาย (LINE)").
async function senderName(groupId: string, userId: string | undefined): Promise<string> {
  if (!userId) return "LINE";
  try {
    const p = await lineClient.getGroupMemberProfile(groupId, userId);
    return `${p.displayName} (LINE)`;
  } catch {
    return "LINE";
  }
}

async function streamToBytes(stream: Readable, max: number): Promise<Uint8Array | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    size += (chunk as Buffer).length;
    if (size > max) return null;
    chunks.push(chunk as Buffer);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

const isPinoraGroup = async (groupId: string) => {
  const group = await prisma.lineGroup.findUnique({ where: { groupId }, select: { pinora: true, leftAt: true } });
  return !!group?.pinora && !group.leftAt;
};

// Handles the message when it belongs to Pinora — a pin command, or a file
// or picture posted in the Pinora group (noted silently, for a pin to come)
// — and says whether it did. Anything else is left alone, so the bot stays
// silent as it does in every group.
export async function handlePinMessage(event: webhook.Event, ref: GroupRef, origin: string): Promise<boolean> {
  if (ref.kind !== "group" || event.type !== "message") return false;
  const message = (event as webhook.MessageEvent).message;
  const userId = event.source?.userId;

  if (message.type === "file" || message.type === "image") {
    if (!(await isPinoraGroup(ref.id))) return false;
    const file = message as webhook.FileMessageContent;
    await prisma.pinLineFile.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } });
    await prisma.pinLineFile
      .create({
        data: {
          groupId: ref.id,
          userId: userId ?? null,
          messageId: message.id,
          kind: message.type,
          fileName: message.type === "file" ? file.fileName : null,
          fileSize: message.type === "file" ? file.fileSize : null,
        },
      })
      .catch((err) => {
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
      });
    return true;
  }

  if (message.type !== "text") return false;
  const text = message as webhook.TextMessageContent;
  const rest = parsePinCommand(text.text);
  if (rest === null) return false;
  if (!(await isPinoraGroup(ref.id))) return false;

  // LINE retries a delivery that was slow to answer: the same event must not
  // make a second item.
  try {
    await prisma.processedLineEvent.create({ data: { eventId: event.webhookEventId } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return true;
    throw err;
  }

  const replyToken = (event as webhook.MessageEvent).replyToken;
  const reply = async (body: string) => {
    if (!replyToken) return;
    try {
      await lineClient.replyMessage({ replyToken, messages: [{ type: "text", text: body }] });
    } catch (err) {
      console.error("[pinora/line] reply failed:", err);
    }
  };

  const boards = await prisma.pinBoard.findMany({ select: { id: true, name: true }, orderBy: { position: "asc" } });
  const by = await senderName(ref.id, userId);

  // The file this pin is for: the one it answers, else the sender's latest
  // here in the last ten minutes — unless the pin carries a link of its own.
  const quoted = text.quotedMessageId
    ? await prisma.pinLineFile.findUnique({ where: { messageId: text.quotedMessageId } })
    : null;
  const recent =
    !quoted && pinIsForFile(rest) && userId
      ? await prisma.pinLineFile.findFirst({
          where: { groupId: ref.id, userId, createdAt: { gte: new Date(Date.now() - FILE_WINDOW_MS) } },
          orderBy: { createdAt: "desc" },
        })
      : null;
  const pending = quoted ?? recent;

  if (pending) {
    const name = pending.fileName ?? `รูปจาก LINE ${new Date().toISOString().slice(0, 10)}.jpg`;
    // A spreadsheet is refused by its name, before a byte of it is fetched.
    const byName = checkFileName(name);
    if (!byName.ok) {
      await prisma.pinLineFile.delete({ where: { id: pending.id } }).catch(() => undefined);
      await reply(`เก็บไฟล์ "${name}" ไม่ได้\n${byName.error}`);
      return true;
    }
    if ((pending.fileSize ?? 0) > MAX_LINE_FILE) {
      await reply(`ไฟล์ใหญ่เกิน ${humanSize(MAX_LINE_FILE)} — เก็บเป็นลิงก์แทน`);
      return true;
    }
    const meta = fileMeta(rest, boards);
    let result: Awaited<ReturnType<typeof storePinFile>>;
    try {
      const bytes = await streamToBytes((await lineBlobClient.getMessageContent(pending.messageId)) as unknown as Readable, MAX_LINE_FILE);
      result = bytes
        ? await storePinFile({ bytes, name, max: MAX_LINE_FILE, title: meta.title, boardId: meta.boardId, tags: meta.tags, createdByName: by })
        : { ok: false, error: `ไฟล์ใหญ่เกิน ${humanSize(MAX_LINE_FILE)} — เก็บเป็นลิงก์แทน` };
    } catch (err) {
      console.error("[pinora/line] file fetch failed:", err);
      result = { ok: false, error: "ดึงไฟล์จาก LINE ไม่ได้ (ไฟล์อาจหมดอายุ) — ส่งไฟล์ใหม่แล้วตอบกลับด้วย pin อีกครั้ง" };
    }
    await prisma.pinLineFile.delete({ where: { id: pending.id } }).catch(() => undefined);
    if (!result.ok) {
      await reply(`เก็บไฟล์ "${name}" ไม่ได้\n${result.error}`);
      return true;
    }
    console.log(`[pinora/line] saved file ${result.id} from group ${ref.id}`);
    await reply(fileSavedReply({ title: result.title, size: pending.fileSize, boardName: meta.boardName, tags: meta.tags }, `${origin}/?tab=pinora&pin=${result.id}`));
    return true;
  }

  const pin = pinFromLine(rest, boards);
  if (!pin) {
    await reply(PIN_USAGE);
    return true;
  }
  const item = await prisma.pinItem.create({
    data: { kind: pin.kind, title: pin.title, url: pin.url, body: pin.body, tags: pin.tags, boardId: pin.boardId, createdByName: by },
  });
  console.log(`[pinora/line] saved ${item.id} from group ${ref.id}`);
  await reply(pinSavedReply(pin, `${origin}/?tab=pinora&pin=${item.id}`));
  return true;
}
