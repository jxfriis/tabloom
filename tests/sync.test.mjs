import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot, readSnapshot, mergeSnapshot, snapshotBytes, SYNC_PREFIX } from '../extension/sync.js';
import { emptyPatterns, recordUse, recordClose, trainGroup, predict } from '../extension/patterns.js';

const H = 36e5, now = Date.UTC(2026, 11, 2, 12);
const settings = (extra = {}) => ({ mode: 'smart', auto: false, autoMode: 'off', suggest: true, rules: {}, urlRules: {}, syncMode: 'sync', ...extra });
const grp = (name, idleH) => ({ name, color: 'blue', tabs: [{ id: 1, url: `https://${name.toLowerCase()}.example/`, title: name, windowId: 1, lastAccessed: now - idleH * H }] });

test('a snapshot round-trips: what the desktop learned shows up on the laptop', () => {
  const desk = emptyPatterns();
  for (let i = 0; i < 3; i++) { trainGroup(desk, grp('Nyheder', 2), 1, 1, now); recordClose(desk, 'Nyheder', { now, idleMin: 120 }); }
  recordUse(desk, 'GitHub', now);
  const snap = readSnapshot(buildSnapshot(desk, settings({ autoMode: '30' }), 'desk', now));
  const laptop = mergeSnapshot(emptyPatterns(), settings({ syncMode: 'sync' }), snap);
  assert.ok(laptop.changed);
  assert.equal(Math.round(laptop.patterns.groups.Nyheder.closes), 3);
  assert.equal(laptop.settings.autoMode, '30', 'settings follow');
  assert.equal(laptop.settings.syncMode, 'sync', 'this PC keeps its own sync choice');
  // Same prediction on both computers.
  const a = predict(grp('Nyheder', 2), desk, now).p, b = predict(grp('Nyheder', 2), laptop.patterns, now).p;
  assert.ok(Math.abs(a - b) < 0.01, `${a} vs ${b}`);
  assert.equal(laptop.patterns.model.hits + laptop.patterns.model.misses, desk.model.hits + desk.model.misses);
});

test('per group the newest profile wins; unsent local changes keep the local model', () => {
  const local = emptyPatterns(); recordUse(local, 'A', now); recordUse(local, 'B', now - 5 * H);
  const remote = emptyPatterns(); recordUse(remote, 'A', now - 9 * H); recordUse(remote, 'B', now);
  remote.model.w.bias = -9; local.model.w.bias = -1;
  const snap = readSnapshot(buildSnapshot(remote, settings(), 'other', now));
  const m = mergeSnapshot(local, settings(), snap, { dirty: true });
  assert.equal(m.patterns.groups.A.updated, local.groups.A.updated, 'local A is newer');
  assert.equal(m.patterns.groups.B.updated, remote.groups.B.updated, 'remote B is newer');
  assert.equal(m.patterns.model.w.bias, -1, 'dirty: our unsent model wins, and is sent next');
  assert.equal(mergeSnapshot(local, settings(), snap, { dirty: false }).patterns.model.w.bias, -9);
});

test('fits Chrome sync quotas even with many groups (100 KB total, 8 KB per item)', () => {
  const p = emptyPatterns();
  for (let i = 0; i < 400; i++) { recordUse(p, 'Gruppe med et langt navn nummer ' + i, now - i * 60e3); p.model.w['g:Gruppe med et langt navn nummer ' + i] = 0.123456; }
  for (let i = 0; i < 50; i++) p.model.log.push({ at: now, name: 'Gruppe ' + i, p: 0.5, label: 1, hit: true });
  const snap = buildSnapshot(p, settings({ rules: { 'example.com': 'Eksempel' } }), 'dev', now);
  assert.ok(snapshotBytes(snap) < 100 * 1024, `total ${snapshotBytes(snap)}`);
  for (const [k, v] of Object.entries(snap)) assert.ok(new TextEncoder().encode(k + JSON.stringify(v)).length < 8192, `${k} too big`);
  assert.equal(readSnapshot(snap).groups.length, 150, 'newest 150 groups are shared');
  assert.ok(Object.keys(snap).every(k => k.startsWith(SYNC_PREFIX)));
});
