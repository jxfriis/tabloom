import { classify, eligible, displayName } from './classifier.js';
import { buildSnapshot, readSnapshot, mergeSnapshot, snapshotBytes, SYNC_PREFIX } from './sync.js';
import { normalizePatterns, recordUse, recordClose, recordKeep, recordUndo, recordHistory, clearHistory, prune, lastUsed, emptyPatterns, untrain, trainGroup, recommend } from './patterns.js';

let queue = Promise.resolve();
// One task at a time – but never wait forever: a task that hangs (e.g. a Chrome call
// that never answers) is given up after 10 s so the popup and everything else keep working.
// Groups Tabloom itself creates or fills. Clean-up mode must never delete these
// (it would fight automatic grouping and close your tabs).
let ownGrouping = 0;
const ownGroups = new Set();
async function tabloomGroup(opts) {
  ownGrouping++;
  try {
    const id = await chrome.tabs.group(opts);
    if (id != null) { ownGroups.add(id); setTimeout(() => ownGroups.delete(id), 120000)?.unref?.(); }
    return id;
  } finally { ownGrouping--; }
}
export const isOwnGroup = id => ownGrouping > 0 || ownGroups.has(id);

export const TASK_TIMEOUT = 10000;
function serial(fn, ms = TASK_TIMEOUT) {
  const r = queue.then(() => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Tabloom svarede ikke i tide')), ms);
    Promise.resolve().then(fn).then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
  }));
  queue = r.catch(console.error);
  return r;
}

async function settings() {
  const { settings: s = {} } = await chrome.storage.local.get('settings');
  // autoMode: 'off' | 'now' (shortly after a tab loads) | '30' | '60' (minutes).
  // Older installs only had the boolean `auto`, which meant "now".
  const autoMode = ['off', 'now', '30', '60'].includes(s.autoMode) ? s.autoMode : (s.auto ? 'now' : 'off');
  // syncMode is per computer: 'sync' shares learning via your Google account, 'local' keeps it here.
  return { mode: 'smart', auto: autoMode !== 'off', autoMode, suggest: s.suggest !== false, rules: s.rules || {}, urlRules: s.urlRules || {}, syncMode: s.syncMode === 'sync' ? 'sync' : 'local' };
}

// ───────── Automatic grouping: only new, ungrouped tabs ─────────
// Never touches tabs that are already in a Chrome group, pinned tabs, the tab
// you're looking at, or tabs still loading. New tabs join a matching group you
// already have in that window (recognised by title or by what's in it); a new
// group is only made when ≥ 2 new tabs belong together. If you pull a tab out
// of a group Tabloom made, Tabloom leaves that tab alone from then on.
export async function autoGroup() {
  const s = await settings();
  if (s.autoMode === 'off') return 0;
  const all = await live();
  const { autoGrouped = [], leftAlone = [], autoTitles = {} } = await chrome.storage.local.get(['autoGrouped', 'leftAlone', 'autoTitles']);
  const mine = new Set(autoGrouped), skip = new Set(leftAlone), alive = new Set(all.map(t => t.id));
  const NONE = chrome.tabGroups?.TAB_GROUP_ID_NONE ?? -1, gid = t => t.groupId ?? NONE;
  for (const t of all) if (mine.has(t.id) && gid(t) === NONE) { mine.delete(t.id); skip.add(t.id); }

  const groups = classify(all, s.rules, 'smart', s.urlRules), classOf = new Map();
  for (const g of groups) for (const t of g.tabs) classOf.set(t.id, g);

  // What each existing Chrome group "is": its title, else the majority of its tabs.
  const existing = new Map(), titleOf = new Map();
  for (const cg of await chrome.tabGroups.query({})) {
    titleOf.set(cg.id, String(cg.title || '').trim().toLowerCase());
    const members = all.filter(t => gid(t) === cg.id), votes = new Map();
    for (const t of members) { const n = classOf.get(t.id)?.name; if (n) votes.set(n, (votes.get(n) || 0) + 1); }
    const [top, n] = [...votes].sort((a, b) => b[1] - a[1])[0] || [];
    const byTitle = groups.find(g => displayName(g.name).toLowerCase() === String(cg.title || '').trim().toLowerCase())?.name;
    // Content-based recognition needs real evidence: ≥ 2 tabs, ≥ 60 % of the same kind.
    const name = byTitle || (top && members.length >= 2 && n / members.length >= 0.6 ? top : null);
    if (name && !existing.has(cg.windowId + '|' + name)) existing.set(cg.windowId + '|' + name, cg.id);
  }

  const buckets = new Map();
  for (const t of all) {
    if (t.pinned || t.status === 'loading' || skip.has(t.id)) continue;
    const g = classOf.get(t.id); if (!g) continue;
    // Repair: a tab *Tabloom* grouped earlier that now belongs elsewhere (e.g. OneNote
    // once filed under "Cloud") may move. Tabs you grouped yourself are never touched.
    // Only groups that still carry the name Tabloom gave them – a group you renamed is yours.
    const made = String(autoTitles[gid(t)] || '').toLowerCase();
    const misplaced = gid(t) !== NONE && mine.has(t.id) && made && made === titleOf.get(gid(t)) && made !== displayName(g.name).toLowerCase();
    if (gid(t) !== NONE && !misplaced) continue;
    const key = t.windowId + '|' + g.name;
    // The tab you're looking at may slip into a group you already have (a new SBI
    // anvisning → "Anvisninger"), but is never used to start a brand-new group.
    if (t.active && !existing.has(key)) continue;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t.id);
  }
  let moved = 0;
  for (const [key, ids] of buckets) {
    const g = classOf.get(ids[0]), target = existing.get(key);
    try {
      if (target != null) await tabloomGroup({ groupId: target, tabIds: ids });
      else if (ids.length >= 2) {
        const id = await tabloomGroup({ tabIds: ids });
        await chrome.tabGroups.update(id, { title: displayName(g.name), color: g.color, collapsed: false });
        autoTitles[id] = displayName(g.name);
      } else continue;
    } catch { continue; }
    ids.forEach(id => mine.add(id)); moved += ids.length;
  }
  const liveGroups = new Set(titleOf.keys());
  for (const id of Object.keys(autoTitles)) if (!liveGroups.has(Number(id))) delete autoTitles[id];   // forget closed groups
  await chrome.storage.local.set({ autoGrouped: [...mine].filter(id => alive.has(id)), leftAlone: [...skip].filter(id => alive.has(id)), autoTitles });
  return moved;
}

// Keeps the periodic alarm in line with the chosen interval (no UI, no tabs opened).
async function syncAutoAlarm() {
  const { autoMode } = await settings();
  const minutes = autoMode === '30' ? 30 : autoMode === '60' ? 60 : 0;
  const current = await chrome.alarms.get?.('autogroup');
  if (!minutes) { if (current) await chrome.alarms.clear('autogroup'); return; }
  if (!current || current.periodInMinutes !== minutes) chrome.alarms.create('autogroup', { delayInMinutes: minutes, periodInMinutes: minutes });
}
async function allTabs() { return chrome.tabs.query({ windowType: 'normal' }); }
async function live() { return (await allTabs()).filter(eligible); }
async function loadPatterns() { const { patterns } = await chrome.storage.local.get('patterns'); return normalizePatterns(patterns); }
// Every open Chrome tab group with its size, when it was last used and whether
// Tabloom made it. (Chrome offers extensions no access to saved, closed groups.)
async function openGroups(tabs) {
  let list = [];
  try { list = await chrome.tabGroups.query({}); } catch { return []; }
  const { autoTitles = {} } = await chrome.storage.local.get('autoTitles'), now = Date.now();
  return list.map(g => {
    const members = tabs.filter(t => t.groupId === g.id);
    return { id: g.id, title: g.title || '', color: g.color, windowId: g.windowId, tabs: members.length,
      lastUsed: members.reduce((m, t) => Math.max(m, t.active ? now : (t.lastAccessed || 0)), 0),
      active: members.some(t => t.active), byTabloom: Boolean(autoTitles[g.id]) };
  });
}

// Remove groups (the tabs stay open). Duplicates in the same window are merged
// into the group that is kept. Removed tabs are left alone by automatic grouping.
async function cleanupGroups(m) {
  const tabs = await allTabs(), ids = new Set((m.ungroup || []).filter(Number.isInteger));
  const merges = (m.merge || []).filter(x => Number.isInteger(x?.from) && Number.isInteger(x?.to));
  const { leftAlone = [], autoTitles = {} } = await chrome.storage.local.get(['leftAlone', 'autoTitles']);
  const skip = new Set(leftAlone);
  let removed = 0, merged = 0, tabsMoved = 0;
  for (const { from, to } of merges) {
    const tabIds = tabs.filter(t => t.groupId === from).map(t => t.id);
    if (!tabIds.length) continue;
    try { await tabloomGroup({ groupId: to, tabIds }); merged++; tabsMoved += tabIds.length; delete autoTitles[from]; } catch { ids.add(from); }
  }
  for (const id of ids) {
    const tabIds = tabs.filter(t => t.groupId === id).map(t => t.id);
    if (!tabIds.length) continue;
    try { await chrome.tabs.ungroup(tabIds); removed++; tabIds.forEach(t => skip.add(t)); delete autoTitles[id]; } catch {}
  }
  await chrome.storage.local.set({ leftAlone: [...skip], autoTitles });
  cache.at = 0;
  return { removed, merged, tabsMoved };
}

async function savePatterns(p) { await chrome.storage.local.set({ patterns: prune(p) }); await markDirty(); }

// ───────── Sync between your computers (optional) ─────────
async function deviceId() {
  let { deviceId: id } = await chrome.storage.local.get('deviceId');
  if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); await chrome.storage.local.set({ deviceId: id }); }
  return id;
}
// Something changed here: send it shortly (batched, well inside Chrome's write limits).
async function markDirty() {
  if ((await settings()).syncMode !== 'sync') return;
  await chrome.storage.local.set({ syncDirty: true });
  chrome.alarms.create('syncpush', { delayInMinutes: 0.5 });
}
export async function pushSync() {
  const s = await settings();
  if (s.syncMode !== 'sync' || !chrome.storage.sync) return false;
  const snap = buildSnapshot(await loadPatterns(), s, await deviceId());
  const old = await chrome.storage.sync.get(null);
  const stale = Object.keys(old).filter(k => k.startsWith(SYNC_PREFIX) && !(k in snap));
  if (stale.length) await chrome.storage.sync.remove(stale);
  await chrome.storage.sync.set(snap);
  await chrome.storage.local.set({ syncDirty: false, syncAt: Date.now(), syncBytes: snapshotBytes(snap) });
  return true;
}
export async function pullSync() {
  const s = await settings();
  if (s.syncMode !== 'sync' || !chrome.storage.sync) return false;
  const snap = readSnapshot(await chrome.storage.sync.get(null));
  if (!snap || snap.meta.deviceId === await deviceId()) return false;
  const { syncDirty = false } = await chrome.storage.local.get('syncDirty');
  const merged = mergeSnapshot(await loadPatterns(), s, snap, { dirty: syncDirty });
  if (!merged.changed) return false;
  // Written directly (not via savePatterns) so a pull doesn't bounce straight back.
  await chrome.storage.local.set({ patterns: prune(normalizePatterns(merged.patterns)), settings: merged.settings, syncAt: Date.now() });
  cache.at = 0;
  return true;
}

// Tab → group cache, so closes made outside Tabloom (Ctrl+W, ×) can be learned.
let cache = { at: 0, map: new Map() };
async function groupMap(force = false) {
  if (force || Date.now() - cache.at > 30e3) {
    const s = await settings(), map = new Map();
    for (const g of classify(await live(), s.rules, 'smart', s.urlRules)) for (const t of g.tabs) map.set(t.id, g.name);
    cache = { at: Date.now(), map };
  }
  return cache.map;
}
const closingViaTabloom = new Set();

// Opt-in: learn how much you really use each group from Chrome's own history
// (last 30 days). Only runs if you granted the optional "history" permission.
const HISTORY_TTL = 6 * 36e5;
async function hasHistory() {
  try { return Boolean(await chrome.permissions?.contains({ permissions: ['history'] })) && Boolean(chrome.history); } catch { return false; }
}
async function syncHistory(force = false) {
  if (!(await hasHistory())) return false;
  const { historyAt = 0 } = await chrome.storage.local.get('historyAt');
  if (!force && Date.now() - historyAt < HISTORY_TTL) return false;
  const s = await settings(), now = Date.now(), start = now - 30 * 864e5;
  const p = await loadPatterns();
  for (const g of classify(await live(), s.rules, 'smart', s.urlRules)) {
    const hosts = [...new Set(g.tabs.map(t => { try { return new URL(t.url).hostname.replace(/^www\./, ''); } catch { return ''; } }).filter(Boolean))].slice(0, 6);
    const days = new Set(), pages = new Set();
    for (const h of hosts) {
      const items = await chrome.history.search({ text: h, startTime: start, maxResults: 1000 });
      for (const it of items) {
        let host = ''; try { host = new URL(it.url).hostname.replace(/^www\./, ''); } catch {}
        if (host !== h && !host.endsWith('.' + h)) continue;
        pages.add(it.url);
        if (it.lastVisitTime) days.add(new Date(it.lastVisitTime).toDateString());
      }
    }
    recordHistory(p, g.name, { days: days.size, pages: pages.size }, now);
  }
  await savePatterns(p);
  await chrome.storage.local.set({ historyAt: now });
  return true;
}

async function groupTabs(groups) {
  const current = new Map((await live()).map(t => [t.id, t]));
  for (const g of groups) {
    const windows = new Map();
    for (const saved of g.tabs) {
      const t = current.get(saved.id);
      if (!t || t.pinned) continue;
      if (!windows.has(t.windowId)) windows.set(t.windowId, new Set());
      windows.get(t.windowId).add(t.id);
    }
    for (const ids of windows.values()) {
      const id = await tabloomGroup({ tabIds: [...ids] });
      await chrome.tabGroups.update(id, { title: displayName(g.name), color: g.color, collapsed: true });
    }
  }
}

async function closeTabs(m) {
  const requested = new Set((m.ids || []).filter(Number.isInteger));
  if (!requested.size) return { closed: 0, failed: 0, tabs: [] };
  const s = await settings(), current = await live();
  // Re-read Chrome: stale, internal and incognito tab IDs must never be closed.
  const targets = current.filter(t => requested.has(t.id));
  const nameOf = new Map(), groupsBefore = classify(current, s.rules, 'smart', s.urlRules);
  for (const g of groupsBefore) for (const t of g.tabs) nameOf.set(t.id, g.name);
  // Close the visible tab last so Chrome doesn't flick through tabs that are about to go.
  targets.sort((a, b) => Number(a.active) - Number(b.active) || a.index - b.index);
  targets.forEach(t => closingViaTabloom.add(t.id));

  const ids = targets.map(t => t.id);
  // Chrome SAVES a tab group (bookmarks bar) when all its tabs are closed. Taking the
  // tabs out of their group first makes Chrome delete the emptied group instead, so
  // closing in Tabloom never leaves saved groups behind. Grouping alike tabs again
  // later simply creates a fresh group.
  const grouped = targets.filter(t => (t.groupId ?? -1) !== -1).map(t => t.id);
  if (grouped.length) { try { await chrome.tabs.ungroup?.(grouped); } catch { /* still close them */ } }
  try { if (ids.length) await chrome.tabs.remove(ids); }
  catch {
    // A tab may have vanished in the meantime; retry the rest one by one.
    for (const id of ids) { try { await chrome.tabs.remove(id); } catch { /* checked below */ } }
  }
  const stillOpen = new Set((await live()).map(t => t.id));
  const closed = targets.filter(t => !stillOpen.has(t.id));
  stillOpen.forEach(id => closingViaTabloom.delete(id));

  // Learn: one close per group. Idle time is only learned when the whole group
  // was cleared – closing one stray tab says little about the group as a whole.
  const now = Date.now(), accepted = new Set(m.accepted || []), byGroup = new Map(), size = new Map();
  for (const t of current) { const n = nameOf.get(t.id); if (n && !t.pinned) size.set(n, (size.get(n) || 0) + 1); }
  for (const t of closed) {
    const name = nameOf.get(t.id);
    if (!name) continue;
    const g = byGroup.get(name) || { last: 0, n: 0 };
    byGroup.set(name, { last: Math.max(g.last, lastUsed(t, now)), n: g.n + (t.pinned ? 0 : 1) });
  }
  if (byGroup.size) {
    const p = await loadPatterns();
    // Train the close model on the state *before* closing: groups you mostly
    // cleared are positives, untouched idle groups weak negatives. Positives are
    // remembered so Fortryd can take them back.
    const lastTrain = [];
    for (const g of groupsBefore) {
      if (g.tabs.some(t => t.active || t.audible)) continue;
      const n = byGroup.get(g.name)?.n || 0, total = size.get(g.name) || 0;
      if (total && n / total >= 0.5) {
        const step = trainGroup(p, g, 1, accepted.has(g.name) ? 1.5 : 1, now);
        if (step) lastTrain.push({ name: g.name, delta: step.delta, hit: step.hit, counted: step.counted, at: step.at });
      } else if (!n) trainGroup(p, g, 0, 0.1, now);
    }
    p.model.lastTrain = lastTrain;
    for (const [name, { last, n }] of byGroup) {
      const whole = n > 0 && n >= (size.get(name) || 0);
      recordClose(p, name, { now, accepted: accepted.has(name), idleMin: whole && last ? (now - last) / 6e4 : undefined });
    }
    await savePatterns(p);
  }
  cache.at = 0;
  return {
    closed: closed.length,
    failed: targets.length - closed.length,
    tabs: closed.map(t => ({ url: t.url, title: t.title, windowId: t.windowId, index: t.index, pinned: Boolean(t.pinned), group: nameOf.get(t.id) || null }))
  };
}

async function handle(m) {
  if (m.type === 'GET') {
    const tabs = await allTabs(), windowTabs = {};
    for (const t of tabs) windowTabs[t.windowId] = (windowTabs[t.windowId] || 0) + 1;
    // Refresh history stats in the background (queued after this reply).
    serial(() => syncHistory()).catch(() => {});
    // Every tab (incl. chrome:// and sleeping ones) for the RAM estimate.
    const memTabs = tabs.map(t => ({ url: t.url || '', discarded: Boolean(t.discarded), audible: Boolean(t.audible) }));
    const { syncAt = 0, syncBytes = 0 } = await chrome.storage.local.get(['syncAt', 'syncBytes']);
    return { settings: await settings(), tabs: tabs.filter(eligible), windowTabs, memTabs, patterns: await loadPatterns(), history: await hasHistory(), sync: { at: syncAt, bytes: syncBytes, available: Boolean(chrome.storage.sync) }, chromeGroups: await openGroups(tabs), purge: await purgeState() };
  }
  if (m.type === 'HISTORY_SYNC') return syncHistory(true);
  if (m.type === 'HISTORY_CLEAR') {
    const p = await loadPatterns(); clearHistory(p); await savePatterns(p);
    await chrome.storage.local.remove('historyAt'); return true;
  }
  if (m.type === 'SETTINGS') {
    const next = { ...await settings(), ...m.patch }; delete next.startup;
    if (!['off', 'now', '30', '60'].includes(next.autoMode)) next.autoMode = 'off';
    next.auto = next.autoMode !== 'off';
    await chrome.storage.local.set({ settings: next }); cache.at = 0;
    await syncAutoAlarm();
    if (m.patch?.autoMode && m.patch.autoMode !== 'off') await autoGroup();   // tidy new tabs right away
    if (m.patch?.syncMode === 'sync') { await pullSync(); await pushSync(); }   // join: take what the other PC knows, then share ours
    else if (!('syncMode' in (m.patch || {}))) await markDirty();
    return true;
  }
  if (m.type === 'GROUP') { await groupTabs(m.groups); return true; }
  if (m.type === 'CLOSE') return closeTabs(m);
  if (m.type === 'KEEP') {
    if (typeof m.key !== 'string') throw Error('Ugyldigt forslag');
    const p = await loadPatterns(), group = typeof m.group === 'string' ? m.group : undefined;
    // Remember exactly what this Behold changed, so Fortryd can take it back.
    const undo = { key: m.key, group, snoozeBefore: p.snooze[m.key] ?? null, keptBefore: group ? (p.groups[group]?.kept ?? null) : null, existed: group ? Boolean(p.groups[group]) : false, delta: null,
      nBefore: p.model.n, accBefore: p.model.acc, hitsBefore: p.model.hits || 0, missesBefore: p.model.misses || 0, logBefore: structuredClone(p.model.log || []), entryBefore: group && p.groups[group] ? structuredClone(p.groups[group]) : null };
    if (group) {
      // "Behold" is a strong "not done yet" for the group as it looks right now.
      const s = await settings(), g = classify(await live(), s.rules, 'smart', s.urlRules).find(x => x.name === group);
      // Only about *this* group (its own bias): keeping "Kode & teknologi" must
      // never make Gemini or any other group look less closable.
      if (g) undo.delta = trainGroup(p, g, 0, 4, Date.now(), { globalScale: 0 })?.delta || null;
    }
    recordKeep(p, m.key, { group, hours: 24 });
    p.model.lastKeep = undo;
    await savePatterns(p); return true;
  }
  if (m.type === 'UNKEEP') {
    // Fortryd after Behold: suggestion comes back and nothing was learned.
    const p = await loadPatterns(), u = p.model.lastKeep;
    if (typeof m.key !== 'string') throw Error('Ugyldigt forslag');
    if (!u || u.key !== m.key) {
      // Nothing recorded to roll back: at least bring the suggestion back.
      delete p.snooze[m.key]; await savePatterns(p); return 'partial';
    }
    // Exact restore: weights, how much the model has seen, and the group's stats –
    // so the suggestion gets the very same score (and place) as before.
    if (u.delta) untrain(p, u.delta);
    if (u.nBefore != null) p.model.n = u.nBefore;
    if ('accBefore' in u) p.model.acc = u.accBefore;
    if ('hitsBefore' in u) { p.model.hits = u.hitsBefore; p.model.misses = u.missesBefore; }
    if (u.logBefore) p.model.log = u.logBefore;
    if (u.group) {
      if (!u.existed) delete p.groups[u.group];
      else if (u.entryBefore) p.groups[u.group] = u.entryBefore;
      else if (p.groups[u.group]) p.groups[u.group].kept = Math.max(0, p.groups[u.group].kept - 1);
    }
    if (u.snoozeBefore == null) delete p.snooze[u.key]; else p.snooze[u.key] = u.snoozeBefore;
    p.model.lastKeep = null;
    await savePatterns(p); return true;
  }
  if (m.type === 'UNDO') {
    const p = await loadPatterns(), names = new Set((m.groups || []).filter(x => typeof x === 'string'));
    // Take back the positive lesson from the close that was undone.
    for (const { name, delta, hit, counted, at } of p.model.lastTrain) if (names.has(name)) {
      untrain(p, delta);
      // An undone close wasn't a real decision: take it out of the score too.
      if (counted) { if (hit) p.model.hits = Math.max(0, (p.model.hits || 0) - 1); else p.model.misses = Math.max(0, (p.model.misses || 0) - 1); }
      p.model.log = (p.model.log || []).filter(l => !(l.name === name && l.at === at));
    }
    p.model.lastTrain = [];
    for (const name of names) recordUndo(p, name);
    await savePatterns(p); return true;
  }
  if (m.type === 'CLEANUP_GROUPS') return cleanupGroups(m);
  if (m.type === 'PURGE_MODE') {
    // Clean-up mode for SAVED groups: Chrome gives extensions no access to closed,
    // saved groups – but it does tell us when one is opened. While this mode is on,
    // every group that opens is dissolved (deleting it) and its just-opened tabs closed.
    const on = Boolean(m.on), minutes = Math.min(Math.max(Number(m.minutes) || 10, 1), 30);
    await chrome.storage.local.set({ purgeUntil: on ? Date.now() + minutes * 6e4 : 0, purgeClose: m.close !== false, ...(on ? { purgeCount: 0 } : {}) });
    return purgeState();
  }
  if (m.type === 'FORGET_GROUPS') {
    // Forget learned categories: their stats, their own weight and any Behold-pause.
    const p = await loadPatterns();
    for (const name of (m.names || []).filter(x => typeof x === 'string')) { delete p.groups[name]; delete p.model.w['g:' + name]; delete p.snooze['group:' + name]; }
    await savePatterns(p); return true;
  }
  if (m.type === 'FORGET') { await chrome.storage.local.set({ patterns: emptyPatterns() }); return true; }
  throw Error('Ukendt handling');
}

// Green number on the toolbar icon – only while Tabloom has suggestions for you.
export async function updateBadge() {
  try {
    const s = await settings();
    let n = 0;
    if (s.suggest) {
      const groups = classify(await live(), s.rules, 'smart', s.urlRules);
      n = recommend(groups, await loadPatterns()).length;
    }
    await chrome.action?.setBadgeText({ text: n ? String(n) : '' });
    if (n) {
      await chrome.action?.setBadgeBackgroundColor({ color: '#5fb37d' });
      await chrome.action?.setBadgeTextColor?.({ color: '#0c1a10' });
    }
    await chrome.action?.setTitle?.({ title: n ? `Tabloom · ${n} ${n === 1 ? 'forslag' : 'forslag'} til oprydning` : 'Tabloom' });
    return n;
  } catch { return 0; }
}

chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  serial(() => handle(m)).then(data => reply({ ok: true, data }), e => reply({ ok: false, error: e.message }));
  if (m?.type !== 'GET') serial(() => updateBadge()).catch(() => {});
  return true;
});
chrome.runtime.onInstalled.addListener(() => serial(async () => {
  await chrome.storage.local.set({ settings: await settings() });
  await chrome.storage.local.remove(['session', 'previous', 'plan', 'awaitingWindow']);
}));

// No startup or window listeners: Chrome alone manages session restoration.
function schedule() { cache.at = 0; chrome.alarms.create('regroup', { delayInMinutes: .1 }); }
chrome.tabs.onCreated.addListener(schedule);
chrome.tabs.onUpdated.addListener((_id, c) => { if (c.status === 'complete' || c.title || c.url) schedule(); });
chrome.tabs.onActivated?.addListener(({ tabId }) => serial(async () => {
  const name = (await groupMap()).get(tabId) ?? (await groupMap(true)).get(tabId);
  if (!name) return;
  const p = await loadPatterns(); recordUse(p, name); await savePatterns(p);
}));
chrome.tabs.onRemoved.addListener((id, info) => {
  if (closingViaTabloom.delete(id) || info.isWindowClosing) return;
  const name = cache.map.get(id);
  if (name) serial(async () => { const p = await loadPatterns(); recordClose(p, name); await savePatterns(p); });
  schedule();
});
chrome.alarms.onAlarm.addListener(a => {
  // 'regroup' fires shortly after tab changes; it only groups when you chose "Straks".
  if (a.name === 'regroup') serial(async () => {
    await groupMap(true);
    if ((await settings()).autoMode === 'now') await autoGroup();
  });
  if (a.name === 'autogroup') serial(() => autoGroup());
  if (a.name === 'regroup' || a.name === 'badge') serial(() => updateBadge());
});
serial(() => syncAutoAlarm()).catch(() => {});
// Suggestions appear as tabs go idle, so re-check every 10 minutes (and after tab changes).
chrome.alarms.create('badge', { periodInMinutes: 10 });
serial(() => updateBadge()).catch(() => {});

// ───────── Clean-up mode: delete saved tab groups as you open them ─────────
export async function purgeState() {
  const { purgeUntil = 0, purgeCount = 0, purgeClose = true } = await chrome.storage.local.get(['purgeUntil', 'purgeCount', 'purgeClose']);
  return { on: purgeUntil > Date.now(), until: purgeUntil, count: purgeCount, close: purgeClose };
}
const wait = ms => new Promise(res => setTimeout(res, ms));
export async function purgeGroup(group, { delay = 1200 } = {}) {
  const st = await purgeState();
  if (!st.on || !group || group.id == null) return false;
  if (isOwnGroup(group.id)) return false;                       // made by Tabloom, not opened by you
  // A saved group opens first, then its tabs arrive: give them a moment.
  let ids = [];
  for (let i = 0; i < 4 && !ids.length; i++) {
    if (delay) await wait(delay);
    ids = (await allTabs()).filter(t => t.groupId === group.id).map(t => t.id);
  }
  if (!ids.length || isOwnGroup(group.id)) return false;
  const { autoTitles = {} } = await chrome.storage.local.get('autoTitles');
  if (autoTitles[group.id]) return false;
  try { await chrome.tabs.ungroup(ids); } catch { return false; }   // an empty group is deleted
  if (st.close) {
    // Close the tabs that opened with it – but never a window's last tabs.
    const all = await allTabs(), win = all.find(t => ids.includes(t.id))?.windowId;
    const others = all.filter(t => t.windowId === win && !ids.includes(t.id));
    if (others.length) { ids.forEach(id => closingViaTabloom.add(id)); try { await chrome.tabs.remove(ids); } catch {} }
  }
  const { purgeCount = 0 } = await chrome.storage.local.get('purgeCount');
  await chrome.storage.local.set({ purgeCount: purgeCount + 1 });
  return true;
}
chrome.tabGroups?.onCreated?.addListener(g => { purgeGroup(g).catch(() => {}); });

// Another computer shared something: merge it in.
chrome.storage.onChanged?.addListener((changes, area) => {
  if (area === 'sync' && changes[SYNC_PREFIX + 'meta']) serial(() => pullSync()).catch(() => {});
});
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'syncpush') serial(() => pushSync()).catch(() => {}); });
serial(() => pullSync()).catch(() => {});
