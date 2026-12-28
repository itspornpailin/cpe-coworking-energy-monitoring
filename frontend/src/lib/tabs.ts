import { useCallback, useSyncExternalStore } from "react";

// The sections of the dashboard. The open one lives in the address (#/people), so a link
// opens that section and the browser's Back button moves between sections.
export const TABS = ["overview", "people", "ac", "sensors", "live", "learn"] as const;

export type TabId = (typeof TABS)[number];

// Sections only an admin sees.
export const ADMIN_TABS: readonly TabId[] = ["ac", "sensors", "live"];

export function parseTab(hash: string): TabId {
  const id = hash.replace(/^#\/?/, "");

  return (TABS as readonly string[]).includes(id) ? (id as TabId) : "overview";
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);

  return () => window.removeEventListener("hashchange", onChange);
}

export function useTab() {
  const hash = useSyncExternalStore(
    subscribe,
    () => window.location.hash,
    () => "",
  );

  const setTab = useCallback((tab: TabId) => {
    window.location.hash = `/${tab}`;
  }, []);

  return [parseTab(hash), setTab] as const;
}
