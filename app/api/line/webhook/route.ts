import { NextRequest, NextResponse } from "next/server";
import { validateSignature, webhook } from "@line/bot-sdk";
import type Anthropic from "@anthropic-ai/sdk";
import { createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { put } from "@vercel/blob";
import { lineClient, lineBlobClient } from "@/lib/lineClient";
import { runFinanceAgent } from "@/lib/financeAgent";
import {
  PENDING_TRANSACTION_EXPIRY_MS,
  PENDING_TRANSACTION_RETENTION_MS,
  loadLastReplyKind,
  pruneQuotableMessages,
  recordReply,
  rememberMessage,
  rememberSentMessages,
} from "@/lib/agent/state";
import { alwaysSilent, repeatsLastReply, type ReplyKind } from "@/lib/replyKind";
import { ensureLineUser } from "@/lib/lineUsers";
import {
  GROUP_JOIN_NOTICE,
  GroupRef,
  groupRefOf,
  recordGroupLeft,
  recordGroupSeen,
} from "@/lib/lineGroups";
import { prisma } from "@/lib/prisma";
import { conversationKeyOf, groupBySource } from "@/lib/eventOrdering";
import { withConversationLock } from "@/lib/conversationLock";
import { isFeatureEnabled, MESSAGING_ENABLED } from "@/lib/featureFlags";
import { claimHandoff, sendDueHandoffReminders } from "@/lib/agent/handoffs";
import { parseClaimPostback } from "@/lib/staffHandoff";
import { handlePinMessage } from "@/lib/pinoraLineStore";

export const runtime = "nodejs";
export const maxDuration = 60;

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

type UserContentResult = {
  content: Anthropic.MessageParam["content"];
  slipImageUrlPromise: Promise<string | null>;
  slipImageHash: string | null;
  slipIsPdf: boolean;
};

// Shared by both the image and PDF branches below — only the media type,
// blob pathname extension, and Anthropic content-block shape differ.
async function buildAttachmentContent(
  fileId: string,
  lineUserId: string,
  origin: string,
  isPdf: boolean
): Promise<UserContentResult> {
  const stream = await lineBlobClient.getMessageContent(fileId);
  const buffer = await streamToBuffer(stream);
  // Deterministic identity for the exact file bytes — resending the same
  // photo/PDF (e.g. re-testing, or a member accidentally forwarding a slip
  // twice) always hashes identically, unlike the reference number the
  // vision model reads off it, which isn't guaranteed consistent between
  // two separate OCR passes over two separate uploads of the same slip.
  const slipImageHash = createHash("sha256").update(buffer).digest("hex");

  // Back up every attachment to Blob storage regardless of what the agent
  // decides to do with it — a failed upload shouldn't block logging.
  // Deliberately not awaited here: the upload has no dependency on the
  // Claude call below, so kicking it off and handing back the in-flight
  // promise lets the two network calls run concurrently instead of the
  // model call waiting for the upload to finish first. Skipped entirely
  // (not attempted-and-caught) when the token isn't configured, so we
  // don't throw a full stack trace on every message in that setup.
  // Vercel Blob dashboards no longer offer public-access stores, only
  // "private" (auth-required-to-read) ones — upload with access: "private"
  // and hand back our own proxy URL (app/api/blob/[...path]/route.ts,
  // excluded from Basic Auth) instead of blob.url, since LINE can't send
  // credentials to fetch a private blob directly.
  const extension = isPdf ? "pdf" : "jpg";
  const mediaType = isPdf ? "application/pdf" : "image/jpeg";
  const pathname = `slips/${lineUserId}/${Date.now()}-${fileId}.${extension}`;
  const slipImageUrlPromise = process.env.BLOB_READ_WRITE_TOKEN
    ? put(pathname, buffer, {
        access: "private",
        contentType: mediaType,
      })
        .then(() => `${origin}/api/blob/${pathname}`)
        .catch((err) => {
          console.error("[line/webhook] blob upload error:", err);
          return null;
        })
    : Promise.resolve(null);

  const promptText = isPdf
    ? "นี่คือไฟล์ PDF ที่ผู้ใช้ส่งมา ถ้าเป็นสลิปการโอนเงินให้อ่านยอดเงินและบันทึกเป็นรายการ"
    : "นี่คือรูปที่ผู้ใช้ส่งมา ถ้าเป็นสลิปการโอนเงินให้อ่านยอดเงินและบันทึกเป็นรายการ";
  const content: Anthropic.MessageParam["content"] = isPdf
    ? [
        {
          type: "document",
          source: {
            type: "base64",
            media_type: "application/pdf",
            data: buffer.toString("base64"),
          },
        },
        { type: "text", text: promptText },
      ]
    : [
        {
          type: "image",
          source: {
            type: "base64",
            media_type: "image/jpeg",
            data: buffer.toString("base64"),
          },
        },
        { type: "text", text: promptText },
      ];

  return { content, slipImageUrlPromise, slipImageHash, slipIsPdf: isPdf };
}

async function buildUserContent(
  message: webhook.MessageContent,
  lineUserId: string,
  origin: string
): Promise<UserContentResult> {
  if (message.type === "text") {
    return {
      content: (message as webhook.TextMessageContent).text,
      slipImageUrlPromise: Promise.resolve(null),
      slipImageHash: null,
      slipIsPdf: false,
    };
  }

  if (message.type === "file") {
    const file = message as webhook.FileMessageContent;
    return buildAttachmentContent(file.id, lineUserId, origin, true);
  }

  const image = message as webhook.ImageMessageContent;
  return buildAttachmentContent(image.id, lineUserId, origin, false);
}

// Everything the bot receives from a group chat. It stays silent in groups —
// it answers one-to-one only, which is what keeps a member's financial
// questions out of a room full of their colleagues — so the whole job here is
// bookkeeping: knowing which chats the bot is in, so staff can point a unit's
// or a department's notifications at one. The one exception is the staff
// group chosen for Pinora, where a message starting "pin" is saved and
// answered (lib/pinoraLine.ts).
async function handleGroupEvent(event: webhook.Event, ref: GroupRef, origin: string): Promise<void> {
  // Logged unconditionally, unlike LOG_EVENT_SOURCES, because the bot is
  // deliberately silent in groups: without a line here there is no way at all
  // to tell "LINE never delivered the event" from "it arrived and the write
  // failed", and those need opposite fixes. A group id is not a member's
  // personal data, so this costs nothing to keep on.
  console.log(
    `[line/webhook] group event: type=${event.type} kind=${ref.kind} id=${ref.id}`
  );

  if (event.type === "leave") {
    await recordGroupLeft(ref);
    return;
  }

  const joined = event.type === "join";
  try {
    await recordGroupSeen(ref, joined);
  } catch (err) {
    // Named rather than left to the generic handler, so the logs say which
    // half of the path broke.
    console.error(`[line/webhook] could not record group ${ref.id}:`, err);
    return;
  }
  console.log(`[line/webhook] group recorded: ${ref.id}`);

  try {
    if (await handlePinMessage(event, ref, origin)) return;
  } catch (err) {
    console.error(`[line/webhook] pinora pin from ${ref.id} failed:`, err);
  }

  // Said once, on being added — see GROUP_JOIN_NOTICE for why it earns its
  // place: without it people reasonably expect the bot to answer them here.
  if (joined && "replyToken" in event && event.replyToken) {
    try {
      await lineClient.replyMessage({
        replyToken: event.replyToken,
        messages: [{ type: "text", text: GROUP_JOIN_NOTICE }],
      });
    } catch (err) {
      console.error("[line/webhook] group join notice failed:", err);
    }
  }
}

// An officer tapping รับเรื่องนี้ on a staff-handoff notice — in a group or
// one-to-one. Answered in the same chat, so the group sees who took it.
async function handlePostback(event: webhook.PostbackEvent): Promise<void> {
  const id = parseClaimPostback(event.postback?.data);
  if (!id || !event.replyToken || !event.source) return;
  const source = event.source;
  const userId = source.userId ?? null;
  const groupId = source.type === "group" ? (source as webhook.GroupSource).groupId : null;
  const chatId =
    groupId ?? (source.type === "room" ? (source as webhook.RoomSource).roomId : userId) ?? "";
  let text: string;
  try {
    text = await claimHandoff(id, { userId, groupId, chatId });
  } catch (err) {
    console.error("[line/webhook] handoff claim failed:", err);
    text = "บันทึกการรับเรื่องไม่สำเร็จ ลองกดใหม่อีกครั้ง";
  }
  try {
    await lineClient.replyMessage({ replyToken: event.replyToken, messages: [{ type: "text", text }] });
  } catch (err) {
    console.error("[line/webhook] handoff claim reply failed:", err);
  }
}

async function handleEvent(event: webhook.Event, origin: string): Promise<void> {
  // A tap on a notice's button, from wherever the notice went (a group
  // included) — before the group check, which would only record the group.
  if (event.type === "postback") {
    await handlePostback(event as webhook.PostbackEvent);
    return;
  }

  // Checked first: a group event must never reach the agent, and it carries
  // the only thing that makes forwarding to a group possible at all.
  const groupRef = groupRefOf(event.source);
  if (groupRef) {
    await handleGroupEvent(event, groupRef, origin);
    return;
  }

  if (
    event.type !== "message" ||
    (event.message.type !== "text" &&
      event.message.type !== "image" &&
      event.message.type !== "file") ||
    !event.replyToken ||
    event.source?.type !== "user" ||
    !event.source.userId
  ) {
    return;
  }

  // LINE retries webhook deliveries that don't get a timely 200 (e.g. a
  // slow slip-image request that runs close to maxDuration). Record the
  // event ID first so a retried delivery for the same event is a no-op
  // instead of re-running the agent and creating a duplicate expense.
  try {
    await prisma.processedLineEvent.create({
      data: { eventId: event.webhookEventId },
    });
  } catch (err) {
    // P2002 (unique constraint) means this event was already processed —
    // a genuine, expected duplicate delivery, nothing to log. Anything
    // else (e.g. the database being unreachable) is a real failure that
    // would otherwise silently drop the message with no reply and no log.
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) {
      console.error("[line/webhook] dedupe check failed:", err);
    }
    return;
  }

  // These rows only guard against LINE's retry window (minutes), so they're
  // useless once a day old and would otherwise grow forever. Prune opportunistically
  // on ~1% of events (fire-and-forget, never blocks handling) instead of
  // needing a separate scheduled job.
  if (Math.random() < 0.01) {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    prisma.processedLineEvent
      .deleteMany({ where: { createdAt: { lt: cutoff } } })
      .catch((err) => console.error("[line/webhook] processed-event prune failed:", err));

    // Conversation locks release themselves in a finally, so a row only
    // outlives its handler when the process died holding it. Rare, but
    // nothing else would ever delete it unless that same member messaged
    // again, so it is swept here with everything else.
    prisma.conversationLock
      .deleteMany({ where: { expiresAt: { lt: new Date() } } })
      .catch((err) => console.error("[line/webhook] conversation-lock prune failed:", err));

    // The chat lines kept so a quoted message can be read back. Nothing else
    // ever deletes them, and a fortnight is as far back as one is read.
    pruneQuotableMessages();
  }

  // In-flight member-number lookups hold a typed national ID, and
  // loadPendingLookup's lazy expiry only deletes an expired row when that
  // same member messages again — a lookup abandoned by someone who never
  // returns would otherwise keep their national ID stored indefinitely.
  // Prune every expired row on every event instead (fire-and-forget, never
  // blocks handling): the table only ever holds the handful of lookups
  // currently in progress, so this is a near-free delete.
  const lookupCutoff = new Date(Date.now() - PENDING_TRANSACTION_EXPIRY_MS);
  prisma.pendingMemberLookup
    .deleteMany({ where: { createdAt: { lt: lookupCutoff } } })
    .catch((err) => console.error("[line/webhook] pending-lookup prune failed:", err));

  // Same "only cleaned up if that member happens to come back" problem for
  // unfinished transactions, but on a much longer clock: these stay visible
  // in the dashboard's "รายการค้าง" panel well past the bot's own expiry so
  // staff can follow up on a member who sent a slip and never finished (see
  // PENDING_TRANSACTION_RETENTION_MS), and only the genuinely ancient ones
  // are cleared here. Opportunistic like the processed-event prune above —
  // this table grows slowly, so it doesn't need to run on every event.
  if (Math.random() < 0.01) {
    const pendingCutoff = new Date(Date.now() - PENDING_TRANSACTION_RETENTION_MS);
    prisma.pendingTransaction
      .deleteMany({ where: { createdAt: { lt: pendingCutoff } } })
      .catch((err) => console.error("[line/webhook] pending-transaction prune failed:", err));
  }

  const lineUserId = event.source.userId;

  // Staff-set per-member pause (dashboard > สมาชิก LINE) — for when staff
  // are handling this specific member's conversation manually in
  // chat.line.biz and don't want the bot replying at all, not even a
  // maintenance-mode apology (that would talk over what staff are typing).
  // Checked before the global maintenance-mode switch since it's more
  // specific to this one conversation.
  const pausedUser = await prisma.lineUser.findUnique({
    where: { id: lineUserId },
    select: { botPaused: true },
  });
  if (pausedUser?.botPaused) {
    console.log(`[line/webhook] skipping reply — bot paused for this member`);
    return;
  }

  // Staff-toggleable (dashboard > ตั้งค่าระบบ) — checked before any other
  // work so a scheduled window doesn't burn a Claude call or write any
  // pending state. Deliberately still runs the dedup/prune steps above it
  // so a retried delivery during the pause doesn't double-reply once
  // messaging is re-enabled. Silent by design (no apology text) — this
  // switch means staff are answering every member directly in chat.line.biz
  // for the time being, so an automated reply would just talk over them.
  if (!(await isFeatureEnabled(MESSAGING_ENABLED))) {
    console.log("[line/webhook] skipping reply — messaging paused for all members");
    return;
  }

  // LINE's "file" message type covers any generic file upload (PDF, Word,
  // Excel, ...). Only PDFs are supported as slips/documents — anything else
  // gets a direct, friendly reply instead of being silently dropped or
  // burning a Claude call on a file type it can't read.
  if (event.message.type === "file") {
    const fileName = (event.message as webhook.FileMessageContent).fileName ?? "";
    if (!fileName.toLowerCase().endsWith(".pdf")) {
      try {
        await lineClient.replyMessage({
          replyToken: event.replyToken,
          messages: [
            {
              type: "text",
              text: "ขอโทษค่ะ ตอนนี้บอทรองรับเฉพาะไฟล์รูปภาพหรือ PDF เท่านั้นค่ะ ลองส่งเป็นรูปภาพหรือไฟล์ PDF แทนนะคะ",
            },
          ],
        });
      } catch (err) {
        console.error("[line/webhook] LINE reply error:", err);
      }
      return;
    }
  }

  // What the member tapped ตอบกลับ on, if anything. LINE sends only the
  // quoted message's id — the text is looked up from what the bot kept of
  // this conversation (lib/quotedMessage.ts). Text messages are the only
  // ones the bot handles that can carry a quote.
  const incomingText =
    event.message.type === "text" ? (event.message as webhook.TextMessageContent) : null;
  const quotedMessageId = incomingText?.quotedMessageId ?? null;

  // Kept before the reply is even attempted, so it is there to be quoted
  // later whatever happens to this turn — including the turns the bot
  // deliberately stays silent on. Best-effort inside; never blocks.
  if (incomingText) {
    rememberMessage(event.message.id, lineUserId, incomingText.text, false);
  } else if (event.message.type === "image" || event.message.type === "file") {
    // A slip or document has no text, but the บทสนทนาบอท page needs to show
    // that one arrived before the bot's reply about it.
    rememberMessage(
      event.message.id,
      lineUserId,
      event.message.type === "image" ? "📷 [ส่งรูปภาพ]" : "📄 [ส่งไฟล์ PDF]",
      false
    );
  }

  let replyText: string;
  let quickReplies: string[] = [];
  let replyKind: ReplyKind = null;
  let holdingReply: string | null = null;
  try {
    // Independent of building the message content — run concurrently
    // instead of adding its (usually skipped, but occasionally a real LINE
    // API call) latency in front of the agent call.
    const [{ content: userContent, slipImageUrlPromise, slipImageHash, slipIsPdf }] =
      await Promise.all([
        buildUserContent(event.message, lineUserId, origin),
        ensureLineUser(lineUserId),
      ]);
    const result = await runFinanceAgent(
      userContent,
      lineUserId,
      slipImageUrlPromise,
      slipImageHash,
      slipIsPdf,
      quotedMessageId
    );
    replyText = result.text;
    quickReplies = result.quickReplies;
    replyKind = result.replyKind;
    holdingReply = result.holdingReply;
  } catch (err) {
    console.error("[line/webhook] finance agent error:", err);
    replyText = "ขอโทษค่ะ เกิดข้อผิดพลาด ลองใหม่อีกครั้งนะคะ";
  }

  // Some replies have nothing to add the second time. A member sending an
  // album gets one event per photo, each its own run of the agent, and the
  // question "what would you like help with?" cannot be answered by the next
  // photo in the same album — asking it four more times in four different
  // wordings is what the member actually saw. See lib/replyKind.ts.
  //
  // Not recorded either: the window stays anchored to the message the member
  // is really looking at, rather than being pushed forward by replies that
  // were never sent.
  // A reply the bot decided not to make at all: the member asked something
  // only the cooperative can answer, and staff read this chat. See
  // lib/replyKind.ts for the ten-line non-answer that made this worth having.
  if (alwaysSilent(replyKind)) {
    // Out of office hours a member left to staff is told it was received —
    // a fixed line, never the model's (lib/staffHandoff.ts).
    if (!holdingReply) {
      console.log(`[line/webhook] leaving this one to staff (${replyKind})`);
      return;
    }
    replyText = holdingReply;
    quickReplies = [];
  } else if (replyKind !== null) {
    const previous = await loadLastReplyKind(lineUserId).catch((err) => {
      // Never a reason to withhold a reply — not knowing what was said last
      // means sending this one, which is the behaviour that existed before.
      console.error("[line/webhook] could not read the last reply kind:", err);
      return null;
    });
    if (repeatsLastReply(previous, replyKind, new Date())) {
      console.log(`[line/webhook] staying silent — already said (${replyKind})`);
      return;
    }
  }

  // Attach tappable buttons for pick-one prompts (category, loan type) so
  // the member selects instead of typing — the tapped value is exact, and
  // it's far easier for less tech-savvy users. LINE caps the button label
  // at 20 chars but the sent text at 300, so long category names still
  // send in full while showing a truncated label.
  const quickReply =
    quickReplies.length > 0
      ? {
          items: quickReplies.slice(0, 13).map((value) => ({
            type: "action" as const,
            action: {
              type: "message" as const,
              label: value.length > 20 ? value.slice(0, 20) : value,
              text: value,
            },
          })),
        }
      : undefined;

  try {
    const sent = await lineClient.replyMessage({
      replyToken: event.replyToken,
      messages: [{ type: "text", text: replyText, ...(quickReply ? { quickReply } : {}) }],
    });
    // Only once it has actually gone out: a reply the member never received
    // must not be quoted back to the model as one they are looking at.
    await recordReply(lineUserId, replyText, replyKind);
    // And under the ids LINE just assigned it, so that if the member taps
    // ตอบกลับ on this very message the bot can read back what it asked.
    await rememberSentMessages(
      (sent?.sentMessages ?? []).map((message) => message.id),
      lineUserId,
      replyText
    );
  } catch (err) {
    console.error("[line/webhook] LINE reply error:", err);
  }
}

export async function POST(request: NextRequest) {
  const channelSecret = process.env.LINE_CHANNEL_SECRET ?? "";
  const signature = request.headers.get("x-line-signature") ?? "";
  const rawBody = await request.text();

  if (!channelSecret || !validateSignature(rawBody, channelSecret, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let body: webhook.CallbackRequest;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const events = body.events ?? [];
  const origin = request.nextUrl.origin;

  // Opt-in helper for reading off a LINE user/group ID (e.g. when setting
  // up LINE_FORWARD_LOAN_ID / LINE_FORWARD_GENERAL_ID for a staff member):
  // set LOG_EVENT_SOURCES=1, have that person message the bot, read the id
  // from the logs, then unset it. Off by default so member user IDs aren't
  // logged in normal operation.
  if (process.env.LOG_EVENT_SOURCES === "1") {
    console.log("[line/webhook] event sources:", JSON.stringify(events.map((e) => e.source)));
  }

  // Two events from the same member must not run at once: both read that
  // member's pending transaction, both decide, both write, and the member
  // gets two replies contradicting each other. Different members share
  // nothing, so those still run in parallel.
  //
  // Grouping only orders what arrived together; withConversationLock covers
  // the same member's events arriving in separate deliveries, which is the
  // wider window of the two.
  //
  // Still never lets a single failure block the 200 response — LINE retries
  // the whole delivery on a non-2xx, re-triggering already-handled messages.
  await Promise.all([
    // Staff-handoff notices nobody has claimed are sent again from here —
    // there is no scheduler, and it runs alongside the events, not before.
    sendDueHandoffReminders().catch((err) =>
      console.error("[line/webhook] handoff reminders failed:", err)
    ),
    ...groupBySource(events, (event) => event.source).map(async (run) => {
      const key = conversationKeyOf(run[0]?.source);
      const handleRun = async () => {
        for (const event of run) {
          await handleEvent(event, origin).catch((err) =>
            console.error("[line/webhook] unhandled event error:", err)
          );
        }
      };
      // No identifiable source means nothing to serialise against.
      return key === null ? handleRun() : withConversationLock(key, handleRun);
    }),
  ]);

  return NextResponse.json({ status: "ok" });
}
