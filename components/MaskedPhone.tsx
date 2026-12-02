"use client";

import { useState } from "react";
import { maskPhone } from "@/lib/identityFormat";

// A member's phone number shown as 093-xxx-4923 until staff click it — the
// dashboard is often open where others can see the screen (PDPA).
export default function MaskedPhone({ phone }: { phone: string | null }) {
  const [shown, setShown] = useState(false);
  if (!phone) return <>—</>;
  if (shown) return <span className="num">{phone}</span>;
  return (
    <button
      type="button"
      onClick={() => setShown(true)}
      title="กดเพื่อดูเบอร์เต็ม"
      aria-label={`ดูเบอร์โทรเต็ม ${maskPhone(phone)}`}
      className="num underline decoration-dotted underline-offset-2 hover:text-slate-700"
    >
      {maskPhone(phone)}
    </button>
  );
}
