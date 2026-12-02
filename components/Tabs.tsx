"use client";

import { ReactNode, useEffect, useState } from "react";

interface Tab {
  id: string;
  label: string;
  content: ReactNode;
}

interface TabsProps {
  tabs: Tab[];
  defaultTab?: string;
  // The query parameter that carries the open tab (?tab=statement), so a
  // refresh stays on it, a link can be sent to a colleague, and the browser's
  // back button steps back through the tabs. Null keeps it out of the URL.
  urlParam?: string | null;
}

function tabFromUrl(param: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(param);
}

export default function Tabs({ tabs, defaultTab, urlParam = "tab" }: TabsProps) {
  const fallback = defaultTab ?? tabs[0]?.id;
  const [active, setActive] = useState(fallback);
  const activeTab = tabs.find((tab) => tab.id === active) ?? tabs[0];

  // Read after mount, not in the initial state: the server render has no URL
  // to read, and the first client render has to match it.
  useEffect(() => {
    if (!urlParam) return;
    const sync = () => {
      const id = tabFromUrl(urlParam);
      setActive(id && tabs.some((t) => t.id === id) ? id : fallback);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
    // The tab ids, not the tab objects: their content changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlParam, fallback, tabs.map((t) => t.id).join(",")]);

  const open = (id: string) => {
    setActive(id);
    if (!urlParam || id === tabFromUrl(urlParam)) return;
    const url = new URL(window.location.href);
    if (id === fallback) url.searchParams.delete(urlParam);
    else url.searchParams.set(urlParam, id);
    window.history.pushState(null, "", url);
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
      <div className="pt-6" role="tabpanel">
        {activeTab?.content}
      </div>
    </div>
  );
}
