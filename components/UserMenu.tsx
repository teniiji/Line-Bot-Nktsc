"use client";

import { useEffect, useState } from "react";

// Who the dashboard is being used as, and the way out.
interface Me {
  actor: { kind: "staff" | "shared"; name: string; role: "staff" | "admin" } | null;
  lineLogin: boolean;
}

export default function UserMenu() {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then(setMe)
      .catch(() => {});
  }, []);
  if (!me?.actor) return null;
  const { actor } = me;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-slate-600">
        {actor.kind === "shared" ? "บัญชีกลาง (รหัสร่วม)" : actor.name}
        {actor.kind === "staff" && actor.role === "admin" && <span className="ml-1 text-xs text-blue-700">ผู้ดูแลระบบ</span>}
      </span>
      {actor.kind === "staff" ? (
        <form method="post" action="/api/auth/logout">
          <button type="submit" className="px-3 py-1.5 rounded border border-slate-300 hover:bg-slate-50">
            ออกจากระบบ
          </button>
        </form>
      ) : (
        me.lineLogin && (
          <a href="/login" className="px-3 py-1.5 rounded border border-emerald-300 text-emerald-700 hover:bg-emerald-50">
            เข้าสู่ระบบด้วย LINE
          </a>
        )
      )}
    </div>
  );
}
