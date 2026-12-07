// Reviews the user's open Chrome tab groups and Tabloom's learned categories,
// and says which ones look unused. Pure functions – background.js gathers data.
//
// Chrome gives extensions no access to *saved* (closed) tab groups in the
// bookmarks bar; only open groups can be listed and removed.

const DAY = 864e5, HOUR = 36e5;
const key = t => String(t || '').trim().toLocaleLowerCase('da-DK');

// groups: [{id, title, color, windowId, tabs, lastUsed, active, byTabloom}]
export function reviewGroups(groups, now = Date.now()) {
  const byTitle = new Map();
  for (const g of groups) {
    if (!key(g.title)) continue;
    if (!byTitle.has(key(g.title))) byTitle.set(key(g.title), []);
    byTitle.get(key(g.title)).push(g);
  }
  // Within each title, keep the biggest (then most recently used) group.
  const keeper = new Map();
  for (const [k, list] of byTitle) {
    if (list.length < 2) continue;
    keeper.set(k, [...list].sort((a, b) => b.tabs - a.tabs || (b.lastUsed || 0) - (a.lastUsed || 0))[0]);
  }
  return groups.map(g => {
    const reasons = [], idle = g.lastUsed ? now - g.lastUsed : Infinity, k = key(g.title);
    const keep = keeper.get(k), dupe = keep && keep.id !== g.id;
    if (dupe) reasons.push(keep.windowId === g.windowId ? 'Dublet – samles med den anden' : 'Dublet i et andet vindue');
    if (!g.active && idle >= 3 * DAY) reasons.push(`Ikke brugt i ${Math.round(idle / DAY)} d`);
    else if (!g.active && idle >= DAY) reasons.push(`Ikke brugt i ${Math.round(idle / HOUR)} t`);
    if (g.tabs <= 1) reasons.push('Kun 1 fane');
    if (!k) reasons.push('Uden navn');
    // Never recommend a group you're using right now.
    const recommend = !g.active && (dupe || idle >= 3 * DAY || (g.tabs <= 1 && idle >= DAY) || (!k && idle >= DAY));
    return { ...g, reasons, recommend, dupe: Boolean(dupe), mergeInto: dupe && keep.windowId === g.windowId ? keep.id : null };
  }).sort((a, b) => Number(b.recommend) - Number(a.recommend) || (a.lastUsed || 0) - (b.lastUsed || 0));
}

// Learned categories Tabloom keeps in memory. Suggest forgetting those that are
// not open now and haven't been used for two weeks.
export function reviewLearned(patterns, openNames = new Set(), now = Date.now()) {
  return Object.entries(patterns?.groups || {}).map(([name, e]) => {
    const last = Math.max(e.lastUse || 0, e.updated || 0), idle = last ? now - last : Infinity;
    const open = openNames.has(name), reasons = [];
    if (open) reasons.push('Åben nu');
    else if (idle >= 14 * DAY) reasons.push(`Ikke set i ${Math.round(idle / DAY)} d`);
    else if (idle >= DAY) reasons.push(`Sidst set for ${Math.round(idle / DAY)} d siden`);
    const used = Math.round(e.uses || 0), closed = Math.round((e.closes || 0) + (e.accepted || 0));
    return { name, lastUsed: last, uses: used, closes: closed, open, reasons, recommend: !open && idle >= 14 * DAY };
  }).sort((a, b) => Number(b.recommend) - Number(a.recommend) || (a.lastUsed || 0) - (b.lastUsed || 0));
}
