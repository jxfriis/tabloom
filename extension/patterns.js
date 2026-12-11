// Local pattern learning and close prediction. Everything here is pure and runs
// on data stored in chrome.storage.local; nothing leaves the browser.
//
// Per group (decayed with a half-life, so old habits fade):
//   uses        – visits (one per 5-minute burst of activity)
//   hours[24]   – when in the day you use it
//   gap         – typical time (min) before you come back to it
//   closes      – times you closed it (in Chrome or in Tabloom)
//   accepted    – Tabloom suggestions you acted on
//   kept        – suggestions you rejected ("Behold") or undid
//   idleAtClose – typical idle time (min) at which you clean it up
//
// On top sits a small online logistic-regression model that predicts
// P(you close this group now). It starts from hand-tuned priors (so it is
// useful on day one) and is trained on every Luk / Behold / Fortryd you make,
// with L2 regularisation pulling it back towards the priors.

export const HALF_LIFE_DAYS = 10;
const MIN = 6e4, HOUR = 36e5, DAY = 864e5;
const USE_BURST = 5 * MIN;
// "Normal" idle time (min) before you've taught it anything, by kind of group.
// Platforms you return to and study/reference material get far more patience.
const KIND_REF = { platform: 1440, study: 2880, site: 360, topic: 240 };
const OLD_TAB = 7 * DAY;            // forgotten single tabs
const COUNTS = ['uses', 'closes', 'accepted', 'kept'];
export const SUGGEST_AT = 0.5;      // probability needed for a group suggestion
// Never suggest before a group has rested at least this long, nor before half of
// your usual clean-up time – a confident model must still not nag right away.
export function minIdle(e, kind) { return Math.max(15, 0.5 * refIdle(e, kind)); }

// Prior weights. Calibrated so an unknown group idle ~5 h is ≈55 %, idle 30 min ≈8 %.
// Bumped whenever PRIOR changes, so stored models re-base on the new priors
// (keeping what they learned per group).
export const PRIOR_VERSION = 3;
export const PRIOR = {
  bias: -2.0, idle: 0.6, overdue: 0.9, closeRate: 3.0, uses: -0.4, tabs: 0.1, hour: -1.5, dup: 1.0,
  kPlatform: -1.0, kStudy: -1.6, kSite: 0,      // kind of group (topic = baseline)
  histDays: -2.2, histPages: -0.2,                // from browser history, if you allowed it
  familiar: -0.9,   // used on many different days → a fixture you keep (OneDrive, mail …)
  novel: 1.0        // a site/subject you have never been seen using, left alone a while → a one-off
};

export function emptyModel() { return { w: { ...PRIOR }, n: 0, acc: null, hits: 0, misses: 0, log: [], lastTrain: [], pv: PRIOR_VERSION }; }
export function emptyPatterns() { return { v: 2, groups: {}, snooze: {}, model: emptyModel() }; }

export function normalizePatterns(p) {
  const out = emptyPatterns();
  if (p && typeof p === 'object') {
    if (p.groups && typeof p.groups === 'object') out.groups = { ...p.groups };
    if (p.snooze && typeof p.snooze === 'object') out.snooze = { ...p.snooze };
    if (p.model && typeof p.model === 'object' && p.model.w) {
      const stale = p.model.pv !== PRIOR_VERSION;
      // Old priors: keep only the learned per-group biases, take new global weights.
      const kept = stale ? Object.fromEntries(Object.entries(p.model.w).filter(([k]) => k.startsWith('g:'))) : p.model.w;
      out.model = { ...emptyModel(), ...p.model, pv: PRIOR_VERSION, w: { ...PRIOR, ...kept }, lastTrain: Array.isArray(p.model.lastTrain) ? p.model.lastTrain : [] };
    }
  }
  return out;
}

function entry(p, name) {
  return (p.groups[name] ??= { uses: 0, closes: 0, accepted: 0, kept: 0, idleAtClose: null, gap: null, hours: Array(24).fill(0), lastUse: 0, updated: 0 });
}

function decayed(e, now) {
  const dt = Math.max(0, now - (e.updated || now));
  const f = Math.pow(0.5, dt / (HALF_LIFE_DAYS * DAY));
  const copy = { ...e };
  for (const k of COUNTS) copy[k] = (e[k] || 0) * f;
  copy.hours = (Array.isArray(e.hours) && e.hours.length === 24 ? e.hours : Array(24).fill(0)).map(v => v * f);
  copy.updated = now;
  return copy;
}

function touch(p, name, now) { const e = decayed(entry(p, name), now); p.groups[name] = e; return e; }

export function recordUse(p, name, now = Date.now()) {
  if (!name) return p;
  const e = touch(p, name, now);
  if (now - (e.lastUse || 0) > USE_BURST) {
    // How long until you came back: a log-space moving average of return gaps.
    if (e.lastUse) {
      const gap = Math.min((now - e.lastUse) / MIN, 14 * 1440);
      e.gap = e.gap ? Math.exp(0.7 * Math.log(e.gap) + 0.3 * Math.log(gap)) : gap;
    }
    e.uses += 1;
    // Distinct days of use (last 45): “fast” groups recur day after day.
    const today = Math.floor(now / DAY);
    e.days = [...new Set([...(Array.isArray(e.days) ? e.days : []), today])].filter(d => d > today - 45).slice(-45);
    e.hours[new Date(now).getHours()] += 1;
  }
  e.lastUse = now;
  return p;
}

// idleMin is only given for deliberate clean-ups (closes made in Tabloom). A tab
// closed with Ctrl+W while being read says nothing about when to suggest a clean-up.
export function recordClose(p, name, { now = Date.now(), idleMin, accepted = false } = {}) {
  if (!name) return p;
  const e = touch(p, name, now);
  e.closes += 1;
  if (accepted) e.accepted += 1;
  if (Number.isFinite(idleMin) && idleMin >= 0) {
    const v = Math.min(idleMin, 14 * 24 * 60);
    e.prevIdle = e.idleAtClose;
    e.idleAtClose = e.idleAtClose == null ? v : e.idleAtClose * 0.7 + v * 0.3;
  }
  return p;
}

export function recordKeep(p, key, { now = Date.now(), group, hours = 12 } = {}) {
  if (group) touch(p, group, now).kept += 1;
  p.snooze[key] = now + hours * HOUR;
  return p;
}

export function recordUndo(p, name, now = Date.now()) {
  const e = touch(p, name, now);
  e.closes = Math.max(0, e.closes - 1);
  e.accepted = Math.max(0, e.accepted - 1);
  e.kept += 1;
  if ('prevIdle' in e) { e.idleAtClose = e.prevIdle; delete e.prevIdle; }
  p.snooze['group:' + name] = now + 12 * HOUR;
  return p;
}

// Usage seen in Chrome's history over the last 30 days (only if you allowed it).
export function recordHistory(p, name, { days, pages }, now = Date.now()) {
  if (!name) return p;
  const e = touch(p, name, now);
  e.hist = { days: Math.max(0, Math.min(30, days | 0)), pages: Math.max(0, pages | 0), at: now };
  return p;
}
export function clearHistory(p) { for (const e of Object.values(p.groups)) delete e.hist; return p; }

export function prune(p, now = Date.now(), max = 300) {
  for (const [k, until] of Object.entries(p.snooze)) if (until <= now) delete p.snooze[k];
  const entries = Object.entries(p.groups).filter(([, e]) => now - (e.updated || 0) < 120 * DAY);
  entries.sort((a, b) => (b[1].updated || 0) - (a[1].updated || 0));
  p.groups = Object.fromEntries(entries.slice(0, max));
  if (p.model?.w) for (const k of Object.keys(p.model.w)) if (k.startsWith('g:') && (!p.groups[k.slice(2)] || Math.abs(p.model.w[k]) < 0.01)) delete p.model.w[k];
  return p;
}

export function lastUsed(t, now = Date.now()) {
  if (t.active) return now;
  return Number.isFinite(t.lastAccessed) ? t.lastAccessed : 0;
}

export function groupLastUsed(g, now = Date.now()) {
  return g.tabs.reduce((m, t) => Math.max(m, lastUsed(t, now)), 0);
}

export function formatAge(ms) {
  if (!ms || ms < 0) return '';
  const m = ms / MIN;
  if (m < 1) return 'nu';
  if (m < 60) return `${Math.round(m)} min`;
  if (m < 48 * 60) return `${Math.round(m / 60)} t`;
  return `${Math.round(m / 1440)} d`;
}

export function normalizeUrl(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|ref$|si$)/i.test(k)) u.searchParams.delete(k);
    const s = u.origin.replace('://www.', '://') + u.pathname.replace(/\/+$/, '') + (u.search || '');
    return s.toLowerCase();
  } catch { return String(url || ''); }
}

// How a group's learned profile reads to a human (used in settings).
export function describe(e) {
  if (!e) return '';
  const disposable = (e.closes + 2 * e.accepted) / (e.closes + 2 * e.accepted + 2 * e.kept + 1);
  if (e.kept >= 1.5 && disposable < 0.4) return 'Du beholder den normalt';
  if (e.closes + e.accepted >= 2 && disposable >= 0.6) return 'Du lukker den tit';
  if (e.uses >= 6) return 'Bruges ofte';
  return 'Lærer stadig';
}

// ───────── Model ─────────

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sigmoid = z => 1 / (1 + Math.exp(-z));

// The idle time that is "normal" for this group: when you usually clean it up,
// else how long you usually stay away before returning, else a default.
export function refIdle(e, kind = 'topic') {
  if (e?.idleAtClose != null) return clamp(e.idleAtClose, 10, 3 * 1440);
  if (e?.gap && e.uses >= 3) return clamp(e.gap * 1.5, 20, 3 * 1440);
  return KIND_REF[kind] ?? KIND_REF.topic;
}

// What kind of group is this? Derived from how the classifier formed it and its name.
const STUDY = /studie|opgave|eksamen|kursus|undervis|lektie|læring|research|anvisning|bog|bøger|træ & konstruktion|byggeri|arkitektur|wiki|manual|dokumentation/i;
export function groupKind(g) {
  const why = g?.reason || '';
  if (STUDY.test(g?.name || '') || /Anvisninger|Faglig kilde|faglige kilde/.test(why)) return 'study';
  if (why === 'Samme platform') return 'platform';
  if (why === 'Samme website' || why === 'Dit valg') return 'site';
  return 'topic';
}

// On how many different days (of the last 45) you used the group.
export function useDays(e, now = Date.now()) {
  if (!e || !Array.isArray(e.days)) return 0;
  const today = Math.floor(now / DAY);
  return e.days.filter(d => d > today - 45).length;
}

function featuresAt(name, idleMin, tabCount, dupShare, e, now, kind = 'topic') {
  const c = e ? e.closes + 2 * e.accepted : 0, k = e ? 2 * e.kept : 0;
  let hour = 0;
  if (e?.hours && e.uses >= 3) {
    const h = new Date(now).getHours(), tot = e.hours.reduce((a, b) => a + b, 0);
    if (tot > 0) hour = (e.hours[(h + 23) % 24] + e.hours[h] + e.hours[(h + 1) % 24]) / tot - 3 / 24;
  }
  return {
    bias: 1,
    idle: Math.log1p(idleMin / 60),                                       // how long since you used it
    overdue: clamp(Math.log((idleMin + 10) / (refIdle(e, kind) + 10)), -3, 3), // …compared with your habit for it
    closeRate: (c + 1) / (c + k + 2) - 0.5,                               // do you close or keep it?
    uses: Math.log1p(e?.uses || 0),                                       // how much you rely on it
    tabs: Math.log1p(tabCount) - Math.LN2,
    hour,                                                                 // is this its usual time of day?
    dup: dupShare,
    kPlatform: kind === 'platform' ? 1 : 0,
    kStudy: kind === 'study' ? 1 : 0,
    kSite: kind === 'site' ? 1 : 0,
    // Browser history (opt-in): on how many of the last 30 days, and how many pages.
    histDays: e?.hist ? Math.min(e.hist.days, 30) / 30 : 0,
    histPages: e?.hist ? Math.log1p(e.hist.pages) : 0,
    familiar: Math.log1p(useDays(e, now)),
    // A one-off: a site or subject with (almost) no history here, more so the longer
    // it has been left alone (full weight after 12 h). Platforms/study sources never count.
    novel: (kind === 'site' || kind === 'topic') && (e?.uses || 0) < 2 && !(e?.hist?.days > 2) ? Math.min(1, idleMin / 720) : 0,
    ['g:' + name]: 1                                                      // learned per-group bias
  };
}

// Features for a group as it is right now, or null if it can't be judged.
export function features(g, patterns, now = Date.now()) {
  const tabs = g.tabs.filter(t => !t.pinned);
  if (!tabs.length) return null;
  const last = tabs.reduce((m, t) => Math.max(m, lastUsed(t, now)), 0);
  if (!last) return null;
  const raw = patterns?.groups?.[g.name];
  const e = raw ? decayed(raw, now) : null;
  const urls = tabs.map(t => normalizeUrl(t.url));
  return featuresAt(g.name, (now - last) / MIN, tabs.length, 1 - new Set(urls).size / urls.length, e, now, groupKind(g));
}

function dot(w, x) { let z = 0; for (const k in x) z += (w[k] ?? PRIOR[k] ?? 0) * x[k]; return z; }

export function predictX(patterns, x) { return sigmoid(dot(normalizePatterns(patterns).model.w, x)); }

// P(close now) plus the per-feature contributions, for explanations.
export function predict(g, patterns, now = Date.now()) {
  const x = features(g, patterns, now);
  if (!x) return null;
  const w = normalizePatterns(patterns).model.w;
  const parts = {};
  for (const k in x) parts[k] = (w[k] ?? PRIOR[k] ?? 0) * x[k];
  return { p: sigmoid(dot(w, x)), x, parts };
}

// One SGD step on a labelled example. label: 1 = closed, 0 = kept.
// `globalScale` < 1 keeps a lesson mostly about this one group (its own `g:` bias)
// instead of shifting the shared weights that rank every other group.
// Shared weights learn slowly (0.2 by default): a single close or keep is
// mostly evidence about that one group, not about how you treat every group.
// What you do with ONE group is the strongest evidence about that group: its own
// bias learns twice as fast as before, so one or two closes clearly shift it.
const GROUP_LR = 2;
export function train(p, x, label, weight = 1, { globalScale = 0.2 } = {}) {
  const m = p.model ??= emptyModel();
  const pr = sigmoid(dot(m.w, x));
  const hit = (pr >= 0.5) === (label === 1) ? 1 : 0;
  // Only real decisions are scored (a close, a Behold) – not the weak "untouched"
  // signals, which would inflate the success rate.
  const counted = weight >= 1;
  if (counted) { m.acc = m.acc == null ? hit : m.acc * 0.9 + hit * 0.1; if (hit) m.hits = (m.hits || 0) + 1; else m.misses = (m.misses || 0) + 1; }
  // A group-only lesson (globalScale 0, e.g. Behold) isn't general experience,
  // so it must not sharpen every other group's percentage via `confidence`.
  if (globalScale > 0) m.n += weight;
  const lr = 0.3 / Math.sqrt(1 + m.n / 8);
  const g = (label - pr) * weight, before = { ...m.w };
  for (const k in x) m.w[k] = (m.w[k] ?? PRIOR[k] ?? 0) + lr * g * x[k] * (k.startsWith('g:') ? GROUP_LR : globalScale);
  for (const k in m.w) m.w[k] = clamp(m.w[k] - lr * 0.02 * (m.w[k] - (PRIOR[k] ?? 0)), k.startsWith('g:') ? -3 : -8, k.startsWith('g:') ? 3 : 8);
  // Exact change, so Fortryd can take this lesson back precisely.
  const delta = {};
  for (const k in m.w) { const d = m.w[k] - (before[k] ?? PRIOR[k] ?? 0); if (d) delta[k] = d; }
  return { pr, delta, hit: Boolean(hit), counted };
}

// Reverse a training step (used by Fortryd).
export function untrain(p, delta) {
  const m = p.model ??= emptyModel();
  for (const k in delta || {}) m.w[k] = (m.w[k] ?? PRIOR[k] ?? 0) - delta[k];
  return p;
}

export function trainGroup(p, g, label, weight = 1, now = Date.now(), opts) {
  const x = features(g, p, now);
  if (!x) return null;
  const { pr, delta, hit, counted } = train(p, x, label, weight, opts);
  // Keep the last 50 scored decisions so you can see exactly what it guessed.
  if (counted) p.model.log = [{ at: now, name: g.name, p: Math.round(pr * 100) / 100, label, hit }, ...(p.model.log || [])].slice(0, 50);
  return { x, delta, hit, counted, at: now };
}

// After how much idle time (min) the model would start suggesting this group.
export function threshold(e, patterns = emptyPatterns(), name = '_', now = Date.now(), kind = 'topic') {
  const p = normalizePatterns(patterns);
  const de = e ? decayed(e, now) : null;
  for (let m = minIdle(de, kind); m < 30 * 1440; m *= 1.15) {
    if (predictX(p, featuresAt(name, m, 2, 0, de, now, kind)) >= SUGGEST_AT) return m;
  }
  return 30 * 1440;
}

// How likely you are to close this group once it has rested `idleMin` (default:
// a day), as the model sees it now – used by the radar chart in settings.
export function closeChanceAfter(e, patterns, name, kind = 'topic', idleMin = 1440, now = Date.now()) {
  const p = normalizePatterns(patterns), de = e ? decayed(e, now) : null;
  const raw = predictX(p, featuresAt(name, idleMin, 2, 0, de, now, kind));
  return 0.5 + (raw - 0.5) * confidence(p, de);
}

export function modelStats(patterns) {
  const m = normalizePatterns(patterns).model;
  const hits = m.hits || 0, misses = m.misses || 0, total = hits + misses;
  return { examples: Math.round(m.n), accuracy: m.acc, hits, misses, total, rate: total ? hits / total : null, log: Array.isArray(m.log) ? m.log : [] };
}

function explain(pred, e, idleMs, kind) {
  const r = [`Ikke brugt i ${formatAge(idleMs)}`];
  const { parts, x } = pred;
  if (e && (e.idleAtClose != null || e.uses >= 3) && x.overdue > 0.4 && parts.overdue > 0.25) {
    const ref = refIdle(e, kind);
    r.push(e.idleAtClose != null ? `du rydder normalt op efter ${formatAge(ref * MIN)}` : `du vender normalt tilbage inden for ${formatAge(ref * MIN)}`);
  }
  if (parts.closeRate > 0.5) r.push('du lukker den tit');
  if (parts.novel > 0.4) r.push('ny side, du ikke er vendt tilbage til');
  if (parts.hour < -0.2) r.push('ikke dens sædvanlige tidspunkt');
  if (parts.dup > 0.2) r.push('har dubletter');
  const gb = Object.entries(parts).find(([k]) => k.startsWith('g:'));
  if (gb && gb[1] > 0.3 && r.length < 3) r.push('lært af dine valg');
  // What holds it back (shown in the Smart-sort tooltip for low scores).
  if (e?.hist && parts.histDays < -0.5) r.push(`brugt ${Math.round(e.hist.days)} af de sidste 30 dage`);
  else if (useDays(e) >= 3 && parts.familiar < -0.8) r.push(`brugt på ${useDays(e)} forskellige dage`);
  else if (kind === 'study') r.push('studiekilde – får længere tid');
  else if (kind === 'platform' && pred.p < SUGGEST_AT) r.push('en side du vender tilbage til');
  return r.slice(0, 3).join(' · ');
}

// 0.5 … 1: how much the model has seen. History for the group counts as full knowledge.
export function confidence(p, e) {
  if (e?.hist) return 1;
  const own = e ? e.uses + e.closes + e.accepted + e.kept : 0;
  return clamp(0.5 + 0.015 * (p.model?.n || 0) + 0.12 * own, 0.5, 1);
}

// Probability per group (name → {p, reason}); null p for groups that can't be closed now.
export function scoreGroups(groups, patterns = emptyPatterns(), now = Date.now()) {
  const p = normalizePatterns(patterns), out = new Map();
  for (const g of groups) {
    if (g.tabs.some(t => t.active || t.audible)) { out.set(g.name, { p: 0, reason: 'I brug lige nu' }); continue; }
    const pred = predict(g, p, now);
    if (!pred) { out.set(g.name, { p: null, reason: '' }); continue; }
    const e = p.groups[g.name] ? decayed(p.groups[g.name], now) : null;
    const idle = now - groupLastUsed(g, now), kind = groupKind(g);
    // Honest confidence: what the model knows about you overall and about this
    // group. Unknowns are pulled towards 50 %, so Smart ranks learned habits first.
    const conf = confidence(p, e);
    let prob = 0.5 + (pred.p - 0.5) * conf;
    // You just said "Behold": it sinks in Smart sort for as long as that lasts.
    if ((p.snooze['group:' + g.name] || 0) > now) {
      out.set(g.name, { p: Math.min(prob, 0.1), raw: pred.p, conf, kind, kept: true, ready: false, reason: 'Du valgte Behold' });
      continue;
    }
    out.set(g.name, { p: prob, raw: pred.p, conf, kind, ready: idle / MIN >= minIdle(e, kind), reason: explain({ ...pred, p: prob }, e, idle, kind) });
  }
  return out;
}

export function recommend(groups, patterns = emptyPatterns(), { now = Date.now(), limit = 3, scores } = {}) {
  const p = normalizePatterns(patterns);
  const snoozed = key => (p.snooze[key] || 0) > now;
  const out = [], taken = new Set();
  const all = groups.flatMap(g => g.tabs.map(t => ({ t, g })));

  // 1. Duplicates: same page open more than once. Keep the one in use most recently.
  const byUrl = new Map();
  for (const x of all) {
    const k = normalizeUrl(x.t.url);
    if (!byUrl.has(k)) byUrl.set(k, []);
    byUrl.get(k).push(x);
  }
  const dupes = [];
  for (const list of byUrl.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => Number(b.t.pinned) - Number(a.t.pinned) || lastUsed(b.t, now) - lastUsed(a.t, now));
    for (const x of list.slice(1)) if (!x.t.active && !x.t.pinned && !x.t.audible) dupes.push(x.t.id);
  }
  if (dupes.length && !snoozed('dupes')) {
    out.push({ key: 'dupes', kind: 'dupes', name: 'Dubletter', color: 'grey', ids: dupes, score: 2,
      reason: dupes.length === 1 ? 'Samme side er åben to gange' : `${dupes.length} ekstra kopier af åbne sider` });
    dupes.forEach(id => taken.add(id));
  }

  // 2. Groups the model thinks you're done with, most likely first.
  const probs = scores || scoreGroups(groups, p, now);
  const ranked = groups
    .filter(g => !snoozed('group:' + g.name) && probs.get(g.name)?.ready && (probs.get(g.name)?.p ?? 0) >= SUGGEST_AT)
    .map(g => ({ g, ...probs.get(g.name) }))
    .sort((a, b) => b.p - a.p);
  for (const { g, p: prob, reason } of ranked) {
    if (out.length >= limit) break;
    const ids = g.tabs.filter(t => !t.pinned && !taken.has(t.id)).map(t => t.id);
    if (!ids.length) continue;
    out.push({ key: 'group:' + g.name, kind: 'group', name: g.name, color: g.color, ids, score: prob, p: prob,
      reason: `${reason} · ${Math.round(prob * 100)} %` });
    ids.forEach(id => taken.add(id));
  }

  // 3. Single forgotten tabs scattered in other groups.
  if (out.length < limit && !snoozed('old')) {
    const old = all.filter(({ t }) => !taken.has(t.id) && !t.pinned && !t.active && !t.audible && lastUsed(t, now) && now - lastUsed(t, now) > OLD_TAB).map(x => x.t.id);
    if (old.length >= 2) out.push({ key: 'old', kind: 'old', name: 'Glemte faner', color: 'grey', ids: old, score: 0.5,
      reason: `${old.length} faner ikke åbnet i over en uge` });
  }
  return out.slice(0, limit);
}
