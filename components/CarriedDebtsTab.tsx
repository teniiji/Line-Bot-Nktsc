"use client";

import { useState } from "react";
import CarriedDebtsPanel from "@/components/CarriedDebtsPanel";
import DefaultNoticePanel, { type NoticeRequest } from "@/components/DefaultNoticePanel";

// The ชำระข้ามเดือน tab: the default-notice form above the carried-debt
// list, where it can be seen without scrolling past a thousand rows, and a
// "📄 แจ้งผิดนัด" on each row that opens it on that member.
export default function CarriedDebtsTab() {
  const [request, setRequest] = useState<NoticeRequest | null>(null);
  return (
    <>
      <DefaultNoticePanel request={request} />
      <CarriedDebtsPanel onNotice={(memberNumber) => setRequest({ memberNumber, nonce: Date.now() })} />
    </>
  );
}
