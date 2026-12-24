// Runs load now, then every intervalMs while the tab is visible, and again as soon
// as a hidden tab is shown. Returns the cleanup.
export function poll(load: () => void, intervalMs: number): () => void {
  const tick = () => {
    if (!document.hidden) {
      load();
    }
  };

  load();
  const timer = window.setInterval(tick, intervalMs);
  document.addEventListener("visibilitychange", tick);

  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", tick);
  };
}
