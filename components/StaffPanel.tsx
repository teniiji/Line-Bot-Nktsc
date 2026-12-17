"use client";

import { useCallback, useEffect, useState } from "react";

// เจ้าหน้าที่: everyone who has signed in with LINE. An admin approves the
// ones waiting, disables those who should no longer get in, and names other
// admins. A change takes effect at the member's next sign-in.

interface Staff {
  id: string;
  displayName: string;
  pictureUrl: string | null;
  role: "staff" | "admin";
  status: "pending" | "active" | "disabled";
  pinoraMemberData: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

const STATUS: Record<Staff["status"], { label: string; cls: string }> = {
  pending: { label: "รออนุมัติ", cls: "bg-amber-100 text-amber-800" },
  active: { label: "ใช้งานได้", cls: "bg-emerald-100 text-emerald-800" },
  disabled: { label: "ปิดการใช้งาน", cls: "bg-slate-200 text-slate-600" },
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" }) : "—";

export default function StaffPanel() {
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [me, setMe] = useState<{ lineLogin: boolean; basicAuth: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/staff");
    if (res.status === 403) return setForbidden(true);
    setStaff((await res.json()).data ?? []);
  }, []);
  useEffect(() => {
    load();
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then(setMe)
      .catch(() => {});
  }, [load]);

  const change = async (s: Staff, body: Partial<Pick<Staff, "status" | "role" | "pinoraMemberData">>) => {
    setBusy(s.id);
    setError(null);
    try {
      const res = await fetch(`/api/staff/${s.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "บันทึกไม่สำเร็จ");
      await load();
    } finally {
      setBusy(null);
    }
  };

  const button = "text-xs px-2 py-1 rounded border disabled:opacity-40";

  return (
    <div className="bg-white rounded-lg shadow">
      <div className="px-4 py-3 border-b border-slate-100">
        <h2 className="font-semibold">เจ้าหน้าที่ที่เข้าสู่ระบบด้วย LINE</h2>
        <p className="text-xs text-slate-500 mt-1">
          เจ้าหน้าที่กด &quot;เข้าสู่ระบบด้วย LINE&quot; ครั้งแรก จะขึ้นที่นี่เป็น &quot;รออนุมัติ&quot; — กดอนุมัติแล้วให้เขาเข้าสู่ระบบอีกครั้ง
          · การเปลี่ยนสิทธิ์มีผลเมื่อเข้าสู่ระบบครั้งถัดไป (ไม่เกิน 12 ชั่วโมง)
        </p>
        {me && !me.lineLogin && (
          <p className="text-xs text-amber-700 mt-1">
            ยังไม่ได้ตั้งค่า LINE Login (LINE_LOGIN_CHANNEL_ID, LINE_LOGIN_CHANNEL_SECRET, SESSION_SECRET) — เจ้าหน้าที่จึงยังเข้าสู่ระบบด้วย LINE ไม่ได้
          </p>
        )}
        {me?.lineLogin && me.basicAuth && (
          <p className="text-xs text-amber-700 mt-1">
            บัญชีกลาง (รหัสร่วม) ยังเปิดอยู่ — อนุมัติเจ้าหน้าที่ทุกคนและผู้ดูแลอย่างน้อย 1 คน แล้วตั้ง DASHBOARD_BASIC_AUTH=off
          </p>
        )}
      </div>
      {error && <p className="text-sm text-red-700 bg-red-50 px-4 py-2">{error}</p>}
      {forbidden ? (
        <p className="px-4 py-6 text-sm text-slate-500">เฉพาะผู้ดูแลระบบที่จัดการรายชื่อเจ้าหน้าที่ได้</p>
      ) : !staff ? (
        <p className="px-4 py-6 text-sm text-slate-500">กำลังโหลด…</p>
      ) : staff.length === 0 ? (
        <p className="px-4 py-6 text-sm text-slate-500">ยังไม่มีใครเข้าสู่ระบบด้วย LINE</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500 text-left">
              <tr>
                <th className="px-4 py-2 font-semibold">ชื่อ LINE</th>
                <th className="px-4 py-2 font-semibold">สถานะ</th>
                <th className="px-4 py-2 font-semibold">สิทธิ์</th>
                <th className="px-4 py-2 font-semibold">เข้าสู่ระบบล่าสุด</th>
                <th className="px-4 py-2 font-semibold">อนุมัติโดย</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {staff.map((s) => (
                <tr key={s.id} className="border-t border-slate-100">
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-2">
                      {s.pictureUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={s.pictureUrl} alt="" className="w-7 h-7 rounded-full" referrerPolicy="no-referrer" />
                      )}
                      {s.displayName}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
                  </td>
                  <td className="px-4 py-2">
                    {s.role === "admin" ? "ผู้ดูแลระบบ" : "เจ้าหน้าที่"}
                    {s.role === "admin" ? (
                      <span className="block text-xs text-slate-500">เปิดข้อมูลสมาชิกใน Pinora ได้</span>
                    ) : (
                      <label className="flex items-center gap-1.5 text-xs text-slate-600 mt-1">
                        <input
                          type="checkbox"
                          checked={s.pinoraMemberData}
                          disabled={busy === s.id}
                          onChange={(e) => change(s, { pinoraMemberData: e.target.checked })}
                        />
                        เปิดข้อมูลสมาชิกใน Pinora
                      </label>
                    )}
                  </td>
                  <td className="px-4 py-2 text-slate-500 whitespace-nowrap">{when(s.lastLoginAt)}</td>
                  <td className="px-4 py-2 text-slate-500">
                    {s.approvedBy ? `${s.approvedBy} · ${when(s.approvedAt)}` : "—"}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap text-right space-x-1">
                    {s.status !== "active" && (
                      <button
                        type="button"
                        disabled={busy === s.id}
                        onClick={() => change(s, { status: "active" })}
                        className={`${button} border-emerald-300 text-emerald-700 hover:bg-emerald-50`}
                      >
                        {s.status === "pending" ? "อนุมัติ" : "เปิดใช้งาน"}
                      </button>
                    )}
                    {s.status === "active" && (
                      <button
                        type="button"
                        disabled={busy === s.id}
                        onClick={() => change(s, { role: s.role === "admin" ? "staff" : "admin" })}
                        className={`${button} border-slate-300 hover:bg-slate-50`}
                      >
                        {s.role === "admin" ? "ถอดผู้ดูแล" : "ตั้งเป็นผู้ดูแล"}
                      </button>
                    )}
                    {s.status !== "disabled" && (
                      <button
                        type="button"
                        disabled={busy === s.id}
                        onClick={() => change(s, { status: "disabled" })}
                        className={`${button} border-red-200 text-red-700 hover:bg-red-50`}
                      >
                        {s.status === "pending" ? "ไม่อนุมัติ" : "ปิดการใช้งาน"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
