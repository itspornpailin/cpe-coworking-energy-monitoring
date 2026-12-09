import { useState } from "react";

const PREFIX = "cpe-collapsed-";

// Open or closed state of one panel, remembered in this browser (guests and admins alike).
export function useCollapsed(key: string) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(PREFIX + key) === "1";
    } catch {
      return false; // storage blocked: the panel just starts open
    }
  });

  function toggle() {
    const next = !collapsed;

    setCollapsed(next);

    try {
      window.localStorage.setItem(PREFIX + key, next ? "1" : "0");
    } catch {
      // not remembered, still works for this visit
    }
  }

  return [collapsed, toggle] as const;
}
