"use client";

import { ReactNode, useEffect, useRef, useState } from "react";
import { groupBadge, type TabBadge } from "@/lib/tabBadges";

export type { TabBadge };


interface Tab {
  id: string;
  label: string;
  content: ReactNode;
  // The group the tab sits under, when the tabs are grouped.
  group?: string;
  badge?: TabBadge | null;
}

interface TabsProps {
  tabs: Tab[];
  defaultTab?: string;
  // The groups, in order. With groups, the tabs show in two rows: the groups,
  // then the tabs of the open group — eleven tabs in one row no longer fit.
  groups?: { id: string; label: string }[];
  // The query parameter that carries the open tab (?tab=statement), so a
  // refresh stays on it, a link can be sent to a colleague, and the browser's
  // back button steps back through the tabs. Null keeps it out of the URL.
  urlParam?: string | null;
}

function tabFromUrl(param: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(param);
}

const BADGE_STYLE = {
  red: "bg-red-600 text-white",
  amber: "bg-amber-500 text-white",
};

function Badge({ badge }: { badge?: TabBadge | null }) {
  if (!badge || badge.count <= 0) return null;
  return (
    <span
      title={badge.title}
      aria-label={`${badge.title} ${badge.count}`}
      className={`ml-1.5 inline-block min-w-[1.25rem] rounded-full px-1.5 text-xs leading-5 text-center num ${BADGE_STYLE[badge.tone]}`}
    >
      {badge.count > 99 ? "99+" : badge.count}
    </span>
  );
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
export default function Tabs({ tabs, defaultTab, groups, urlParam = "tab" }: TabsProps) {
  const fallback = defaultTab ?? tabs[0]?.id;
  const [active, setActive] = useState(fallback);
  const [visited, setVisited] = useState<Set<string>>(() => new Set(!urlParam && fallback ? [fallback] : []));
  // The tab last open in each group, to return to when the group is chosen.
  const lastInGroup = useRef(new Map<string, string>());
  const activeTab = tabs.find((tab) => tab.id === active) ?? tabs[0];
  const activeGroup = activeTab?.group;

  const show = (id: string) => {
    setActive(id);
    setVisited((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
    const g = tabs.find((t) => t.id === id)?.group;
    if (g) lastInGroup.current.set(g, id);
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

  const openGroup = (groupId: string) => {
    const inGroup = tabs.filter((t) => t.group === groupId);
    const last = lastInGroup.current.get(groupId);
    const target = inGroup.find((t) => t.id === last) ?? inGroup[0];
    if (target) open(target.id);
  };

  const tabButton = (tab: Tab, small: boolean) => (
    <button
      key={tab.id}
      type="button"
      role="tab"
      aria-selected={tab.id === activeTab?.id}
      onClick={() => open(tab.id)}
      className={
        small
          ? `px-3 py-1.5 text-sm rounded-full whitespace-nowrap transition-colors ${
              tab.id === activeTab?.id ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"
            }`
          : `px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
              tab.id === activeTab?.id
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`
      }
    >
      {tab.label}
      <Badge badge={tab.badge} />
    </button>
  );

  return (
    <div>
      {groups?.length ? (
        <>
          <div className="flex gap-1 border-b border-slate-200 overflow-x-auto" aria-label="หมวด">
            {groups.map((g) => {
              const inGroup = tabs.filter((t) => t.group === g.id);
              if (!inGroup.length) return null;
              return (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={g.id === activeGroup}
                  onClick={() => openGroup(g.id)}
                  className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
                    g.id === activeGroup
                      ? "border-blue-600 text-blue-600"
                      : "border-transparent text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {g.label}
                  {g.id !== activeGroup && <Badge badge={groupBadge(inGroup)} />}
                </button>
              );
            })}
          </div>
          <div role="tablist" className="flex gap-1 pt-3 overflow-x-auto">
            {tabs.filter((t) => t.group === activeGroup).map((t) => tabButton(t, true))}
          </div>
        </>
      ) : (
        <div role="tablist" className="flex gap-1 border-b border-slate-200 overflow-x-auto">
          {tabs.map((t) => tabButton(t, false))}
        </div>
      )}
      {tabs.map((tab) =>
        visited.has(tab.id) ? (
          <div key={tab.id} role="tabpanel" hidden={tab.id !== activeTab?.id} className={groups?.length ? "pt-4" : "pt-6"}>
            {tab.content}
          </div>
        ) : null
      )}
    </div>
  );
}
