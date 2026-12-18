"use client";

import { ReactNode, useCallback, useEffect, useState } from "react";
import { Expense, ExpenseSummary } from "@/lib/types";
import { formatAmount } from "@/lib/format";
import { downloadExpensesCsv } from "@/lib/csv";
import ExpenseForm, { ExpenseFormData } from "@/components/ExpenseForm";
import ExpenseFilters, { Filters } from "@/components/ExpenseFilters";
import { cooperativeToday } from "@/lib/cooperativeClock";
import type { TabBadgeCounts } from "@/lib/tabBadges";
import type { TabBadge } from "@/components/Tabs";
import ExpenseList from "@/components/ExpenseList";
import LineUsersPanel from "@/components/LineUsersPanel";
import MemberContactPanel from "@/components/MemberContactPanel";
import ControlUnitsPanel from "@/components/ControlUnitsPanel";
import FeatureFlagsPanel from "@/components/FeatureFlagsPanel";
import ServiceRequestsPanel from "@/components/ServiceRequestsPanel";
import KnowledgePanel from "@/components/KnowledgePanel";
import BotConversationsPanel from "@/components/BotConversationsPanel";
import FormLinksPanel from "@/components/FormLinksPanel";
import DepartmentContactsPanel from "@/components/DepartmentContactsPanel";
import ResponsibleContactsPanel from "@/components/ResponsibleContactsPanel";
import SummaryCards from "@/components/SummaryCards";
import PendingTransactionsPanel from "@/components/PendingTransactionsPanel";
import CategoryChart from "@/components/CategoryChart";
import TrendChart from "@/components/TrendChart";
import ConfirmDialog from "@/components/ConfirmDialog";
import Tabs from "@/components/Tabs";
import CollapsibleSections from "@/components/CollapsibleSections";
import TestDataCleanupPanel from "@/components/TestDataCleanupPanel";
import DeductionRoundsPanel from "@/components/DeductionRoundsPanel";
import OrganizationUnitsPanel from "@/components/OrganizationUnitsPanel";
import DeductionLettersPanel from "@/components/DeductionLettersPanel";
import StatementReconcilePanel from "@/components/StatementReconcilePanel";
import DailyReconcilePanel from "@/components/DailyReconcilePanel";
import CarriedDebtsTab from "@/components/CarriedDebtsTab";
import UnitPayersPanel from "@/components/UnitPayersPanel";
import OutOfProvincePanel from "@/components/OutOfProvincePanel";
import LineGroupsPanel from "@/components/LineGroupsPanel";
import MemberBankAccountsPanel from "@/components/MemberBankAccountsPanel";
import StaffPanel from "@/components/StaffPanel";
import AuditLogPanel from "@/components/AuditLogPanel";
import UserMenu from "@/components/UserMenu";
import LoanSchedulePanel from "@/components/LoanSchedulePanel";
import CoveragePanel from "@/components/CoveragePanel";
import EnrollmentPanel from "@/components/EnrollmentPanel";
import PinoraPanel from "@/components/PinoraPanel";
import { ACCESS_LABEL, PERMISSION_TABS, tabLevel, type Permissions } from "@/lib/permissions";

const PERMISSION_TAB_IDS = PERMISSION_TABS.map((t) => t.id);

const PAGE_SIZE = 10;
const EXPORT_PAGE_SIZE = 100;

const EMPTY_SUMMARY: ExpenseSummary = {
  total: 0,
  thisMonth: 0,
  topCategory: null,
  byCategory: [],
  monthlyTrend: [],
};

// The tabs in five groups, so the row fits on one screen as tabs are added.
const TAB_GROUPS = [
  { id: "money", label: "การเงิน" },
  { id: "deductions", label: "รายการหักและผ่อนชำระ" },
  { id: "insurance", label: "ประกัน" },
  { id: "bot", label: "บอทและตั้งค่า" },
  { id: "info", label: "สารสนเทศ" },
];

// How often the numbers on the tabs are counted again while the page is open.
const BADGE_REFRESH_MS = 60_000;

function useTabBadges() {
  const [counts, setCounts] = useState<TabBadgeCounts | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/tab-badges")
        .then((r) => (r.ok ? r.json() : null))
        .then((c) => live && c && setCounts(c))
        .catch(() => {});
    load();
    const timer = setInterval(load, BADGE_REFRESH_MS);
    window.addEventListener("focus", load);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, []);
  const days = counts?.windowDays ?? 7;
  const transactionsBadge: TabBadge | null = counts
    ? { count: counts.unverifiedTransactions, tone: "amber", title: `รอยืนยันตัวตน (${days} วันล่าสุด)` }
    : null;
  const serviceRequestsBadge: TabBadge | null = counts
    ? { count: counts.failedServiceRequests, tone: "red", title: `ส่งต่อไม่สำเร็จ (${days} วันล่าสุด)` }
    : null;
  return { transactionsBadge, serviceRequestsBadge };
}

// The tabs this session may use (set per member of staff by an admin, see
// lib/permissions.ts): undefined until known, null for every tab.
function usePermissions() {
  const [state, setState] = useState<{ permissions: Permissions | null; changed: boolean } | undefined>(undefined);
  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((me) => setState({ permissions: me?.permissions ?? null, changed: !!me?.permissionsChanged }))
      .catch(() => setState({ permissions: null, changed: false }));
  }, []);
  return state;
}

export default function Dashboard() {
  const { transactionsBadge, serviceRequestsBadge } = useTabBadges();
  const access = usePermissions();
  const permissions = access?.permissions ?? null;
  // Tabs hidden from this person are left out; those they may only view say
  // so above their content (the server refuses their saves either way).
  const allowedTabs = <T extends { id: string; content: ReactNode }>(tabs: T[]): T[] =>
    tabs
      .filter((t) => tabLevel(permissions, t.id) !== "none")
      .map((t) =>
        tabLevel(permissions, t.id) === "view"
          ? {
              ...t,
              content: (
                <div className="space-y-4">
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
                    {ACCESS_LABEL.view} — หน้านี้ดูได้ แต่บันทึกหรือแก้ไขไม่ได้ ขอสิทธิ์แก้ไขจากผู้ดูแลระบบ
                  </div>
                  {t.content}
                </div>
              ),
            }
          : t
      );
  const canSee = (tab: string) => tabLevel(permissions, tab) !== "none";
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [summary, setSummary] = useState<ExpenseSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  // Nothing here ever showed a failed request before: verify and delete threw
  // their responses away, so a refused action looked exactly like a button
  // that did nothing. A ฿1,800,000 deposit sat in the review queue because of
  // it — the server was explaining the problem to no one.
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Expense | null>(null);
  const [pendingVerify, setPendingVerify] = useState<Expense | null>(null);
  const [filters, setFilters] = useState<Filters>(() => {
    // The cooperative's today, not the device's — the dashboard opens on
    // today's transactions, and before seven in the morning the two differ.
    const today = cooperativeToday();
    return { category: "All", from: today, to: today, verified: "", q: "" };
  });

  const buildParams = useCallback(
    (extra?: Record<string, string>, options?: { includeDate?: boolean }) => {
      const params = new URLSearchParams();
      if (filters.category !== "All") params.set("category", filters.category);
      if (options?.includeDate !== false) {
        if (filters.from) params.set("from", filters.from);
        if (filters.to) params.set("to", filters.to);
        // The search narrows the list, not the overall picture — the summary
        // cards leave it out for the same reason they leave out the dates.
        if (filters.q.trim()) params.set("q", filters.q.trim());
      }
      if (filters.verified) params.set("verified", filters.verified);
      if (extra) {
        for (const [key, value] of Object.entries(extra)) params.set(key, value);
      }
      return params;
    },
    [filters]
  );

  // The list (current page only) and the summary (totals/charts over every
  // matching row) are separate, lightweight server-side queries instead of
  // fetching the entire filtered table and aggregating it in the browser.
  // The summary cards intentionally ignore the date range specifically (still
  // respect category/verified) — "ยอดรวมทั้งหมด"/"เดือนนี้"/the charts are
  // meant to always show the true overall picture, not silently shrink to
  // match whatever date range the list below happens to be scoped to (the
  // list defaults to "today" — see filters' initial state).
  const fetchExpenses = useCallback(async () => {
    setLoading(true);
    const [listRes, summaryRes] = await Promise.all([
      fetch(
        `/api/expenses?${buildParams({
          page: String(page),
          pageSize: String(PAGE_SIZE),
        }).toString()}`
      ),
      fetch(`/api/expenses/summary?${buildParams(undefined, { includeDate: false }).toString()}`),
    ]);
    // Refused when this person may not see ธุรกรรม (lib/permissions.ts).
    if (!listRes.ok || !summaryRes.ok) {
      setLoading(false);
      return;
    }
    const listData = await listRes.json();
    const summaryData = await summaryRes.json();
    setExpenses(listData.data);
    setTotal(listData.total);
    setSummary(summaryData);
    setLoading(false);

    const totalPages = Math.max(1, Math.ceil(listData.total / PAGE_SIZE));
    if (page > totalPages) setPage(totalPages);
  }, [buildParams, page]);

  const seesTransactions = access !== undefined && canSee("transactions");
  useEffect(() => {
    if (seesTransactions) fetchExpenses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchExpenses, seesTransactions]);

  useEffect(() => {
    setPage(1);
  }, [filters]);

  const handleSave = async (data: ExpenseFormData) => {
    const url = editingExpense
      ? `/api/expenses/${editingExpense.id}`
      : "/api/expenses";
    const method = editingExpense ? "PUT" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || "บันทึกรายการไม่สำเร็จ");
    }

    setEditingExpense(null);
    // Jump back to page 1 so the newly added/edited row is visible; if
    // already there, page won't change on its own so fetch explicitly.
    if (page === 1) {
      await fetchExpenses();
    } else {
      setPage(1);
    }
  };

  // Recording a payment from the bank line it arrived on, rather than from
  // what somebody typed. The amount and the date are read from the stored
  // line by the route itself and never taken from here — what arrived and
  // when is the bank's statement, not something a browser gets to assert.
  const handleRecordFromLine = async (lineId: string, data: ExpenseFormData) => {
    const res = await fetch(`/api/statement-lines/${lineId}/record`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        memberNumber: data.memberNumber,
        memberName: data.memberFullName,
        category: data.category,
        note: data.description,
      }),
    });

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || "บันทึกรายการไม่สำเร็จ");
    }

    setEditingExpense(null);
    if (page === 1) {
      await fetchExpenses();
    } else {
      setPage(1);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    setPendingDelete(null);
    setActionError(null);
    const res = await fetch(`/api/expenses/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setActionError(body.error || "ลบรายการไม่สำเร็จ");
      return;
    }
    if (editingExpense?.id === id) setEditingExpense(null);
    await fetchExpenses();
  };

  const handleConfirmVerify = async () => {
    if (!pendingVerify) return;
    const id = pendingVerify.id;
    setPendingVerify(null);
    setActionError(null);
    const res = await fetch(`/api/expenses/${id}/verify`, { method: "POST" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setActionError(body.error || "ยืนยันตัวตนไม่สำเร็จ");
      return;
    }
    await fetchExpenses();
  };

  // CSV export needs every matching row, not just the current page — walk
  // pages of the same filtered query instead of relying on state.
  const handleExportCsv = async () => {
    const all: Expense[] = [];
    let exportPage = 1;
    for (;;) {
      const params = buildParams({
        page: String(exportPage),
        pageSize: String(EXPORT_PAGE_SIZE),
      });
      const res = await fetch(`/api/expenses?${params.toString()}`);
      const data = await res.json();
      all.push(...data.data);
      if (data.data.length === 0 || all.length >= data.total) break;
      exportPage += 1;
    }
    downloadExpensesCsv(all);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">
            สหกรณ์ออมทรัพย์ครูหนองคาย จำกัด
          </h1>
          <p className="text-slate-500">
            แดชบอร์ดเจ้าหน้าที่ — ธุรกรรมสมาชิกผ่าน LINE Bot, คิวตรวจสอบตัวตน และทะเบียนคำขอบริการ
          </p>
        </div>
        <UserMenu />
      </header>

      {actionError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 whitespace-pre-line">
          {actionError}
          <button
            onClick={() => setActionError(null)}
            className="ml-3 text-red-600 hover:underline"
          >
            ปิด
          </button>
        </div>
      )}

      {access?.changed && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          ผู้ดูแลระบบเปลี่ยนสิทธิ์การใช้หน้าจอของคุณแล้ว — ออกจากระบบแล้วเข้าใหม่เพื่อใช้สิทธิ์ใหม่
        </div>
      )}

      {access === undefined ? (
        <p className="text-sm text-slate-500">กำลังโหลด…</p>
      ) : !PERMISSION_TAB_IDS.some(canSee) ? (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-6 text-center text-slate-600">
          ยังไม่ได้รับสิทธิ์ใช้หน้าใด — ติดต่อผู้ดูแลระบบให้กำหนดสิทธิ์
        </div>
      ) : (
      <Tabs
        // The day's money first — it is what staff open the dashboard to work
        // through — then the transactions it becomes, then the round it feeds.
        defaultTab={canSee("daily") ? "daily" : undefined}
        groups={TAB_GROUPS}
        tabs={allowedTabs([
          {
            id: "daily",
            label: "เงินเข้าประจำวัน",
            group: "money",
            content: (
              <div className="space-y-6">
                <DailyReconcilePanel />
              </div>
            ),
          },
          {
            id: "transactions",
            label: "ธุรกรรม",
            group: "money",
            badge: transactionsBadge,
            content: (
              <div className="space-y-6">
                <PendingTransactionsPanel />

                <ExpenseFilters filters={filters} onChange={setFilters} />

                {loading ? (
                  <p className="text-slate-500 text-center py-8">กำลังโหลด…</p>
                ) : (
                  <ExpenseList
                    expenses={expenses}
                    total={total}
                    page={page}
                    pageSize={PAGE_SIZE}
                    onPageChange={setPage}
                    onEdit={setEditingExpense}
                    onDeleteRequest={setPendingDelete}
                    onVerifyRequest={setPendingVerify}
                    onExportCsv={handleExportCsv}
                    editingId={editingExpense?.id ?? null}
                  />
                )}

                <ExpenseForm
                  editingExpense={editingExpense}
                  onSave={handleSave}
                  onRecordFromLine={handleRecordFromLine}
                  onCancelEdit={() => setEditingExpense(null)}
                />

                {/* The totals and the charts sit under the work rather than
                    over it. The tab opens on what somebody came to do —
                    the payments waiting, the list, the filters — and the
                    figures are what you scroll to when you want them, not
                    a screenful to get past first. They answer to the same
                    filters as the list above them. */}
                <SummaryCards summary={summary} />

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <CategoryChart data={summary.byCategory} />
                  <TrendChart data={summary.monthlyTrend} />
                </div>
              </div>
            ),
          },
          {
            id: "statement",
            label: "เทียบ Statement",
            group: "money",
            content: (
              <div className="space-y-6">
                <StatementReconcilePanel />
              </div>
            ),
          },
          {
            id: "service-requests",
            label: "คำขอบริการ",
            group: "bot",
            badge: serviceRequestsBadge,
            content: <ServiceRequestsPanel />,
          },
          {
            id: "carried-debts",
            label: "ชำระข้ามเดือน",
            group: "money",
            content: <CarriedDebtsTab />,
          },
          {
            id: "deductions",
            label: "รายการหัก",
            group: "deductions",
            content: (
              <div className="space-y-6">
                <DeductionRoundsPanel />
                <DeductionLettersPanel />
                <OrganizationUnitsPanel />
              </div>
            ),
          },
          {
            id: "loan-schedule",
            label: "ตารางผ่อนชำระ",
            group: "deductions",
            content: <LoanSchedulePanel />,
          },
          {
            id: "coverage",
            label: "ประกันและหลักประกัน",
            group: "insurance",
            content: <CoveragePanel />,
          },
          {
            id: "enrollment",
            label: "สมัครประกัน/ฌาปนกิจ",
            group: "insurance",
            content: <EnrollmentPanel />,
          },
          {
            id: "pinora",
            label: "Pinora",
            group: "info",
            content: <PinoraPanel />,
          },
          {
            id: "settings",
            label: "ตั้งค่าระบบ",
            group: "bot",
            content: (
              <CollapsibleSections
                defaultOpen={["switches"]}
                sections={[
                  {
                    id: "switches",
                    title: "สวิตช์ระบบและหน่วยคุม",
                    hint: "เปิด/ปิดการทำงานของบอท การแจ้งเตือนแต่ละแผนก",
                    content: (
                      <>
                        <FeatureFlagsPanel />
                        <ControlUnitsPanel />
                      </>
                    ),
                  },
                  {
                    id: "line-users",
                    title: "สมาชิก LINE",
                    hint: "คนที่เคยทักบอท ผูกเลขสมาชิก ปิดบอทรายคน",
                    content: (
                      <>
                        <LineUsersPanel />
                        <MemberContactPanel />
                        <TestDataCleanupPanel />
                      </>
                    ),
                  },
                  {
                    id: "contacts",
                    title: "ผู้รับผิดชอบ",
                    hint: "กลุ่ม LINE เจ้าหน้าที่ตามรหัส และรายแผนก",
                    content: (
                      <>
                        <LineGroupsPanel />
                        <ResponsibleContactsPanel />
                        <DepartmentContactsPanel />
                      </>
                    ),
                  },
                  {
                    id: "knowledge",
                    title: "ฐานความรู้",
                    hint: "ข้อมูลที่บอทใช้ตอบ และลิงก์แบบฟอร์ม",
                    content: (
                      <>
                        <KnowledgePanel />
                        <FormLinksPanel />
                      </>
                    ),
                  },
                  {
                    // Lists the daily and Statement pages read from: most of
                    // what is in them is learned from that work, and they are
                    // opened now and then.
                    id: "directories",
                    title: "ทะเบียนที่หน้าเงินเข้าและเทียบ Statement ใช้",
                    hint: "หน่วยงานที่โอนแทนสมาชิก สมาชิกต่างจังหวัด เลขบัญชี",
                    content: (
                      <>
                        <UnitPayersPanel />
                        <OutOfProvincePanel />
                        <MemberBankAccountsPanel />
                      </>
                    ),
                  },
                  {
                    id: "staff",
                    title: "เจ้าหน้าที่และประวัติการแก้ไข",
                    hint: "อนุมัติผู้เข้าใช้ด้วย LINE · ใครแก้อะไรเมื่อไร",
                    content: (
                      <>
                        <StaffPanel />
                        <AuditLogPanel />
                      </>
                    ),
                  },
                ]}
              />
            ),
          },
          {
            id: "bot-conversations",
            label: "บทสนทนาบอท",
            group: "bot",
            content: <BotConversationsPanel />,
          },
        ])}
      />
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="ลบรายการนี้?"
        description={
          pendingDelete
            ? `${pendingDelete.category} · ${formatAmount(pendingDelete.amount)}${
                pendingDelete.description ? ` · ${pendingDelete.description}` : ""
              }`
            : undefined
        }
        confirmLabel="ลบ"
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={pendingVerify !== null}
        title="ยืนยันตัวตนสมาชิก?"
        description={
          pendingVerify
            ? `ยืนยันว่า ${pendingVerify.memberFullName ?? "สมาชิก"} (เลขสมาชิก ${
                pendingVerify.memberNumber ?? "-"
              }) เป็นสมาชิกจริง — ระบบจะเพิ่มเข้าทะเบียนสมาชิก และรายการอื่นของเลขสมาชิกนี้จะถูกยืนยันให้ด้วย`
            : undefined
        }
        confirmLabel="ยืนยันตัวตน"
        onConfirm={handleConfirmVerify}
        onCancel={() => setPendingVerify(null)}
      />
    </div>
  );
}
