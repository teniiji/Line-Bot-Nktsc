"use client";

import { ReactNode, useState } from "react";

interface Tab {
  id: string;
  label: string;
  content: ReactNode;
}

interface TabsProps {
  tabs: Tab[];
  defaultTab?: string;
}

// A tab stays mounted once it has been opened, and is only hidden when
// another tab is chosen. Before this, switching away unmounted the panel, so
// coming back to เทียบ Statement re-fetched the whole round (~8s, 5.5 MB for
// พ.ย. 2569) and threw away the filters and search staff had set. Tabs never
// opened are still not rendered, so the first page load costs the same.
//
// The trade-off: a panel no longer refreshes itself just because you left and
// came back. Each panel's own reload/refresh controls are the way to get
// fresh data after working in another tab.
export default function Tabs({ tabs, defaultTab }: TabsProps) {
  const initial = defaultTab ?? tabs[0]?.id;
  const [active, setActive] = useState(initial);
  const [visited, setVisited] = useState<Set<string>>(() => new Set(initial ? [initial] : []));
  const activeTab = tabs.find((tab) => tab.id === active) ?? tabs[0];

  const open = (id: string) => {
    setActive(id);
    setVisited((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  };

  return (
    <div>
      <div role="tablist" className="flex gap-1 border-b border-slate-200 overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={tab.id === activeTab?.id}
            onClick={() => open(tab.id)}
            className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
              tab.id === activeTab?.id
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab) =>
        visited.has(tab.id) || tab.id === activeTab?.id ? (
          <div
            key={tab.id}
            role="tabpanel"
            hidden={tab.id !== activeTab?.id}
            className="pt-6"
          >
            {tab.content}
          </div>
        ) : null
      )}
    </div>
  );
}
