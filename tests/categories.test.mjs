import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewGroups, reviewLearned } from '../extension/categories.js';
const D = 864e5, now = Date.UTC(2026, 11, 7, 12);
const G = (id, title, extra = {}) => ({ id, title, color: 'blue', windowId: 1, tabs: 3, lastUsed: now - 3600e3, active: false, ...extra });

test('duplicates: the biggest group is kept, the others are recommended (merged when in the same window)', () => {
  const r = reviewGroups([G(1, 'YouTube', { tabs: 6 }), G(2, 'youtube', { tabs: 1 }), G(3, 'YouTube', { tabs: 2, windowId: 2 })], now);
  const by = id => r.find(x => x.id === id);
  assert.equal(by(1).recommend, false);
  assert.equal(by(2).recommend, true); assert.equal(by(2).mergeInto, 1);
  assert.equal(by(3).recommend, true); assert.equal(by(3).mergeInto, null, 'other window: removed, not merged');
  assert.match(by(3).reasons[0], /andet vindue/);
});

test('unused and tiny groups are recommended; groups in use never are', () => {
  const r = reviewGroups([G(1, 'Gammel', { lastUsed: now - 5 * D }), G(2, 'Lille', { tabs: 1, lastUsed: now - 2 * D }), G(3, 'Brugt nu', { lastUsed: now - 9 * D, active: true }), G(4, 'Frisk')], now);
  const by = id => r.find(x => x.id === id);
  assert.ok(by(1).recommend); assert.match(by(1).reasons.join(), /Ikke brugt i 5 d/);
  assert.ok(by(2).recommend); assert.match(by(2).reasons.join(), /Kun 1 fane/);
  assert.equal(by(3).recommend, false, 'the active tab is in it');
  assert.equal(by(4).recommend, false);
  assert.equal(r[0].recommend, true, 'recommended first');
});

test('learned categories not open and unseen for two weeks are suggested for forgetting', () => {
  const p = { groups: { Gammel: { uses: 2, lastUse: now - 20 * D, updated: now - 20 * D }, Ny: { uses: 5, lastUse: now - D, updated: now - D }, Åben: { uses: 1, lastUse: now - 30 * D, updated: now - 30 * D } } };
  const r = reviewLearned(p, new Set(['Åben']), now);
  const by = n => r.find(x => x.name === n);
  assert.ok(by('Gammel').recommend); assert.equal(by('Ny').recommend, false); assert.equal(by('Åben').recommend, false);
});
