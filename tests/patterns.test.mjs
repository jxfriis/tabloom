import test from 'node:test';
import assert from 'node:assert/strict';
import { recommend, recordClose, recordUse, recordKeep, recordUndo, emptyPatterns, normalizeUrl, formatAge, threshold, prune } from '../extension/patterns.js';
import { closeRisk } from '../extension/closing.js';
const H = 36e5, now = Date.UTC(2026, 11, 1, 12);
const t = (id, url, hoursAgo, extra = {}) => ({ id, url, title: 'x', windowId: 1, lastAccessed: now - hoursAgo * H, ...extra });
const g = (name, tabs, color = 'blue') => ({ name, color, tabs });

test('a topic group left for a day is suggested; a few hours, fresh or active groups are not', () => {
  const s = recommend([g('Shopping', [t(1, 'https://shop.example/a', 30)]), g('Rejser', [t(4, 'https://travel.example/a', 5)]), g('GitHub', [t(2, 'https://github.com/a', .5)]), g('Notion', [t(3, 'https://notion.so/a', 90, { active: true })])], emptyPatterns(), { now });
  assert.deepEqual(s.map(x => x.name), ['Shopping']);
  assert.match(s[0].reason, /Ikke brugt i 30 t/);
});

test('learned idle time from your own clean-ups replaces the default', () => {
  const p = emptyPatterns();
  for (let i = 0; i < 4; i++) recordClose(p, 'YouTube', { now, idleMin: 30, accepted: true });
  const groups = [g('YouTube', [t(1, 'https://youtube.com/a', 1)])];
  assert.equal(recommend(groups, emptyPatterns(), { now }).length, 0, 'default waits 3 h');
  const s = recommend(groups, p, { now });
  assert.equal(s.length, 1); assert.match(s[0].reason, /du lukker den tit/);
});

test('groups you keep are snoozed and then need much more idle time', () => {
  const groups = [g('Studie', [t(1, 'https://lms.example/a', 6)])];
  const p = emptyPatterns();
  recordKeep(p, 'group:Studie', { now, group: 'Studie' });
  assert.equal(recommend(groups, p, { now }).length, 0, 'snoozed');
  recordKeep(p, 'x', { now, group: 'Studie', hours: 0 });
  p.snooze = {};
  assert.equal(recommend(groups, p, { now }).length, 0, 'kept repeatedly → not suggested at 6 h');
  assert.equal(recommend([g('Studie', [t(1, 'https://lms.example/a', 24 * 21)])], p, { now }).length, 1, 'but tabs untouched for weeks still are');
});

test('undo restores the learned idle time from before the close', () => {
  const p = emptyPatterns();
  recordClose(p, 'A', { now, idleMin: 600 });
  recordClose(p, 'A', { now, idleMin: 10 });
  recordUndo(p, 'A', now);
  assert.equal(p.groups.A.idleAtClose, 600);
});

test('frequent use raises the patience threshold', () => {
  const p = emptyPatterns();
  for (let i = 19; i >= 0; i--) recordUse(p, 'GitHub', now - i * H);
  assert.ok(threshold(p.groups.GitHub, emptyPatterns(), 'GitHub', now) > threshold(null, emptyPatterns(), '_', now));   // fixed clock: not the real date
});

test('use bursts within five minutes count once', () => {
  const p = emptyPatterns();
  recordUse(p, 'A', now); recordUse(p, 'A', now + 60e3); recordUse(p, 'A', now + 10 * 60e3);
  assert.equal(Math.round(p.groups.A.uses), 2);
});

test('duplicates keep the most recent copy and never touch pinned, active or audible tabs', () => {
  const s = recommend([g('Docs', [t(1, 'https://docs.example/a#x', 1), t(2, 'https://www.docs.example/a/?utm_source=x', 2), t(3, 'https://docs.example/a', .1, { active: true }), t(4, 'https://docs.example/b', 3, { pinned: true }), t(5, 'https://docs.example/b', 4)])], emptyPatterns(), { now });
  const d = s.find(x => x.kind === 'dupes');
  assert.deepEqual(d.ids.sort(), [1, 2, 5]);
  assert.equal(normalizeUrl('https://www.x.dk/a/?utm_medium=y#top'), 'https://x.dk/a');
});

test('forgotten single tabs are bundled; pinned tabs are never suggested', () => {
  const s = recommend([g('A', [t(1, 'https://a.example', 200), t(2, 'https://a.example/2', 1)]), g('B', [t(3, 'https://b.example', 300), t(4, 'https://b.example/p', 400, { pinned: true }), t(5, 'https://b.example/2', .2)])], emptyPatterns(), { now, limit: 3 });
  const old = s.find(x => x.kind === 'old');
  assert.deepEqual(old.ids.sort(), [1, 3]);
  assert.ok(s.every(x => !x.ids.includes(4)));
});

test('at most `limit` suggestions and unknown timestamps are ignored', () => {
  const groups = Array.from({ length: 6 }, (_, i) => g('G' + i, [t(i, `https://g${i}.example`, 10 + i)]));
  groups.push(g('NoTime', [{ id: 99, url: 'https://n.example', windowId: 1 }]));
  const s = recommend(groups, emptyPatterns(), { now, limit: 3 });
  assert.equal(s.length, 3); assert.ok(s.every(x => x.name !== 'NoTime'));
});

test('age formatting and pruning', () => {
  assert.equal(formatAge(30e3), 'nu'); assert.equal(formatAge(5 * 60e3), '5 min'); assert.equal(formatAge(3 * H), '3 t'); assert.equal(formatAge(72 * H), '3 d');
  const p = emptyPatterns(); recordUse(p, 'Old', now - 200 * 24 * H); recordUse(p, 'New', now); p.snooze.x = now - 1;
  prune(p, now); assert.deepEqual(Object.keys(p.groups), ['New']); assert.deepEqual(p.snooze, {});
});

test('close risk detects whole windows, all of Chrome and pinned tabs', () => {
  const tabs = [{ id: 1, windowId: 1 }, { id: 2, windowId: 1, pinned: true }, { id: 3, windowId: 2 }];
  assert.deepEqual(closeRisk(tabs, { 1: 3, 2: 1 }, new Set([1, 2])), { windows: 0, all: false, pinned: 1 }, 'a chrome:// tab keeps window 1 open');
  assert.deepEqual(closeRisk(tabs, { 1: 2, 2: 1 }, new Set([3])), { windows: 1, all: false, pinned: 0 });
  assert.equal(closeRisk(tabs, { 1: 2, 2: 1 }, new Set([1, 2, 3])).all, true);
});
