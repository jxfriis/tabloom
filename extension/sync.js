// Sync between your computers through chrome.storage.sync (your Google account –
// no server of ours). Chrome allows ~100 KB in total and 8 KB per item, so we
// send a compact snapshot, split into small keys, and merge on arrival.
//
// Pure functions only; background.js does the reading/writing.

export const SYNC_PREFIX = 'tb_';
const MAX_GROUPS = 150, PER_CHUNK = 35, LOG_KEEP = 20;
const r3 = v => (typeof v === 'number' && isFinite(v) ? Math.round(v * 1000) / 1000 : v ?? null);

// What we share: the model, a compact per-group profile, recent guesses and the
// settings that describe *how you want Tabloom to behave* (not which mode this PC syncs in).
export function buildSnapshot(patterns, settings, deviceId, now = Date.now()) {
  const m = patterns.model || {};
  const groups = Object.entries(patterns.groups || {})
    .sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0)).slice(0, MAX_GROUPS)
    .map(([name, e]) => [name, r3(e.uses), r3(e.closes), r3(e.accepted), r3(e.kept), r3(e.idleAtClose), r3(e.gap), e.lastUse || 0, e.updated || 0, r3(m.w?.['g:' + name] ?? null)]);   // its learned weight travels with it
  const out = {
    [SYNC_PREFIX + 'meta']: { v: 1, deviceId, at: now, chunks: Math.ceil(groups.length / PER_CHUNK) },
    // Shared weights only; each group's own weight travels in its row above.
    [SYNC_PREFIX + 'model']: { w: Object.fromEntries(Object.entries(m.w || {}).filter(([k]) => !k.startsWith('g:')).map(([k, v]) => [k, r3(v)])), n: r3(m.n || 0), acc: r3(m.acc), hits: m.hits || 0, misses: m.misses || 0, pv: m.pv },
    [SYNC_PREFIX + 'log']: (m.log || []).slice(0, LOG_KEEP),
    [SYNC_PREFIX + 'settings']: { suggest: settings.suggest, autoMode: settings.autoMode, rules: settings.rules || {}, urlRules: settings.urlRules || {} }
  };
  for (let i = 0; i * PER_CHUNK < groups.length; i++) out[SYNC_PREFIX + 'g' + i] = groups.slice(i * PER_CHUNK, (i + 1) * PER_CHUNK);
  return out;
}

export function readSnapshot(items) {
  const meta = items[SYNC_PREFIX + 'meta'];
  if (!meta) return null;
  const groups = [];
  for (let i = 0; i < (meta.chunks || 0); i++) groups.push(...(items[SYNC_PREFIX + 'g' + i] || []));
  return { meta, model: items[SYNC_PREFIX + 'model'] || null, log: items[SYNC_PREFIX + 'log'] || [], settings: items[SYNC_PREFIX + 'settings'] || null, groups };
}

// Merge another computer's snapshot into ours.
// - Per group: the more recently updated profile wins (this PC's hour-of-day stats are kept).
// - Model, guesses and settings: theirs, unless this PC has changes it hasn't sent yet
//   (then ours wins and will be sent next – so both computers converge).
export function mergeSnapshot(patterns, settings, snap, { dirty = false } = {}) {
  const p = structuredClone(patterns), s = structuredClone(settings);
  if (!snap) return { patterns: p, settings: s, changed: false };
  let changed = false;
  p.model = p.model || { w: {} }; p.model.w = p.model.w || {};
  for (const [name, uses, closes, accepted, kept, idleAtClose, gap, lastUse, updated, gw] of snap.groups) {
    const mine = p.groups[name];
    if (mine && (mine.updated || 0) >= updated) continue;
    if (gw == null) delete p.model.w['g:' + name]; else p.model.w['g:' + name] = gw;
    p.groups[name] = { ...(mine || { hours: Array(24).fill(0) }), uses: uses || 0, closes: closes || 0, accepted: accepted || 0, kept: kept || 0, idleAtClose, gap, lastUse: Math.max(lastUse || 0, mine?.lastUse || 0), updated };
    changed = true;
  }
  if (!dirty && snap.model) {
    const groupW = Object.fromEntries(Object.entries(p.model.w || {}).filter(([k]) => k.startsWith('g:')));
    p.model = { ...(p.model || {}), ...snap.model, w: { ...snap.model.w, ...groupW }, log: snap.log || [], lastTrain: [], lastKeep: null };
    changed = true;
  }
  if (!dirty && snap.settings) {
    for (const k of ['suggest', 'autoMode', 'rules', 'urlRules']) if (snap.settings[k] !== undefined) s[k] = snap.settings[k];
    s.auto = s.autoMode && s.autoMode !== 'off';
    changed = true;
  }
  return { patterns: p, settings: s, changed };
}

export function snapshotBytes(snap) { return new TextEncoder().encode(JSON.stringify(snap)).length; }
