"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { ACCESS_LABEL, ACCESS_LEVELS, PERMISSION_TABS, tabLevel, type AccessLevel, type Permissions } from "@/lib/permissions";

// เจ้าหน้าที่: everyone who has signed in with LINE. An admin approves the
// ones waiting, disables those who should no longer get in, and names other
// admins, and sets which tabs each member of staff may see or edit
// (lib/permissions.ts). A change takes effect at the member's next sign-in.

interface Staff {
  id: string;
  displayName: string;
  pictureUrl: string | null;
  role: "staff" | "admin";
  status: "pending" | "active" | "disabled";
  pinoraMemberData: boolean;
  // The tabs they may see or edit; null: every tab, editable.
  permissions: Permissions | null;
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

// A line saying what a member of staff may use.
function permissionsSummary(p: Permissions | null): string {
  if (!p) return "ทุกหน้า · แก้ไขได้";
  const edit = PERMISSION_TABS.filter((t) => p[t.id] === "edit").length;
  const view = PERMISSION_TABS.filter((t) => p[t.id] === "view").length;
  if (!edit && !view) return "ยังไม่ได้ให้สิทธิ์หน้าใด";
  return [edit && `แก้ไขได้ ${edit} หน้า`, view && `ดูอย่างเดียว ${view} หน้า`].filter(Boolean).join(" · ");
}

const allAt = (level: AccessLevel): Permissions =>
  Object.fromEntries(PERMISSION_TABS.filter(() => level !== "none").map((t) => [t.id, level]));

// Which tabs one member of staff may see or edit. Saved as a whole; applies
// to the API at their next sign-in.
function PermissionsEditor({
  staff,
  busy,
  onSave,
  onCancel,
}: {
  staff: Staff;
  busy: boolean;
  onSave: (p: Permissions | null) => void;
  onCancel: () => void;
}) {
  // null (every tab editable) edits as every tab at แก้ไขได้.
  const [draft, setDraft] = useState<Permissions>(() => staff.permissions ?? allAt("edit"));
  const groups = Array.from(new Set(PERMISSION_TABS.map((t) => t.group)));
  const preset = "text-xs px-2 py-1 rounded border border-slate-300 hover:bg-slate-50";
  return (
    <div className="space-y-3" aria-label={`สิทธิ์หน้าจอของ ${staff.displayName}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span>ตั้งทั้งหมดเป็น:</span>
        {ACCESS_LEVELS.slice().reverse().map((l) => (
          <button key={l} type="button" className={preset} onClick={() => setDraft(allAt(l))}>
            {ACCESS_LABEL[l]}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {groups.map((g) => (
          <fieldset key={g} className="rounded border border-slate-200 p-2">
            <legend className="px-1 text-xs font-semibold text-slate-500">{g}</legend>
            {PERMISSION_TABS.filter((t) => t.group === g).map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm">
                <span>{t.label}</span>
                <span className="flex gap-1" role="radiogroup" aria-label={t.label}>
                  {ACCESS_LEVELS.map((l) => {
                    const on = tabLevel(draft, t.id) === l;
                    return (
                      <button
                        key={l}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setDraft((d) => ({ ...d, [t.id]: l }))}
                        className={`text-xs px-2 py-0.5 rounded-full border ${
                          on
                            ? l === "edit"
                              ? "bg-emerald-600 border-emerald-600 text-white"
                              : l === "view"
                              ? "bg-amber-500 border-amber-500 text-white"
                              : "bg-slate-500 border-slate-500 text-white"
                            : "border-slate-300 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {ACCESS_LABEL[l]}
                      </button>
                    );
                  })}
                </span>
              </div>
            ))}
          </fieldset>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        ไม่เห็น = ไม่มีแท็บนี้ · ดูอย่างเดียว = เปิดดูได้ แต่บันทึก/แก้ไข/ลบไม่ได้ · แก้ไขได้ = ใช้ได้ทุกอย่าง — มีผลเมื่อเจ้าหน้าที่เข้าสู่ระบบครั้งถัดไป
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            const all = PERMISSION_TABS.every((t) => draft[t.id] === "edit");
            onSave(all ? null : Object.fromEntries(Object.entries(draft).filter(([, l]) => l !== "none")));
          }}
          className="text-sm px-3 py-1.5 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
        >
          บันทึกสิทธิ์
        </button>
        <button type="button" onClick={onCancel} className="text-sm px-3 py-1.5 rounded border border-slate-300 hover:bg-slate-50">
          ยกเลิก
        </button>
      </div>
    </div>
  );
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" }) : "—";

export default function StaffPanel() {
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [me, setMe] = useState<{ lineLogin: boolean; basicAuth: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // The member whose tabs are being set.
  const [editing, setEditing] = useState<string | null>(null);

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

  const change = async (s: Staff, body: Partial<Pick<Staff, "status" | "role" | "pinoraMemberData" | "permissions">>) => {
    setBusy(s.id);
    setError(null);
    try {
      const res = await fetch(`/api/staff/${s.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "บันทึกไม่สำเร็จ");
      else if (body.permissions !== undefined) setEditing(null);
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
                <Fragment key={s.id}>
                <tr className="border-t border-slate-100">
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
                    {s.role === "admin" ? (
                      <span className="block text-xs text-slate-500">ใช้ได้ทุกหน้า</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditing(editing === s.id ? null : s.id)}
                        className="block mt-1 text-xs text-blue-700 hover:underline text-left"
                      >
                        หน้าจอ: {permissionsSummary(s.permissions)} · ตั้งค่า
                      </button>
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
                {editing === s.id && s.role !== "admin" && (
                  <tr className="bg-slate-50">
                    <td colSpan={6} className="px-4 py-3">
                      <PermissionsEditor
                        staff={s}
                        busy={busy === s.id}
                        onSave={(p) => change(s, { permissions: p })}
                        onCancel={() => setEditing(null)}
                      />
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
