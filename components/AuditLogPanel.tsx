"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Pager from "@/components/Pager";
import { AUDIT_ACTION_LABELS, AUDIT_MODEL_LABELS, auditSummary, changedFields } from "@/lib/auditDiff";

// ประวัติการแก้ไข: who changed the bank-account register, the deduction
// rounds, the carried debts or the staff list, and what changed.

interface Entry {
  id: string;
  createdAt: string;
  actorKind: string;
  actorName: string;
  method: string | null;
  path: string | null;
  model: string;
  action: string;
  recordId: string | null;
  count: number | null;
  before: unknown;
  after: unknown;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "medium" });

const show = (v: unknown) => (v == null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

const select = "text-sm border border-slate-300 rounded px-2 py-1.5 bg-white";

export default function AuditLogPanel() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(1);
  const [model, setModel] = useState("");
  const [actor, setActor] = useState("");
  const [actors, setActors] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const q = new URLSearchParams({ page: String(page) });
    if (model) q.set("model", model);
    if (actor) q.set("actor", actor);
    const body = await (await fetch(`/api/audit-log?${q}`)).json();
    setEntries(body.data ?? []);
    setTotal(body.total ?? 0);
    setPageSize(body.pageSize ?? 50);
    setActors(body.actors ?? []);
    setLoading(false);
  }, [page, model, actor]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => setPage(1), [model, actor]);

  return (
    <div className="bg-white rounded-lg shadow">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-100">
        <div className="mr-auto">
          <h2 className="font-semibold">ประวัติการแก้ไข</h2>
          <p className="text-xs text-slate-500">
            ใคร แก้อะไร เมื่อไร — ทะเบียนเลขบัญชี รายการหัก หนี้ยกมา และรายชื่อเจ้าหน้าที่ · กดแถวเพื่อดูค่าก่อนและหลังแก้
          </p>
        </div>
        <select aria-label="ส่วนที่แก้" value={model} onChange={(e) => setModel(e.target.value)} className={select}>
          <option value="">ทุกส่วน</option>
          {Object.entries(AUDIT_MODEL_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select aria-label="ผู้แก้" value={actor} onChange={(e) => setActor(e.target.value)} className={select}>
          <option value="">ทุกคน</option>
          {actors.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <button type="button" onClick={load} className="text-sm px-3 py-1.5 border border-slate-300 rounded hover:bg-slate-50">
          รีเฟรช
        </button>
      </div>
      {loading ? (
        <p className="px-4 py-6 text-sm text-slate-500">กำลังโหลด…</p>
      ) : entries.length === 0 ? (
        <p className="px-4 py-6 text-sm text-slate-500">ยังไม่มีการแก้ไขที่บันทึกไว้</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500 text-left">
              <tr>
                <th className="px-4 py-2 font-semibold">เวลา</th>
                <th className="px-4 py-2 font-semibold">ผู้แก้</th>
                <th className="px-4 py-2 font-semibold">ส่วน</th>
                <th className="px-4 py-2 font-semibold">การแก้ไข</th>
                <th className="px-4 py-2 font-semibold">รายการ</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const fields = changedFields(e.before, e.after);
                const isOpen = open === e.id;
                return (
                  <Fragment key={e.id}>
                    <tr
                      onClick={() => setOpen(isOpen ? null : e.id)}
                      className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="px-4 py-2 whitespace-nowrap text-slate-500">{when(e.createdAt)}</td>
                      <td className="px-4 py-2">
                        {e.actorName}
                        {e.actorKind === "shared" && <span className="ml-1 text-xs text-amber-700">(ไม่ระบุตัวคน)</span>}
                      </td>
                      <td className="px-4 py-2">{AUDIT_MODEL_LABELS[e.model] ?? e.model}</td>
                      <td className="px-4 py-2">
                        {AUDIT_ACTION_LABELS[e.action] ?? e.action}
                        {e.count != null && <span className="text-slate-500"> {e.count.toLocaleString("th-TH")} รายการ</span>}
                      </td>
                      <td className="px-4 py-2 text-slate-600">{auditSummary(e)}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50">
                        <td colSpan={5} className="px-4 py-3">
                          {fields.length === 0 ? (
                            <p className="text-xs text-slate-500">ไม่มีรายละเอียดที่เปลี่ยน</p>
                          ) : (
                            <table className="text-xs">
                              <thead className="text-slate-500 text-left">
                                <tr>
                                  <th className="pr-6 py-1">ช่อง</th>
                                  <th className="pr-6 py-1">ก่อน</th>
                                  <th className="py-1">หลัง</th>
                                </tr>
                              </thead>
                              <tbody>
                                {fields.map((f) => (
                                  <tr key={f.field}>
                                    <td className="pr-6 py-0.5 font-mono">{f.field}</td>
                                    <td className="pr-6 py-0.5 font-mono text-red-700 break-all">{show(f.before)}</td>
                                    <td className="py-0.5 font-mono text-emerald-700 break-all">{show(f.after)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                          <p className="text-xs text-slate-400 mt-2 font-mono">
                            {e.method} {e.path} {e.recordId ? `· ${e.recordId}` : ""}
                          </p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <Pager page={page} pageSize={pageSize} total={total} onPage={setPage} />
        </div>
      )}
    </div>
  );
}
