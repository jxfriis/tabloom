import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPatterns, normalizePatterns, recordUse, recordClose, recordKeep, recordHistory, trainGroup, untrain, predict, scoreGroups, recommend, modelStats, threshold, SUGGEST_AT, PRIOR, PRIOR_VERSION } from '../extension/patterns.js';
import { classify } from '../extension/classifier.js';

const MIN = 6e4, H = 36e5, D = 864e5;
const start = new Date(2026, 10, 1, 0, 0).getTime();   // local midnight
const grp = (name, idleMin, now, n = 3) => ({ name, color: 'blue', tabs: Array.from({ length: n }, (_, i) => ({ id: name.length * 100 + i, url: `https://${name.toLowerCase()}.example/${i}`, lastAccessed: now - idleMin * MIN })) });

// A user who reads the news in the morning and clears it after ~1 h, and who
// lives in GitHub all day and always says "Behold" when it's suggested.
function simulate(days) {
  const p = emptyPatterns();
  for (let d = 0; d < days; d++) {
    const day = start + d * D;
    for (let h = 8; h <= 20; h += 2) recordUse(p, 'GitHub', day + h * H);
    recordUse(p, 'Nyheder', day + 9 * H);
    const close = day + 10 * H;
    trainGroup(p, grp('Nyheder', 60, close), 1, 1.5, close);
    recordClose(p, 'Nyheder', { now: close, idleMin: 60, accepted: true });
    const keep = day + 21 * H + 30 * MIN;
    trainGroup(p, grp('GitHub', 90, keep), 0, 1.5, keep);
    recordKeep(p, 'group:GitHub', { now: keep, group: 'GitHub', hours: 0 });
  }
  return { p, after: start + days * D };
}

test('before learning, a 70-minute idle group is not suggested', () => {
  const now = start + 10 * H;
  assert.ok(predict(grp('Nyheder', 70, now), emptyPatterns(), now).p < SUGGEST_AT);
});

test('after three weeks it predicts your own habits: close the news, keep GitHub', () => {
  const { p, after } = simulate(21);
  const now = after + 10 * H + 10 * MIN;
  const news = predict(grp('Nyheder', 70, now), p, now).p;
  const github = predict(grp('GitHub', 90, now), p, now).p;
  assert.ok(news > 0.7, `news ${news}`);
  assert.ok(github < 0.3, `github ${github}`);
  // Ranking used by the Smart sort.
  const s = scoreGroups([grp('GitHub', 90, now), grp('Nyheder', 70, now)], p, now);
  assert.ok(s.get('Nyheder').p > s.get('GitHub').p);
  // And the suggestion carries an explanation and a probability.
  const rec = recommend([grp('GitHub', 90, now), grp('Nyheder', 70, now)], p, { now });
  assert.deepEqual(rec.map(r => r.name), ['Nyheder']);
  assert.match(rec[0].reason, /\d+ %$/);
  assert.match(rec[0].reason, /du rydder normalt op efter 1 t|du lukker den tit/);
});

test('the model reports how often it was right, and it improves', () => {
  const { p } = simulate(21);
  const st = modelStats(p);
  assert.ok(st.examples >= 60);
  assert.ok(st.accuracy > 0.8, `accuracy ${st.accuracy}`);
});

test('the learned suggestion point follows the habit', () => {
  const { p } = simulate(21);
  const news = threshold(p.groups.Nyheder, p, 'Nyheder', start + 21 * D);
  const github = threshold(p.groups.GitHub, p, 'GitHub', start + 21 * D);
  assert.ok(news < 120, `news suggested after ${news} min`);
  assert.ok(github > news * 3, `github ${github} vs news ${news}`);
});

test('undo takes the lesson back', () => {
  const p = emptyPatterns(), now = start + 12 * H, g = grp('Shopping', 120, now);
  const before = predict(g, p, now).p;
  const step = trainGroup(p, g, 1, 1.5, now);
  const afterClose = predict(g, p, now).p;
  untrain(p, step.delta);
  const afterUndo = predict(g, p, now).p;
  assert.ok(afterClose > before);
  assert.ok(Math.abs(afterUndo - before) < 1e-9, `${before} → ${afterUndo}`);
});

// The user's own complaint: YouTube (watched a lot), Anvisninger and TRÆ books
// (study material) were suggested after a day. Shopping/travel left a day should be.
function userTabs(now) {
  let id = 1; const T = (url, title, h) => ({ id: id++, url, title, windowId: 1, lastAccessed: now - h * H });
  return classify([
    ...[1, 2, 3, 4, 5, 6].map(i => T(`https://youtube.com/watch?v=${i}`, 'Video ' + i, 21)),
    T('https://anvisninger.dk/pdf/253.pdf', 'SBI 253 Styrke.pdf', 48), T('https://edu.anvisninger.dk/titles/1', 'Småhuse', 50),
    T('https://traeinfo.dk', 'Forside | Træinfo', 24), T('https://traeindex-dk.ek.idm.oclc.org/books/78', 'TRÆ 78 Træbyggeri', 25),
    T('https://amazon.de/x', 'USB-C hub - shopping', 24), T('https://zalando.dk/y', 'Sko - shopping', 26), T('https://booking.com/hotel', 'Hotel i Rom', 30)
  ]);
}

test('day one: platforms and study material are not suggested after a day; throwaway topics are', () => {
  const now = start + 40 * D, groups = userTabs(now);
  const names = recommend(groups, emptyPatterns(), { now, limit: 5 }).map(r => r.name);
  for (const n of ['YouTube', 'Anvisninger', 'Træ & konstruktion']) assert.ok(!names.includes(n), `${n} suggested: ${names}`);
  assert.ok(names.includes('Shopping') && names.includes('Rejser & steder'), names.join(', '));
});

test('with browser history, sites you use on most days drop to almost zero', () => {
  const now = start + 40 * D, groups = userTabs(now), p = emptyPatterns();
  recordHistory(p, 'YouTube', { days: 27, pages: 240 }, now);
  recordHistory(p, 'Anvisninger', { days: 14, pages: 60 }, now);
  const s = scoreGroups(groups, p, now);
  assert.ok(s.get('YouTube').p < 0.05, `YouTube ${s.get('YouTube').p}`);
  assert.ok(s.get('Anvisninger').p < 0.05, `Anvisninger ${s.get('Anvisninger').p}`);
  assert.match(s.get('YouTube').reason, /brugt 27 af de sidste 30 dage/);
  // Even a long-idle YouTube stays low when you use it daily.
  const old = classify([{ id: 1, url: 'https://youtube.com/watch?v=1', title: 'x', windowId: 1, lastAccessed: now - 5 * D }]);
  assert.ok(scoreGroups(old, p, now).get('YouTube').p < SUGGEST_AT);
});

test('stored models from older priors are re-based, keeping per-group lessons', () => {
  const old = { groups: {}, snooze: {}, model: { w: { bias: -1.8, idle: 0.9, 'g:YouTube': -1.2 }, n: 40, acc: 0.8, lastTrain: [] } };
  const m = normalizePatterns(old).model;
  assert.equal(m.pv, PRIOR_VERSION);
  assert.equal(m.w.bias, PRIOR.bias);
  assert.equal(m.w['g:YouTube'], -1.2);
  assert.equal(m.n, 40);
});

test('groups in use right now are never suggested and sink in Smart sort', () => {
  const now = start + 30 * D, g = grp('Video', 3000, now);
  g.tabs[0].audible = true;
  assert.equal(scoreGroups([g], emptyPatterns(), now).get('Video').p, 0);
  assert.equal(recommend([g], emptyPatterns(), { now }).length, 0);
});

test('duplicates inside a group push it up', () => {
  const now = start + 5 * D, a = grp('A', 150, now), b = grp('B', 150, now);
  b.tabs.forEach(t => { t.url = 'https://b.example/same'; });
  const s = scoreGroups([a, b], emptyPatterns(), now);
  assert.ok(s.get('B').p > s.get('A').p);
});

test('screenshot regression: AI and social apps are platforms you return to, not stale topics', () => {
  const now = start + 50 * D; let id = 1;
  const T = (url, title, h) => ({ id: id++, url, title, windowId: 1, lastAccessed: now - h * H });
  const groups = classify([T('https://gemini.google.com/app/1', 'Gemini', 20), T('https://x.com/home', 'Home / X', 20), T('https://claude.ai/chat/1', 'Claude', 20),
    T('https://dribbble.com/shots/1', 'Dashboard UI inspiration', 20), T('https://behance.net/x', 'Branding project', 20)]);
  const s = scoreGroups(groups, emptyPatterns(), now);
  for (const n of ['Gemini', 'X', 'Claude']) { assert.equal(s.get(n)?.kind, 'platform', n); assert.ok(s.get(n).p < SUGGEST_AT, `${n} ${s.get(n).p}`); }
  assert.ok(!groups.some(g => g.name === 'Arbejde & projekter'), 'X no longer lands in a work topic');
  // Unknown topic after 20 h is a guess: shown humbly, but still ranked above the apps.
  const design = s.get('Design & inspiration').p;
  assert.ok(design > s.get('Gemini').p && design < 0.8, `design ${design}`);
});

test('Behold on one group never lowers any other group, and the kept one sinks', () => {
  const now = start + 60 * D; let id = 1;
  const T = (url, title, h) => ({ id: id++, url, title, windowId: 1, lastAccessed: now - h * H });
  const groups = classify([T('https://stackoverflow.com/q/1', 'javascript promise', 21), T('https://developer.mozilla.org/x', 'Array sort JavaScript', 21),
    T('https://gemini.google.com/app', 'Gemini', 24), T('https://amazon.de/x', 'USB-C hub - shopping', 30), T('https://booking.com/h', 'Hotel i Rom', 300)]);
  const p = emptyPatterns(), before = scoreGroups(groups, p, now);
  const code = groups.find(g => g.name === 'Kode & teknologi');
  trainGroup(p, code, 0, 4, now, { globalScale: 0 });
  recordKeep(p, 'group:Kode & teknologi', { now, group: 'Kode & teknologi', hours: 24 });
  const after = scoreGroups(groups, p, now);
  for (const g of groups) if (g.name !== 'Kode & teknologi') assert.ok(after.get(g.name).p >= before.get(g.name).p - 1e-9, `${g.name} ${before.get(g.name).p} → ${after.get(g.name).p}`);
  assert.ok(after.get('Kode & teknologi').p <= 0.1);
  assert.equal(after.get('Kode & teknologi').reason, 'Du valgte Behold');
});

test('success rate counts real decisions only, and the counts add up', () => {
  const { p } = simulate(10);
  const st = modelStats(p);
  assert.equal(st.hits + st.misses, st.total);
  assert.equal(st.total, 20, 'one close + one Behold per simulated day');
  assert.ok(st.rate > 0.6 && st.rate <= 1, `rate ${st.rate}`);
  const before = modelStats(p).total;
  trainGroup(p, grp('X', 600, start + 11 * D), 0, 0.1, start + 11 * D);   // weak signal
  assert.equal(modelStats(p).total, before, 'weak "untouched" signals are not scored');
});

test('every scored guess is logged (newest first, max 50) with what you did and what it guessed', () => {
  const { p } = simulate(30);
  const log = modelStats(p).log;
  assert.equal(log.length, 50);
  assert.ok(log[0].at >= log[49].at);
  for (const l of log) { assert.ok(['Nyheder', 'GitHub'].includes(l.name)); assert.ok(l.label === 0 || l.label === 1); assert.equal(typeof l.hit, 'boolean'); assert.ok(l.p >= 0 && l.p <= 1); }
});

test('screenshot regression: OneDrive you use every day sinks; brand-new one-off sites rise above it', () => {
  const now = start + 80 * D, p = emptyPatterns();
  // OneDrive used on 12 different days, never closed.
  for (let d = 12; d >= 1; d--) recordUse(p, 'OneDrive', now - d * D + 10 * H);
  let id = 1; const T = (url, title, h) => ({ id: id++, url, title, windowId: 1, lastAccessed: now - h * H });
  const groups = classify([
    T('https://onedrive.live.com/a', 'Dokumenter', 20), T('https://x-my.sharepoint.com/personal/y/Documents/Rapport.docx', 'Rapport.docx', 22),
    T('https://craftedbygc.com/', 'Crafted by GC', 14), T('https://superhuman.com/', 'Superhuman', 16), T('https://raycast.com/', 'Raycast', 13),
    ...[1, 2, 3, 4, 5, 6].map(i => T(`https://refero.design/p/${i}`, 'Refero ' + i, 15))
  ]);
  const s = scoreGroups(groups, p, now);
  const one = s.get('OneDrive').p;
  for (const g of groups.filter(g => g.name !== 'OneDrive')) assert.ok(s.get(g.name).p > one, `${g.name} ${s.get(g.name).p} should be above OneDrive ${one}`);
  assert.ok(one < 0.2, `OneDrive ${one}`);
});
