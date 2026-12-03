import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { basicAuthEnabled, lineLoginEnabled } from "@/lib/authConfig";
import { isLineInAppBrowser, isMobileBrowser, liffUrl, safeNext } from "@/lib/lineLogin";

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, { text: string; tone: "info" | "warn" | "error" }> = {
  pending: {
    text: "ส่งคำขอเข้าใช้งานแล้ว — รอผู้ดูแลระบบอนุมัติ แล้วกดเข้าสู่ระบบอีกครั้ง",
    tone: "warn",
  },
  disabled: { text: "บัญชีนี้ถูกปิดการใช้งาน — ติดต่อผู้ดูแลระบบ", tone: "error" },
  error: { text: "เข้าสู่ระบบไม่สำเร็จ — ลองอีกครั้ง", tone: "error" },
  cancelled: { text: "ยกเลิกการเข้าสู่ระบบแล้ว", tone: "info" },
  "signed-out": { text: "ออกจากระบบแล้ว", tone: "info" },
  "not-configured": { text: "ยังไม่ได้ตั้งค่า LINE Login — ใช้บัญชีกลางไปก่อน", tone: "warn" },
};

const TONE = {
  info: "bg-slate-100 text-slate-700",
  warn: "bg-amber-50 text-amber-800 border border-amber-200",
  error: "bg-red-50 text-red-700 border border-red-200",
};

export default function LoginPage({ searchParams }: { searchParams: { status?: string; next?: string } }) {
  const message = searchParams.status ? MESSAGES[searchParams.status] : undefined;
  const next = safeNext(searchParams.next);
  const line = lineLoginEnabled();
  const basic = basicAuthEnabled();
  const loginHref = `/api/auth/line/login${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`;

  // Inside the LINE app the account is already known: go straight to LINE
  // Login, which signs in without asking. Not when there is something to
  // say (waiting for approval, an error, just signed out) — that would loop.
  const ua = headers().get("user-agent");
  const inLine = isLineInAppBrowser(ua);
  if (line && inLine && !searchParams.status) redirect(loginHref);
  const openInLine = line && !inLine && isMobileBrowser(ua) ? liffUrl() : null;

  return (
    <main className="min-h-[70vh] flex items-center justify-center">
      <div className="w-full max-w-sm bg-white rounded-xl shadow p-6 space-y-5">
        <div>
          <h1 className="text-xl font-bold">สหกรณ์ออมทรัพย์ครูหนองคาย จำกัด</h1>
          <p className="text-sm text-slate-500">แดชบอร์ดเจ้าหน้าที่ — เข้าสู่ระบบด้วยบัญชี LINE ของตัวเอง</p>
        </div>
        {message && <p className={`text-sm rounded-lg px-3 py-2 ${TONE[message.tone]}`}>{message.text}</p>}
        {openInLine && (
          <a
            href={openInLine}
            className="flex items-center justify-center gap-2 w-full rounded-lg bg-[#06C755] hover:bg-[#05b34c] text-white font-semibold py-2.5"
          >
            เปิดด้วยแอป LINE (ไม่ต้องใส่รหัส)
          </a>
        )}
        {line && (
          <a
            href={loginHref}
            className={`flex items-center justify-center gap-2 w-full rounded-lg font-semibold py-2.5 ${
              openInLine ? "border border-[#06C755] text-[#06A848] hover:bg-emerald-50" : "bg-[#06C755] hover:bg-[#05b34c] text-white"
            }`}
          >
            เข้าสู่ระบบด้วย LINE
          </a>
        )}
        {line && !inLine && isMobileBrowser(ua) && !openInLine && (
          <p className="text-xs text-slate-500">
            บนมือถือ: ส่งลิงก์หน้านี้ให้ตัวเองในแชท LINE แล้วแตะเปิดในแอป LINE — จะเข้าสู่ระบบได้ทันทีโดยไม่ต้องใส่รหัส
          </p>
        )}
        {basic && (
          <p className="text-xs text-slate-500 text-center">
            {line ? "ระหว่างเปลี่ยนระบบ ยังใช้" : "ใช้"}{" "}
            <a href="/?basic=1" className="underline hover:text-slate-700">
              บัญชีกลาง (รหัสร่วม)
            </a>{" "}
            ได้
          </p>
        )}
        <p className="text-xs text-slate-400">
          เข้าสู่ระบบครั้งแรก ระบบจะส่งคำขอให้ผู้ดูแลอนุมัติก่อนใช้งาน · ทุกการแก้ไขทะเบียนเลขบัญชี รายการหัก และหนี้ยกมา
          จะบันทึกชื่อผู้แก้ไว้
        </p>
      </div>
    </main>
  );
}
