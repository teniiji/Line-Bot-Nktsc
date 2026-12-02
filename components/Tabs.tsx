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

// A tab stays mounted once it has been opened, and is only hidden when
// another tab is chosen. Before this, switching away unmounted the panel, so
// coming back to เทียบ Statement re-fetched the whole round (~8s, 5.5 MB for
// พ.ย. 2569) and threw away the filters and search staff had set. Tabs never
// opened are still not rendered, so the first page load costs the same.
//
// The trade-off: a panel no longer refreshes itself just because you left and
// came back. Each panel's own reload/refresh controls are the way to get
// fresh data after working in another tab.
//
// With a urlParam, nothing is mounted until the URL has been read (just after
// the first render — the server has no URL, and the first client render has
// to match it), so a link straight to เทียบ Statement does not also load the
// default tab on the way.
export default function Tabs({ tabs, defaultTab, urlParam = "tab" }: TabsProps) {
  const fallback = defaultTab ?? tabs[0]?.id;
  const [active, setActive] = useState(fallback);
  const [visited, setVisited] = useState<Set<string>>(() => new Set(!urlParam && fallback ? [fallback] : []));
  const activeTab = tabs.find((tab) => tab.id === active) ?? tabs[0];

  const show = (id: string) => {
    setActive(id);
    setVisited((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  };

  useEffect(() => {
    if (!urlParam) return;
    const sync = () => {
      const id = tabFromUrl(urlParam);
      const chosen = id && tabs.some((t) => t.id === id) ? id : fallback;
      if (chosen) show(chosen);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
    // The tab ids, not the tab objects: their content changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlParam, fallback, tabs.map((t) => t.id).join(",")]);

  const open = (id: string) => {
    show(id);
    if (!urlParam || id === (tabFromUrl(urlParam) ?? fallback)) return;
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
      {tabs.map((tab) =>
        visited.has(tab.id) ? (
          <div key={tab.id} role="tabpanel" hidden={tab.id !== activeTab?.id} className="pt-6">
            {tab.content}
          </div>
        ) : null
      )}
    </div>
  );
}
