// Would closing the selection close whole windows (or all of Chrome)?
// `tabs` are the web tabs Tabloom shows; `windowTabs` counts every tab per window,
// including chrome:// pages, which Tabloom never closes.
export function closeRisk(tabs, windowTabs = {}, selected) {
  const perWindow = new Map();
  let pinned = 0;
  for (const t of tabs) {
    if (!selected.has(t.id)) continue;
    perWindow.set(t.windowId, (perWindow.get(t.windowId) || 0) + 1);
    if (t.pinned) pinned++;
  }
  let windows = 0;
  for (const [id, n] of perWindow) if (windowTabs[id] && n >= windowTabs[id]) windows++;
  const total = Object.keys(windowTabs).length;
  return { windows, all: total > 0 && windows === total, pinned };
}
