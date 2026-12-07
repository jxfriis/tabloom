import { classify, host, displayName } from './classifier.js';
import { selectionState, toggleSelection } from './selection.js';
import { recommend, scoreGroups, modelStats, closeChanceAfter, groupLastUsed, lastUsed, formatAge, describe, threshold } from './patterns.js';
import { closeRisk } from './closing.js';
import { iconSvg } from './icons.js';
import { readSystemMemory, estimateChrome, ramLevel, formatRam, describeRam } from './memory.js';
import { reviewGroups, reviewLearned } from './categories.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const SORTS = [['smart', 'Smart'], ['size', 'Størst'], ['idle', 'Ældst'], ['recent', 'Senest']];
const LOCKED = ['Samme platform', 'Anvisninger · web og PDF', 'Faglig kilde eller dokumenttitel', 'Samme dokument som den faglige kilde'];
const X_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const CHEVRON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>';
const MOVE_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h13l-3.5-3.5M20 17H7l3.5 3.5"/></svg>';
const GOTO_ICON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>';
// Group name followed by its preset icon, tinted with the group colour.
function nameWithIcon(name) {
  const wrap = el('span', 'named');
  wrap.append(el('span', 'gname', displayName(name)));
  wrap.insertAdjacentHTML('beforeend', iconSvg(name));
  return wrap;
}

let data, groups = [], suggestions = [], view = 'live', selected = new Set(), expanded = new Set(), busy = false, editTask, confirming = false;
// One-shot animation hints, consumed by the next render.
let changed = new Set(), justOpened = null, firstPaint = true, lastCount = 0;
// The full group list is folded away by default; searching always shows it.
let listOpen = false, listJustOpened = false;
const openSuggestions = new Set(); // suggestion keys folded out
// Smart (predicted close probability) is the default ordering.
let sort = 'smart', scores = new Map();
try { sort = localStorage.getItem('tabloom.sort2') || 'smart'; } catch {}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function icon(html) { const s = el('span'); s.innerHTML = html; return s.firstChild; }

// Never wait forever on the background: after 12 s the popup says so instead of
// sitting on "Henter …".
async function send(type, extra = {}) {
  const r = await Promise.race([
    chrome.runtime.sendMessage({ type, ...extra }),
    new Promise((_, reject) => setTimeout(() => reject(Error('Baggrunden svarer ikke.')), 12000))
  ]);
  if (!r?.ok) throw Error(r?.error || 'Handlingen kunne ikke gennemføres.');
  return r.data;
}

function toast(text, action) {
  $('#toast-text').textContent = text;
  const b = $('#toast-action');
  b.hidden = !action;
  b.onclick = action ? () => { hideToast(); act(action); } : null;
  $('#toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(hideToast, action ? 8000 : 3500);
}
function hideToast() { $('#toast').classList.remove('show'); }

async function act(fn) {
  if (busy) return;
  busy = true; document.body.classList.add('busy');
  try { await fn(); } catch (e) { toast(e.message); }
  finally { busy = false; document.body.classList.remove('busy'); }
}

// After Fortryd on a Behold, keep that card in its old slot for as long as the
// popup is open (even if a re-score would shuffle the order slightly).
let restoreSlot = null;
function applyRestoreSlot() {
  if (!restoreSlot || !data.settings.suggest) return;
  const live = new Set(data.tabs.map(t => t.id));
  const i = suggestions.findIndex(x => x.key === restoreSlot.key);
  const item = i >= 0 ? suggestions.splice(i, 1)[0] : { ...restoreSlot.s, ids: restoreSlot.s.ids.filter(id => live.has(id)) };
  if (!item.ids.length) { restoreSlot = null; return; }
  suggestions.splice(Math.min(restoreSlot.index, suggestions.length), 0, item);
  suggestions = suggestions.slice(0, Math.max(3, restoreSlot.index + 1));
}

async function load() {
  data = await send('GET');
  groups = classify(data.tabs, data.settings.rules, 'smart', data.settings.urlRules);
  scores = scoreGroups(groups, data.patterns);
  suggestions = data.settings.suggest ? recommend(groups, data.patterns, { scores }) : [];
  applyRestoreSlot();
  const ids = new Set(data.tabs.map(t => t.id));
  selected = new Set([...selected].filter(id => ids.has(id)));
  render();
  updateRam();
}

const query = () => $('#search').value.toLocaleLowerCase('da-DK').trim();
const matches = (g, t, q) => !q || `${g.name} ${t.title} ${t.url}`.toLocaleLowerCase('da-DK').includes(q);
function visibleIds() { const q = query(); return groups.flatMap(g => g.tabs.filter(t => matches(g, t, q)).map(t => t.id)); }
function tabTitle(t) { return t.title?.trim() && !/^https?:\/\//i.test(t.title) ? t.title : displayName(host(t.url)); }

// Site icons come from Chrome's own favicon cache (the `favicon` permission):
// works for every tab, also discarded ones, and never contacts the website.
// Falls back to the tab's favIconUrl, then to the first letter of the site name.
function faviconSources(t) {
  const out = [];
  try {
    if (chrome.runtime?.getURL) {
      const u = new URL(chrome.runtime.getURL('/_favicon/'));
      u.searchParams.set('pageUrl', t.url); u.searchParams.set('size', '32');
      out.push(u.href);
    }
  } catch {}
  if (t.favIconUrl && /^https?:|^data:image\//.test(t.favIconUrl)) out.push(t.favIconUrl);
  return out;
}
const iconFor = new Map(); // page URL → source that loaded ('' = letter); avoids flicker on re-render
function favicon(t) {
  const box = el('span', 'fav'), known = iconFor.get(t.url);
  const sources = known !== undefined ? [known].filter(Boolean) : faviconSources(t);
  const next = () => {
    const src = sources.shift();
    if (!src) { iconFor.set(t.url, ''); box.classList.remove('has-img'); box.replaceChildren(displayName(host(t.url)).slice(0, 1)); return; }
    const img = el('img'); img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.onload = () => iconFor.set(t.url, src);
    img.onerror = next; img.src = src;
    box.classList.add('has-img'); box.replaceChildren(img);
  };
  next();
  return box;
}

function setSelected(next) {
  changed = new Set([...next].filter(id => !selected.has(id)).concat([...selected].filter(id => !next.has(id))));
  selected = next; confirming = false; render();
}

function sortedGroups() {
  const now = Date.now(), list = [...groups];
  // Smart: most likely to be closed first; groups in use (or unknown) sink to the bottom.
  if (sort === 'smart') list.sort((a, b) => (scores.get(b.name)?.p ?? -1) - (scores.get(a.name)?.p ?? -1) || b.tabs.length - a.tabs.length);
  if (sort === 'idle') list.sort((a, b) => groupLastUsed(a, now) - groupLastUsed(b, now));
  if (sort === 'recent') list.sort((a, b) => groupLastUsed(b, now) - groupLastUsed(a, now));
  return list;
}

function render() {
  const settings = view === 'settings', cats = view === 'categories';
  $('#workspace').hidden = settings || cats; $('#settings').hidden = !settings; $('#footer').hidden = settings || cats;
  $('#categories').hidden = !cats; $('#cat-footer').hidden = !cats;
  renderCatBadge();
  $('#meta').textContent = `${plural(data.tabs.length, 'fane', 'faner')} · ${plural(groups.length, 'gruppe', 'grupper')}`;
  const i = Math.max(0, SORTS.findIndex(s => s[0] === sort));
  $('#sort').style.setProperty('--i', i);
  $('#sort').querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-checked', String(n === i)));
  if (settings) renderSettings();
  else if (cats) renderCategories();
  else { renderSuggestions(); renderGroups(); renderFooter(); }
  changed = new Set(); justOpened = null;
  if (data) firstPaint = false;
}

function renderSuggestions() {
  const q = query(), root = $('#suggestion-list');
  root.replaceChildren();
  // Always shown (unless switched off in settings or while searching).
  $('#suggestions').hidden = !data.settings.suggest || !!q;
  $('#no-suggestions').hidden = suggestions.length > 0;
  $('#select-suggested').hidden = !suggestions.length;
  $('#suggestions').classList.toggle('first', firstPaint);
  for (const [n, s] of suggestions.entries()) {
    const open = openSuggestions.has(s.key);
    const card = el('article', `suggestion${open ? ' open' : ''}${open && justOpened === s.key ? ' enter' : ''}`);
    card.dataset.ids = s.ids.join(',');
    card.style.setProperty('--color', `var(--${s.color})`);
    card.style.setProperty('--n', n);
    if (s.ids.every(id => selected.has(id))) card.classList.add('marked');
    const row = el('div', 'sugg-head');
    const info = el('div', 'info');
    const head = el('strong');
    head.append(el('span', 'gname', displayName(s.name)), el('span', 'nfaner', plural(s.ids.length, 'fane', 'faner')));
    info.append(head, el('small', '', s.reason));
    // Like the group cards: a left click anywhere (but the buttons) folds it out.
    row.title = open ? 'Klik for at folde sammen' : 'Klik for at se fanerne';
    row.onclick = e => {
      if (e.target.closest('button') || suppressClick || drag) return;
      if (openSuggestions.has(s.key)) openSuggestions.delete(s.key); else { openSuggestions.add(s.key); justOpened = s.key; }
      render();
    };
    const keep = el('button', 'mini keep', 'Behold');
    keep.title = 'Skjul forslaget, og husk at du ville beholde den';
    keep.onclick = () => act(async () => {
      const index = suggestions.findIndex(x => x.key === s.key), saved = s;
      restoreSlot = null;
      await send('KEEP', { key: s.key, group: s.kind === 'group' ? s.name : undefined });
      await load();
      // Fortryd: Tabloom forgets this Behold, and the card returns to the exact slot it had.
      toast('Okay – Tabloom husker det.', async () => {
        const res = await send('UNKEEP', { key: s.key });
        restoreSlot = { key: s.key, index, s: saved };
        await load();
        toast(res === true ? 'Fortrudt – forslaget er tilbage.' : 'Forslaget er tilbage.');
      });
    });
    const close = el('button', 'mini close', 'Luk');
    close.onclick = () => closeIds(s.ids, s.kind === 'group' ? [s.name] : []);
    // Large centred icon tile right after the colour bar.
    const tile = el('span', 'sicon'); tile.innerHTML = iconSvg(s.name, 18);
    row.append(el('span', 'bar'), tile, info, keep, close);
    card.append(row);
    if (open) {
      const byId = new Map(data.tabs.map(t => [t.id, t]));
      const tabs = s.ids.map(id => byId.get(id)).filter(Boolean);
      card.append(renderBody({ name: s.name, tabs, reason: '' }, tabs, Date.now(), true));
    }
    root.append(card);
  }
}

function renderGroups() {
  const q = query(), root = $('#groups'), now = Date.now(), visible = listOpen || !!q;
  const picked = groups.flatMap(g => g.tabs).filter(t => selected.has(t.id)).length;
  const summary = $('#summary');
  summary.replaceChildren(`${plural(groups.length, 'gruppe', 'grupper')} · ${plural(data.tabs.length, 'fane', 'faner')}`);
  if (picked) { const b = el('b', '', ` · ${picked} valgt`); summary.append(b); }
  $('#groups-toggle').setAttribute('aria-expanded', String(visible));
  $('#groups-toggle').hidden = !!q;
  const list = $('#group-list');
  list.hidden = !visible;
  list.classList.toggle('enter', listJustOpened);
  listJustOpened = false;
  root.replaceChildren();
  if (!visible) return;
  let shown = 0;
  for (const g of sortedGroups()) {
    const tabs = g.tabs.filter(t => matches(g, t, q));
    if (!tabs.length) continue;
    shown++;
    const open = expanded.has(g.name) || !!q, ids = tabs.map(t => t.id);
    const section = el('article', `group${open ? ' open' : ''}${open && justOpened === g.name ? ' enter' : ''}`);
    section.dataset.ids = g.tabs.map(t => t.id).join(',');
    section.style.setProperty('--n', Math.min(shown, 20));
    section.style.setProperty('--color', `var(--${g.color})`);

    const head = el('div', 'group-head');
    const check = el('input'); check.type = 'checkbox';
    const state = selectionState(ids, selected);
    check.checked = state.checked; check.indeterminate = state.indeterminate;
    check.setAttribute('aria-label', `Markér ${displayName(g.name)} til lukning`);
    check.onchange = () => setSelected(toggleSelection(ids, selected));
    check.dataset.ids = ids.join(',');
    if (ids.some(id => changed.has(id))) check.classList.add('pop');

    const toggle = () => {
      if (expanded.has(g.name)) expanded.delete(g.name); else { expanded.add(g.name); justOpened = g.name; }
      render();
    };
    const title = el('button', 'group-title'); title.append(nameWithIcon(g.name));
    title.setAttribute('aria-expanded', String(open));
    const favs = el('span', 'favicons');
    const seenHosts = new Set();
    for (const t of g.tabs) { const h = host(t.url); if (seenHosts.has(h)) continue; seenHosts.add(h); favs.append(favicon(t)); if (seenHosts.size === 3) break; }
    const last = groupLastUsed(g, now);
    const sc = scores.get(g.name), ageText = g.tabs.some(t => t.active) ? 'åben' : formatAge(now - last);
    const age = el('span', 'age', ageText);
    age.title = `Sidst brugt: ${ageText}`;
    if (sort === 'smart' && sc?.p != null && !g.tabs.some(t => t.active)) {
      // Show the predicted chance you'll close it, tinted by how sure the model is.
      const pct = Math.round(sc.p * 100);
      age.textContent = `${pct}%`;
      age.className = 'age prob' + (sc.p >= 0.7 ? ' high' : sc.p >= 0.5 ? ' mid' : '');
      age.style.setProperty('--pct', pct);
      age.title = `${pct} % sandsynligt, at du lukker den nu
${sc.reason}`;
    }
    const count = el('span', 'count', g.tabs.length);
    const actions = el('span', 'actions');
    const x = el('button', 'act x'); x.append(icon(X_ICON)); x.title = `Luk ${displayName(g.name)}`;
    x.setAttribute('aria-label', `Luk gruppen ${displayName(g.name)}`);
    x.onclick = () => closeIds(ids, [g.name]);
    const chev = el('button', 'act always chevron'); chev.append(icon(CHEVRON));
    chev.setAttribute('aria-label', open ? 'Fold sammen' : 'Fold ud');
    actions.append(x, chev);
    head.append(check, el('span', 'group-mark'), title, favs, age, count, actions);
    // A left click anywhere on the card folds the group in/out, except the
    // checkbox gutter (selection, which suppresses the click) and the × button.
    head.onclick = e => { if (!e.target.closest('input, .act.x') && !suppressClick && !drag) toggle(); };
    section.append(head);

    if (open) section.append(renderBody(g, tabs, now));
    root.append(section);
  }
  $('#empty').hidden = shown > 0;
  $('#list-meta').textContent = q ? `${shown} af ${plural(groups.length, 'gruppe', 'grupper')}` : plural(groups.length, 'gruppe', 'grupper');
  const vis = visibleIds();
  $('#toggle-selection').textContent = vis.length && vis.every(id => selected.has(id)) ? 'Fravælg viste' : 'Vælg viste';
}

// `plain`: tab rows only (used inside suggestion cards) – no move menu, no note.
function renderBody(g, tabs, now, plain = false) {
  const body = el('div', 'group-body'), locked = plain || LOCKED.includes(g.reason);
  for (const [n, t] of tabs.entries()) {
    const row = el('div', `tab-row${selected.has(t.id) ? ' selected' : ''}`);
    row.dataset.ids = String(t.id); row.style.setProperty('--n', n);
    const c = el('input'); c.type = 'checkbox'; c.checked = selected.has(t.id);
    if (changed.has(t.id)) c.classList.add('pop');
    c.setAttribute('aria-label', `Markér ${tabTitle(t)}`);
    c.onchange = () => { const n = new Set(selected); c.checked ? n.add(t.id) : n.delete(t.id); setSelected(n); };
    c.dataset.ids = String(t.id);
    const main = el('span', 'tab-main'); main.title = `${t.title || ''}\n${t.url}`;
    const titleLine = el('span', 'tab-title');
    if (t.pinned) titleLine.append(el('span', 'pin', '📌'));
    titleLine.append(tabTitle(t));
    if (t.audible) titleLine.append(el('span', 'badge', 'lyd'));
    main.append(titleLine, el('span', 'tab-host', host(t.url)));
    const age = el('span', 'age', t.active ? 'åben' : formatAge(now - lastUsed(t, now)));
    const actions = el('span', 'actions');
    if (!locked) {
      const wrap = el('span', 'act move-wrap'); wrap.append(icon(MOVE_ICON)); wrap.title = 'Flyt til gruppe';
      const move = el('select', 'move'); move.setAttribute('aria-label', `Flyt ${tabTitle(t)} til gruppe`);
      const ph = el('option', '', 'Flyt til …'); ph.value = ''; move.append(ph);
      for (const other of groups.filter(x => x.name !== g.name)) { const o = el('option', '', displayName(other.name)); o.value = other.name; move.append(o); }
      const n = el('option', '', 'Ny gruppe …'); n.value = '__new'; move.append(n);
      const apply = async name => { await send('SETTINGS', { patch: { urlRules: { ...data.settings.urlRules, [t.url]: name } } }); await load(); };
      move.onchange = () => { if (move.value === '__new') edit('Ny gruppe', '', apply); else if (move.value) act(() => apply(move.value)); };
      wrap.append(move); actions.append(wrap);
    }
    // Clicking the row now selects it; jumping to the tab has its own button.
    const go = el('button', 'act'); go.append(icon(GOTO_ICON)); go.title = 'Gå til fanen';
    go.setAttribute('aria-label', `Gå til ${tabTitle(t)}`);
    go.onclick = () => act(async () => { await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); });
    actions.prepend(go);
    const x = el('button', 'act x'); x.append(icon(X_ICON)); x.title = 'Luk fane';
    x.setAttribute('aria-label', `Luk ${tabTitle(t)}`);
    x.onclick = () => closeIds([t.id], []);
    actions.append(x);
    row.append(c, favicon(t), main, age, actions);
    body.append(row);
  }
  if (plain) return body;
  const note = el('p', 'group-note', g.reason || '');
  if (!locked) {
    const rename = el('button', 'text', ' · Omdøb');
    rename.onclick = () => edit('Omdøb gruppe', displayName(g.name), async name => {
      const urlRules = { ...data.settings.urlRules }; for (const t of g.tabs) urlRules[t.url] = name;
      await send('SETTINGS', { patch: { urlRules } }); await load();
    });
    note.append(rename);
  }
  body.append(note);
  return body;
}

function renderFooter() {
  const n = selected.size, risk = closeRisk(data.tabs, data.windowTabs, selected);
  const info = $('#footer .footer-info');
  info.classList.toggle('warn', confirming);
  $('#selection').textContent = confirming
    ? (risk.all ? 'Det lukker alle vinduer – og Chrome.' : risk.windows === 1 ? 'Det lukker et helt vindue.' : `Det lukker ${risk.windows} hele vinduer.`)
    : n ? `${plural(n, 'fane', 'faner')} valgt${risk.pinned ? ` · ${risk.pinned} fastgjort` : ''}` : 'Markér faner, du vil lukke';
  $('#clear-selection').hidden = !n;
  const b = $('#close-selected');
  if (n !== lastCount && n) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
  lastCount = n;
  b.disabled = !n;
  b.classList.toggle('confirm', confirming);
  b.textContent = confirming ? 'Luk alligevel' : n ? `Luk ${plural(n, 'fane', 'faner')}` : 'Luk valgte';
}

// Closing: one call to the service worker, undo for 8 seconds, learning via `accepted`.
async function closeIds(ids, acceptedGroups) {
  await act(async () => {
    const accepted = suggestions.filter(s => s.kind === 'group' && acceptedGroups.includes(s.name)).map(s => s.name);
    // Let the rows that are about to disappear slide out first (skipped with reduced motion).
    const gone = new Set(ids);
    const leaving = [...document.querySelectorAll('[data-ids]')].filter(n => n.dataset.ids.split(',').every(id => gone.has(Number(id))));
    const outermost = leaving.filter(n => !leaving.some(o => o !== n && o.contains(n)));
    if (outermost.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      outermost.forEach(n => n.classList.add('leaving'));
      await new Promise(r => setTimeout(r, 180));
    }
    const result = await send('CLOSE', { ids, accepted });
    for (const id of ids) selected.delete(id);
    confirming = false;
    await load();
    const text = result.failed
      ? `${plural(result.closed, 'fane', 'faner')} lukket, ${result.failed} kunne ikke lukkes.`
      : `${plural(result.closed, 'fane', 'faner')} lukket.`;
    toast(text, result.tabs.length ? () => reopen(result.tabs) : null);
  });
}

async function reopen(tabs) {
  const windows = new Set(await chrome.windows.getAll().then(ws => ws.map(w => w.id)).catch(() => []));
  for (const t of [...tabs].sort((a, b) => a.index - b.index)) {
    const props = { url: t.url, active: false, pinned: t.pinned };
    if (windows.has(t.windowId)) Object.assign(props, { windowId: t.windowId, index: t.index });
    await chrome.tabs.create(props).catch(() => chrome.tabs.create({ url: t.url, active: false }));
  }
  await send('UNDO', { groups: [...new Set(tabs.map(t => t.group).filter(Boolean))] });
  await load();
  toast(`${plural(tabs.length, 'fane', 'faner')} åbnet igen.`);
}

function renderSettings() {
  // Sync between computers: per-computer choice + a short status line.
  const sm = data.settings.syncMode === 'sync' ? 0 : 1;
  $('#sync-mode').style.setProperty('--i', sm);
  $('#sync-mode').querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-checked', String(n === sm)));
  const si = data.sync || {};
  $('#sync-status').textContent = sm
    ? 'Denne computer lærer for sig selv.'
    : !si.available ? 'Chrome-synk er ikke tilgængelig her – det gemmes kun lokalt.'
    : si.at ? `Sidst synkroniseret for ${formatAge(Date.now() - si.at) || 'et øjeblik'} siden · ${Math.max(1, Math.round(si.bytes / 1024))} KB af 100 KB. Kræver at Chrome er logget ind med synkronisering slået til.`
    : 'Venter på første synkronisering. Kræver at Chrome er logget ind med synkronisering slået til.';
  const modes = ['off', 'now', '30', '60'], mi = Math.max(0, modes.indexOf(data.settings.autoMode || 'off'));
  $('#auto-mode').style.setProperty('--i', mi);
  $('#auto-mode').querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-checked', String(n === mi)));
  $('#suggest').checked = data.settings.suggest;
  const learned = $('#learned'); learned.replaceChildren();
  const st = modelStats(data.patterns);
  // Success rate: every Luk/Behold is checked against what the model predicted.
  const sc = $('#model-stats');
  if (!st.total) {
    sc.replaceChildren(el('p', 'learned-empty', 'Ingen forudsigelser vurderet endnu. Hver gang du lukker en gruppe eller trykker Behold, tjekker Tabloom, om den gættede rigtigt.'));
  } else {
    const pct = Math.round(st.rate * 100), lvl = pct >= 75 ? 'ok' : pct >= 50 ? 'mid' : 'high';
    const top = el('div', 'score-top');
    top.append(el('strong', `score-pct ${lvl}`, `${pct} %`), el('span', '', 'succesrate'));
    if (st.accuracy != null && st.total >= 5) top.append(el('small', 'score-recent', `seneste: ${Math.round(st.accuracy * 100)} %`));
    const bar = el('div', 'score-bar'), good = el('i', 'good'), bad = el('i', 'bad');
    good.style.width = `${st.hits / st.total * 100}%`; bad.style.width = `${st.misses / st.total * 100}%`;
    bar.append(good, bad);
    const legend = el('div', 'score-legend');
    legend.append(el('span', 'hit', `${st.hits} rigtige`), el('span', 'miss', `${st.misses} forkerte`), el('span', '', `af ${plural(st.total, 'forudsigelse', 'forudsigelser')}`));
    // The whole card is a dropdown: click to see what it guessed right and wrong.
    const head = el('button', 'score-head');
    head.setAttribute('aria-expanded', String(scoreOpen));
    head.title = 'Klik for at se, hvad Tabloom gættede rigtigt og forkert';
    const chev = el('span', 'lt-chev'); chev.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>';
    top.append(chev);
    head.append(top, bar, legend);
    head.onclick = () => { scoreOpen = !scoreOpen; renderSettings(); };
    sc.replaceChildren(head);
    sc.classList.toggle('open', scoreOpen);
    if (scoreOpen) sc.append(renderScoreDetail(st));
  }
  const entries = Object.entries(data.patterns.groups || {})
    .filter(([, e]) => e.uses + e.closes + e.kept >= 1)
    .sort((a, b) => (b[1].uses + b[1].closes + b[1].kept) - (a[1].uses + a[1].closes + a[1].kept));
  const colorOf = new Map(groups.map(g => [g.name, g.color]));
  renderRadar(entries.slice(0, 8), colorOf);
  $('#learned-count').textContent = entries.length ? plural(entries.length, 'gruppe', 'grupper') : 'Ingen endnu';
  $('#learned-toggle').setAttribute('aria-expanded', String(learnedOpen));
  learned.hidden = !learnedOpen;
  if (!entries.length) learned.append(el('p', 'learned-empty', 'Intet endnu. Tabloom lærer, hvilke grupper du bruger, lukker og beholder – kun lokalt.'));
  for (const [name, e] of entries) {
    const row = el('div', 'learned-row');
    row.style.setProperty('--color', `var(--${colorOf.get(name) || 'grey'})`);
    const wait = Math.round(threshold(e, data.patterns, name, Date.now(), scores.get(name)?.kind) / 60);
    row.append(el('span', 'group-mark'), el('span', '', displayName(name)), el('small', '', `${describe(e)} · forslag efter ${wait < 1 ? '<1' : wait} t`));
    learned.append(row);
  }
  const root = $('#rules'); root.replaceChildren();
  for (const [domain, name] of Object.entries(data.settings.rules)) {
    const row = el('div', 'rule');
    row.append(el('strong', '', displayName(name)), el('small', '', displayName(domain)));
    const b = el('button', 'text', 'Fjern');
    b.onclick = () => act(async () => { const rules = { ...data.settings.rules }; delete rules[domain]; await send('SETTINGS', { patch: { rules } }); await load(); });
    row.append(b); root.append(row);
  }
  if (Object.keys(data.settings.urlRules || {}).length) {
    const b = el('button', 'text', 'Nulstil manuelle flytninger');
    b.onclick = () => act(async () => { await send('SETTINGS', { patch: { urlRules: {} } }); await load(); });
    root.append(b);
  }
}

// Spider/radar chart: one axis per learned group (up to 8). The further out,
// the more likely you are to close that group once it has rested a day.
let learnedOpen = false, scoreOpen = false;

// Plain-language feed of the scored guesses: one sentence per decision, newest
// first – "Du lukkede GitHub · Tabloom troede, du ville beholde den (14 %)".
let feedAll = false;
function renderScoreDetail(st) {
  const box = el('div', 'score-detail');
  const log = st.log;
  if (!log.length) { box.append(el('p', 'learned-empty', 'Her kommer en linje for hver gang du lukker en gruppe eller trykker Behold – med hvad Tabloom troede, og om den havde ret.')); return box; }
  const colorOf = new Map(groups.map(g => [g.name, g.color]));
  const ago = at => { const s = formatAge(Date.now() - at); return !s || s === 'nu' ? 'lige nu' : `for ${s} siden`; };

  // One short summary sentence per kind of decision.
  const sum = el('div', 'feed-sum');
  for (const [label, verb] of [[1, 'lukkede'], [0, 'beholdt']]) {
    const part = log.filter(l => l.label === label);
    if (!part.length) continue;
    const ok = part.filter(l => l.hit).length;
    const line = el('p', '');
    line.append(`Da du ${verb} en gruppe, havde Tabloom ret `, el('b', ok === part.length ? 'hit' : ok ? '' : 'miss', `${ok} af ${part.length}`), ` ${part.length === 1 ? 'gang' : 'gange'}.`);
    sum.append(line);
  }
  box.append(sum);

  const feed = el('div', 'feed');
  for (const l of (feedAll ? log : log.slice(0, 6))) {
    const row = el('div', `feed-row ${l.hit ? 'hit' : 'miss'}`);
    row.style.setProperty('--color', `var(--${colorOf.get(l.name) || 'grey'})`);
    const mark = el('span', 'feed-mark', l.hit ? '✓' : '✗');
    const text = el('div', 'feed-text');
    const what = el('p', 'feed-what');
    const name = el('b', 'feed-name'); name.insertAdjacentHTML('afterbegin', iconSvg(l.name, 11)); name.append(displayName(l.name));
    what.append(l.label ? 'Du lukkede ' : 'Du beholdt ', name);
    const pct = Math.round(l.p * 100), thought = l.p >= 0.5 ? 'lukke' : 'beholde';
    const why = el('p', 'feed-why', `Tabloom troede, du ville ${thought} den (${pct} % for luk) · ${l.hit ? 'rigtigt' : 'forkert'} · ${ago(l.at)}`);
    text.append(what, why);
    row.append(mark, text);
    feed.append(row);
  }
  box.append(feed);
  if (log.length > 6) {
    const more = el('button', 'text feed-more', feedAll ? 'Vis færre' : `Vis alle ${log.length}`);
    more.onclick = e => { e.stopPropagation(); feedAll = !feedAll; renderSettings(); };
    box.append(more);
  }
  box.append(el('p', 'guess-note', 'Tabloom lærer af de forkerte gæt – næste gang vægter den det, du gjorde.' + (st.total > log.length ? ` (${st.total - log.length} ældre gæt tæller med i procenten, men uden detaljer.)` : '')));
  return box;
}

function renderRadar(entries, colorOf) {
  const box = $('#radar');
  if (entries.length < 3) {
    box.replaceChildren(el('p', 'learned-empty', entries.length
      ? 'Diagrammet vises, når Tabloom kender mindst 3 grupper.'
      : 'Intet lært endnu. Brug Luk, Behold og Fortryd – så tegner Tabloom dine vaner her.'));
    return;
  }
  const W = 360, H = 236, cx = W / 2, cy = 116, R = 76, n = entries.length;   // wide enough for side labels
  const pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
  const vals = entries.map(([name, e]) => closeChanceAfter(e, data.patterns, name, scores.get(name)?.kind));
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Hvor sandsynligt du lukker hver gruppe efter et døgn">`;
  for (const f of [0.25, 0.5, 0.75, 1]) svg += `<polygon class="rg-ring${f === 0.5 ? ' mid' : ''}" points="${entries.map((_, i) => pt(i, R * f).join(',')).join(' ')}"/>`;
  entries.forEach((_, i) => { const [x, y] = pt(i, R); svg += `<line class="rg-axis" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/>`; });
  svg += `<polygon class="rg-area" points="${vals.map((v, i) => pt(i, R * Math.max(0.04, v)).join(',')).join(' ')}"/>`;
  entries.forEach(([name], i) => {
    const [x, y] = pt(i, R * Math.max(0.04, vals[i])), pct = Math.round(vals[i] * 100);
    svg += `<circle class="rg-dot" cx="${x}" cy="${y}" r="3.4" style="--c: var(--${colorOf.get(name) || 'grey'})"><title>${esc(displayName(name))}: ${pct} %</title></circle>`;
    const [lx, ly] = pt(i, R + 16), anchor = Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end';
    const label = displayName(name), short = label.length > 14 ? label.slice(0, 13) + '…' : label;
    svg += `<text class="rg-label" x="${lx}" y="${ly + 3}" text-anchor="${anchor}">${esc(short)}<tspan class="rg-pct" dx="4">${pct}%</tspan><title>${esc(label)}</title></text>`;
  });
  svg += `<text class="rg-scale" x="${cx + 3}" y="${cy - R * 0.5 - 2}">50%</text></svg>`;
  box.innerHTML = `<div class="radar-head"><strong>Dine vaner</strong><small>Hvor sandsynligt du lukker en gruppe, når den har ligget et døgn</small></div>${svg}`;
}

function edit(title, name, fn) {
  editTask = fn; $('#edit-title').textContent = title; $('#edit-name').value = name;
  $('#edit-dialog').showModal(); $('#edit-name').focus(); $('#edit-name').select();
}
$('#cancel-edit').onclick = () => $('#edit-dialog').close();
$('#edit-form').onsubmit = e => { e.preventDefault(); const name = displayName($('#edit-name').value); if (!name) return; $('#edit-dialog').close(); act(() => editTask(name)); };

$('#settings-button').onclick = () => act(async () => { view = view === 'settings' ? 'live' : 'settings'; await load(); });
$('#back').onclick = () => act(async () => { view = 'live'; await load(); });

// ───────── Kategorier: every open group + what Tabloom learned, with clean-up ─────────
let catTab = 'chrome', catSel = new Set(), catConfirm = false, catDrag = null;
const catReview = () => catTab === 'chrome'
  ? reviewGroups(data.chromeGroups || [])
  : reviewLearned(data.patterns, new Set(groups.map(g => g.name)));
const catKey = r => catTab === 'chrome' ? 'g:' + r.id : 'n:' + r.name;
function renderCatBadge() {
  const n = (data?.chromeGroups ? reviewGroups(data.chromeGroups) : []).filter(r => r.recommend).length;
  $('#cat-badge').hidden = !n; $('#cat-badge').textContent = n > 99 ? '99+' : n;
}
function renderCategories() {
  const list = catReview(), keys = new Set(list.map(catKey));
  catSel = new Set([...catSel].filter(k => keys.has(k)));
  $('#cat-tabs').style.setProperty('--i', catTab === 'chrome' ? 0 : 1);
  // Clean-up mode for saved groups (only on the Chrome tab).
  const pg = data.purge || {};
  $('#purge-card').hidden = catTab !== 'chrome';
  $('#purge-card').classList.toggle('on', Boolean(pg.on));
  $('#purge-toggle').textContent = pg.on ? 'Stop' : 'Start oprydning';
  $('#purge-toggle').className = pg.on ? 'secondary purge-btn' : 'primary purge-btn';
  $('#purge-info').textContent = pg.on
    ? `Aktiv i ${Math.max(1, Math.round((pg.until - Date.now()) / 6e4))} min mere. Klik på hver gruppe i bogmærkelinjen – den slettes, når den åbner, og dens faner lukkes. ${pg.count ? `${plural(pg.count, 'gruppe', 'grupper')} slettet indtil nu.` : ''}`
    : 'Chrome lader ikke udvidelser slette lukkede, gemte grupper direkte. Start oprydning, og klik så én gang på hver gruppe i bogmærkelinjen – Tabloom sletter den, i samme øjeblik den åbner.';
  $('#cat-tabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.cat === catTab)));
  const rec = list.filter(r => r.recommend).length;
  $('#cat-summary').textContent = catTab === 'chrome'
    ? (list.length ? `${plural(list.length, 'åben gruppe', 'åbne grupper')} · ${rec ? `${rec} anbefales fjernet` : 'ingen anbefales fjernet'}` : 'Ingen åbne grupper lige nu.')
    : (list.length ? `${plural(list.length, 'kategori', 'kategorier')} husket · ${rec ? `${rec} ikke set i 14 dage` : 'alle er i brug'}` : 'Tabloom har ikke lært nogen kategorier endnu.');
  $('#cat-recommended').textContent = rec ? `Markér anbefalede (${rec})` : 'Markér anbefalede';
  $('#cat-recommended').disabled = !rec;
  const colorOf = new Map(groups.map(g => [g.name, g.color]));
  const root = $('#cat-list'); root.replaceChildren();
  for (const r of list) {
    const k = catKey(r), on = catSel.has(k);
    const row = el('div', `cat-row${on ? ' selected' : ''}${r.recommend ? ' rec' : ''}`);
    row.dataset.key = k;
    row.style.setProperty('--color', `var(--${(catTab === 'chrome' ? r.color : colorOf.get(r.name)) || 'grey'})`);
    const box = el('input', 'cat-box'); box.type = 'checkbox'; box.checked = on; box.tabIndex = -1;
    const name = catTab === 'chrome' ? (r.title || 'Uden navn') : displayName(r.name);
    const main = el('div', 'cat-main');
    const title = el('span', 'cat-title'); title.insertAdjacentHTML('afterbegin', iconSvg(name, 12)); title.append(name);
    const age = r.lastUsed ? formatAge(Date.now() - r.lastUsed) : '';
    const meta = catTab === 'chrome'
      ? `${plural(r.tabs, 'fane', 'faner')}${age ? ` · sidst brugt ${age === 'nu' ? 'nu' : age + ' siden'}` : ''}${r.byTabloom ? ' · lavet af Tabloom' : ''}`
      : `brugt ${r.uses}× · lukket ${r.closes}×${age ? ` · sidst set ${age} siden` : ''}`;
    main.append(title, el('span', 'cat-meta', meta));
    const tags = el('span', 'cat-tags');
    for (const reason of r.reasons.slice(0, 2)) tags.append(el('span', `cat-tag${r.recommend ? ' rec' : ''}`, reason));
    row.append(box, el('span', 'group-mark'), main, tags);
    root.append(row);
  }
  $('#cat-note').textContent = catTab === 'chrome'
    ? 'Fjern = gruppen opløses, fanerne bliver åbne. Dubletter i samme vindue samles i den, der beholdes. Gemte (lukkede) grupper i bogmærkelinjen giver Chrome ikke udvidelser adgang til – klik på en, så åbner den og dukker op her.'
    : 'Glem = Tabloom glemmer, hvad den har lært om kategorien. Dine faner og grupper røres ikke.';
  renderCatFooter(list);
}
function renderCatFooter(list = catReview()) {
  const n = catSel.size, b = $('#cat-action');
  $('#cat-selection').textContent = n ? `${n} valgt` : 'Klik eller træk for at markere';
  b.disabled = !n;
  b.classList.toggle('confirm', catConfirm);
  b.textContent = catTab === 'chrome'
    ? (n ? `Fjern ${plural(n, 'gruppe', 'grupper')}` : 'Fjern valgte')
    : catConfirm ? `Bekræft – glem ${n}` : (n ? `Glem ${plural(n, 'kategori', 'kategorier')}` : 'Glem valgte');
}
function setCatSel(next) { catSel = next; catConfirm = false; renderCategories(); }
$('#cat-button').onclick = () => act(async () => { view = view === 'categories' ? 'live' : 'categories'; catSel.clear(); await load(); });
$('#cat-back').onclick = () => act(async () => { view = 'live'; await load(); });
$('#cat-tabs').querySelectorAll('button').forEach(b => b.onclick = () => { catTab = b.dataset.cat; catSel.clear(); catConfirm = false; renderCategories(); });
$('#purge-toggle').onclick = () => act(async () => {
  const on = !data.purge?.on;
  await send('PURGE_MODE', { on, minutes: 10 });
  await load();
  toast(on ? 'Oprydning i gang – klik på grupperne i bogmærkelinjen.' : `Oprydning stoppet${data.purge?.count ? ` – ${plural(data.purge.count, 'gruppe', 'grupper')} slettet` : ''}.`);
});
$('#cat-recommended').onclick = () => setCatSel(new Set(catReview().filter(r => r.recommend).map(catKey)));
$('#cat-all').onclick = () => { const all = catReview().map(catKey); setCatSel(all.every(k => catSel.has(k)) ? new Set() : new Set(all)); };
$('#cat-clear').onclick = () => setCatSel(new Set());
$('#cat-action').onclick = () => act(async () => {
  const list = catReview(), chosen = list.filter(r => catSel.has(catKey(r)));
  if (!chosen.length) return;
  if (catTab === 'chrome') {
    // A duplicate merges into its kept group – unless that one is being removed too.
    const merge = chosen.filter(r => r.mergeInto != null && !catSel.has('g:' + r.mergeInto)).map(r => ({ from: r.id, to: r.mergeInto }));
    const ungroup = chosen.filter(r => !merge.some(m => m.from === r.id)).map(r => r.id);
    const res = await send('CLEANUP_GROUPS', { ungroup, merge });
    catSel.clear(); await load();
    toast(`${plural(res.removed + res.merged, 'gruppe', 'grupper')} fjernet – fanerne er stadig åbne.`);
  } else {
    if (!catConfirm) { catConfirm = true; renderCatFooter(list); return; }
    await send('FORGET_GROUPS', { names: chosen.map(r => r.name) });
    catSel.clear(); catConfirm = false; await load();
    toast(`${plural(chosen.length, 'kategori', 'kategorier')} glemt.`);
  }
});
// Click or hold the left button and drag over rows to select many.
function catRowAt(x, y) { return document.elementFromPoint(x, y)?.closest('.cat-row') || null; }
function catPaint(row) {
  if (!row || catDrag.seen.has(row)) return;
  catDrag.seen.add(row);
  const k = row.dataset.key;
  if (catDrag.add) catSel.add(k); else catSel.delete(k);
  row.classList.toggle('selected', catDrag.add); row.querySelector('.cat-box').checked = catDrag.add;
  catConfirm = false; renderCatFooter();
}
$('#cat-list').addEventListener('pointerdown', e => {
  const row = e.target.closest('.cat-row');
  if (!row || e.button !== 0 || busy) return;
  e.preventDefault();
  catDrag = { add: !catSel.has(row.dataset.key), seen: new Set(), y: e.clientY };
  document.body.classList.add('dragging');
  catPaint(row);
});
document.addEventListener('pointermove', e => {
  if (!catDrag) return;
  const steps = Math.max(1, Math.ceil(Math.abs(e.clientY - catDrag.y) / 8));
  for (let i = 1; i <= steps; i++) catPaint(catRowAt(e.clientX, catDrag.y + (e.clientY - catDrag.y) * i / steps));
  catDrag.y = e.clientY;
  const box = $('#categories').getBoundingClientRect();
  if (e.clientY > box.bottom - 30) $('#categories').scrollTop += 10; else if (e.clientY < box.top + 30) $('#categories').scrollTop -= 10;
});
document.addEventListener('pointerup', () => { if (!catDrag) return; catDrag = null; document.body.classList.remove('dragging'); renderCategories(); });
$('#cat-list').addEventListener('click', e => { if (e.target.closest('.cat-box')) e.preventDefault(); });
$('#search').oninput = render;
$('#sort').querySelectorAll('button').forEach(b => b.onclick = () => {
  sort = b.dataset.sort;
  try { localStorage.setItem('tabloom.sort2', sort); } catch {}
  render();
});
document.addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]')) return;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (e.key === '/' && !typing) { e.preventDefault(); $('#search').focus(); }
  if (e.key === 'Escape' && document.activeElement === $('#search') && $('#search').value) { e.preventDefault(); $('#search').value = ''; render(); }
});
$('#groups-toggle').onclick = () => {
  listOpen = !listOpen; listJustOpened = listOpen; render();
  // Bring the unfolded list into view, so it isn't hidden below the suggestions.
  if (listOpen) requestAnimationFrame(() => {
    const s = $('#scroll'), top = $('#groups-toggle').offsetTop - s.offsetTop - 6;
    s.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
};
$('#toggle-selection').onclick = () => setSelected(toggleSelection(visibleIds(), selected));
$('#select-suggested').onclick = () => setSelected(toggleSelection(suggestions.flatMap(s => s.ids), selected));
$('#clear-selection').onclick = () => setSelected(new Set());
$('#close-selected').onclick = () => {
  const risk = closeRisk(data.tabs, data.windowTabs, selected);
  if (risk.windows && !confirming) { confirming = true; renderFooter(); return; }
  const accepted = suggestions.filter(s => s.kind === 'group' && s.ids.every(id => selected.has(id))).map(s => s.name);
  closeIds([...selected], accepted);
};
$('#group-all').onclick = () => act(async () => { await send('GROUP', { groups }); toast(`${plural(groups.length, 'gruppe', 'grupper')} opdateret i Chrome.`); await load(); });
$('#sync-mode').querySelectorAll('button').forEach(b => b.onclick = () => act(async () => {
  await send('SETTINGS', { patch: { syncMode: b.dataset.sync } });
  await load();
  toast(b.dataset.sync === 'sync' ? 'Synkroniseret – deles med dine andre computere.' : 'Kun denne computer.');
}));
$('#suggest').onchange = () => act(async () => { await send('SETTINGS', { patch: { suggest: $('#suggest').checked } }); await load(); });
$('#auto-mode').querySelectorAll('button').forEach(b => b.onclick = () => act(async () => {
  await send('SETTINGS', { patch: { autoMode: b.dataset.auto } });
  await load();
  const label = { off: 'Automatisk gruppering er slået fra.', now: 'Nye faner grupperes, når de er indlæst.', 30: 'Nye faner grupperes hver 30. minut.', 60: 'Nye faner grupperes hver time.' };
  toast(label[b.dataset.auto]);
}));
// Nulstil asks first: "Er du sikker?" → Ja, nulstil / Nej.
const showForgetConfirm = on => { $('#forget').hidden = on; $('#forget-confirm').hidden = !on; if (on) $('#forget-no').focus(); };
$('#forget').onclick = () => showForgetConfirm(true);
$('#forget-no').onclick = () => showForgetConfirm(false);
$('#forget-yes').onclick = () => act(async () => { await send('FORGET'); showForgetConfirm(false); await load(); toast('Alt lært er nulstillet.'); });
$('#learned-toggle').onclick = () => { learnedOpen = !learnedOpen; renderSettings(); };
$('#rule-form').onsubmit = e => {
  e.preventDefault();
  act(async () => {
    const raw = $('#rule-domain').value.trim(), domain = host(raw.includes('://') ? raw : 'https://' + raw), name = displayName($('#rule-name').value);
    if (!domain.includes('.') || !name) throw Error('Skriv et gyldigt website og et gruppenavn.');
    await send('SETTINGS', { patch: { rules: { ...data.settings.rules, [domain]: name } } });
    $('#rule-form').reset(); await load(); toast('Regel gemt.');
  });
};

function refresh() {
  clearTimeout(refresh.timer);
  refresh.timer = setTimeout(() => { if (!busy && view === 'live' && !document.querySelector('dialog[open]')) act(load); }, 400);
}
for (const event of ['onUpdated', 'onCreated', 'onRemoved']) chrome.tabs[event].addListener(refresh);
// Drag-select: hold the left button on a checkbox and drag over other rows.
// The first box decides the mode (select or deselect), like a paint stroke.
// The DOM is updated in place during the stroke and re-rendered once at the end.
let drag = null, suppressClick = false;
const BOX = 'input[type=checkbox][data-ids]';
// A paint target is a checkbox (tab/group rows) or a whole suggestion card.
function boxAt(x, y) {
  const row = document.elementFromPoint(x, y)?.closest('.tab-row, .group-head, .sugg-head');
  if (row?.classList.contains('sugg-head')) return row.closest('.suggestion');
  return row?.querySelector(BOX) || null;
}
function paint(box) {
  if (!box || drag.seen.has(box)) return;
  drag.seen.add(box);
  for (const id of box.dataset.ids.split(',').map(Number)) drag.add ? selected.add(id) : selected.delete(id);
  if (box.matches(BOX)) {
    box.checked = drag.add; box.indeterminate = false;
    box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop');
    box.closest('.tab-row')?.classList.toggle('selected', drag.add);
  } else {
    box.classList.toggle('marked', drag.add);
    box.classList.remove('bump'); void box.offsetWidth; box.classList.add('bump');
  }
  renderFooter();
}
function sweep(x, y) {
  // Sample between pointer events so fast flicks don't skip rows.
  const steps = Math.max(1, Math.ceil(Math.abs(y - drag.y) / 8));
  for (let i = 1; i <= steps; i++) paint(boxAt(x, drag.y + (y - drag.y) * i / steps));
  drag.y = y;
}
function autoScroll() {
  if (!drag) return;
  const r = $('#scroll').getBoundingClientRect(), edge = 36;
  const v = drag.py < r.top + edge ? -(r.top + edge - drag.py) : drag.py > r.bottom - edge ? drag.py - (r.bottom - edge) : 0;
  if (v) { $('#scroll').scrollTop += Math.max(-14, Math.min(14, v / 3)); paint(boxAt(drag.px, Math.max(r.top + 2, Math.min(r.bottom - 2, drag.py)))); }
  drag.raf = requestAnimationFrame(autoScroll);
}
// Generous hit areas. A tab row is pressable everywhere except its hover
// buttons (go to / move / close). A group head only in its left gutter (up to
// 10 px right of the box), since its title folds the group in and out.
function boxFromPress(e) {
  const direct = e.target.closest?.(BOX);
  if (direct) return direct;
  if (e.target.closest?.('.actions, button, select')) return null;
  const tabRow = e.target.closest?.('.tab-row');
  if (tabRow) return tabRow.querySelector(BOX);
  const box = e.target.closest?.('.group-head')?.querySelector(BOX);
  return box && e.clientX <= box.getBoundingClientRect().right + 10 ? box : null;
}
// Listens on the whole scroll area: group list and folded-out suggestions alike.
// Right button: hold and drag over suggestion cards (or rows) to select many –
// left click on a suggestion stays "fold out".
function targetFromRightPress(e) {
  if (e.target.closest?.('button, select')) return null;
  const card = e.target.closest?.('.sugg-head')?.closest('.suggestion');
  return card || e.target.closest?.('.tab-row, .group-head')?.querySelector(BOX) || null;
}
function startDrag(box, x, y, left) {
  suppressClick = left;
  const ids = box.dataset.ids.split(',').map(Number);
  drag = { add: !selectionState(ids, selected).checked, seen: new Set(), y, px: x, py: y };
  selected = new Set(selected); confirming = false;
  document.body.classList.add('dragging');
  paint(box);
  drag.raf = requestAnimationFrame(autoScroll);
}
// Left press on a suggestion card is ambiguous: a plain click folds it out, a
// press that moves ≥ 6 px becomes a selection stroke (and the fold is skipped).
let pending = null;
$('#scroll').addEventListener('pointerdown', e => {
  if (busy) return;
  if (e.button === 0 && !e.target.closest?.('button, select') && e.target.closest?.('.sugg-head')) {
    pending = { card: e.target.closest('.suggestion'), x: e.clientX, y: e.clientY };
    return;
  }
  const box = e.button === 2 ? targetFromRightPress(e) : e.button === 0 ? boxFromPress(e) : null;
  if (!box) return;
  e.preventDefault();
  startDrag(box, e.clientX, e.clientY, e.button === 0);
});
document.addEventListener('pointermove', e => {
  if (pending && !drag && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) >= 6) {
    const { card, x, y } = pending; pending = null;
    startDrag(card, x, y, true);
  }
  if (!drag) return;
  drag.px = e.clientX; drag.py = e.clientY; sweep(e.clientX, e.clientY);
});
function endDrag() {
  pending = null;
  if (!drag) return;
  cancelAnimationFrame(drag.raf);
  drag = null;
  document.body.classList.remove('dragging');
  setTimeout(() => { suppressClick = false; });
  render();
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);
// No browser context menu where right-drag selects.
$('#scroll').addEventListener('contextmenu', e => { if (e.target.closest('.suggestion, .group-head, .tab-row')) e.preventDefault(); });
// The native click would toggle the first box a second time; keyboard (space) still works.
document.addEventListener('click', e => { if (suppressClick && e.target.matches?.(BOX)) { e.preventDefault(); suppressClick = false; } }, true);

// Chrome's RAM (estimated from its tabs) in the header, refreshed every 2 s and
// after every tab change. Only the header is touched, so it never disturbs a drag.
async function updateRam() {
  const pill = $('#ram'), header = document.querySelector('header');
  if (!data?.memTabs) return;
  const est = estimateChrome(data.memTabs), r = ramLevel(await readSystemMemory(), est.bytes);
  header.classList.remove('lvl-ok', 'lvl-mid', 'lvl-high');
  if (!r) { pill.hidden = true; return; }
  header.classList.add('lvl-' + r.level);
  pill.hidden = false;
  pill.className = 'ram ' + r.level;
  $('#ram-text').textContent = formatRam(r);
  pill.title = $('#meta').title = describeRam(r, est);
}
updateRam();
setInterval(updateRam, 2000);

// If the very first load fails, show why and offer a restart – not an endless "Henter …".
function showLoadError(e) {
  $('#meta').textContent = 'Kunne ikke hente fanerne';
  const box = el('div', 'load-error');
  box.append(el('strong', '', 'Tabloom kunne ikke hente dine faner'), el('small', '', String(e?.message || e)));
  const restart = el('button', 'primary', 'Genstart Tabloom');
  restart.onclick = () => chrome.runtime.reload();
  const retry = el('button', 'secondary', 'Prøv igen');
  retry.onclick = () => { box.remove(); start(); };
  const row = el('div', 'load-error-actions'); row.append(retry, restart);
  box.append(row);
  $('#scroll').prepend(box);
}
async function start() {
  busy = true; document.body.classList.add('busy');
  try { await load(); } catch (e) { console.error(e); showLoadError(e); }
  finally { busy = false; document.body.classList.remove('busy'); }
}
start();
