// A "pin …" message from LINE saved into Pinora (lib/pinoraLine.ts has the
// rules). Server code only; called from the LINE webhook.

import { Prisma } from "@prisma/client";
import type { webhook } from "@line/bot-sdk";
import { prisma } from "./prisma";
import { lineClient } from "./lineClient";
import type { GroupRef } from "./lineGroups";
import { PIN_USAGE, parsePinCommand, pinFromLine, pinSavedReply } from "./pinoraLine";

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

// Handles the message when it is a pin command in the Pinora group, and says
// whether it did. Anything else — another group, another message, a file —
// is left alone, so the bot stays silent as it does in every group.
export async function handlePinMessage(event: webhook.Event, ref: GroupRef, origin: string): Promise<boolean> {
  if (ref.kind !== "group" || event.type !== "message") return false;
  const message = (event as webhook.MessageEvent).message;
  if (message.type !== "text") return false;
  const rest = parsePinCommand((message as webhook.TextMessageContent).text);
  if (rest === null) return false;

  const group = await prisma.lineGroup.findUnique({ where: { groupId: ref.id }, select: { pinora: true, leftAt: true } });
  if (!group?.pinora || group.leftAt) return false;

  // LINE retries a delivery that was slow to answer: the same event must not
  // make a second item.
  try {
    await prisma.processedLineEvent.create({ data: { eventId: event.webhookEventId } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return true;
    throw err;
  }

  const replyToken = (event as webhook.MessageEvent).replyToken;
  const reply = async (text: string) => {
    if (!replyToken) return;
    try {
      await lineClient.replyMessage({ replyToken, messages: [{ type: "text", text }] });
    } catch (err) {
      console.error("[pinora/line] reply failed:", err);
    }
  };

  const boards = await prisma.pinBoard.findMany({ select: { id: true, name: true }, orderBy: { position: "asc" } });
  const pin = pinFromLine(rest, boards);
  if (!pin) {
    await reply(PIN_USAGE);
    return true;
  }
  const item = await prisma.pinItem.create({
    data: {
      kind: pin.kind,
      title: pin.title,
      url: pin.url,
      body: pin.body,
      tags: pin.tags,
      boardId: pin.boardId,
      createdByName: await senderName(ref.id, event.source?.userId),
    },
  });
  console.log(`[pinora/line] saved ${item.id} from group ${ref.id}`);
  await reply(pinSavedReply(pin, `${origin}/?tab=pinora&pin=${item.id}`));
  return true;
}
