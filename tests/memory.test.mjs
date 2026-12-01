import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { estimateChrome, ramLevel, formatRam, describeRam, COST } from '../extension/memory.js';
const GB = 1024 ** 3, MB = 1024 ** 2;

// The user's real case: 38 tabs, Task Manager said Chrome ≈ 2.0 GB while the
// whole PC had 11.2 of 16 GB in use. The old display showed 11.2 GB — wrong.
function userTabs() {
  const heavy = ['https://youtube.com/watch?v=1', 'https://youtube.com/watch?v=2', 'https://chatgpt.com/c/1', 'https://claude.ai/chat/1', 'https://gemini.google.com/app',
    'https://mail.google.com/mail', 'https://onedrive.live.com/x', 'https://x.com/home', 'https://web.telegram.org/a', 'https://figma.com/file/1', 'https://notion.so/x', 'https://discord.com/app'];
  const light = Array.from({ length: 26 }, (_, i) => `https://site${i}.example/page`);
  return [...heavy, ...light].map(url => ({ url }));
}

test('Chrome estimate for the user\'s 38 tabs lands near the 2.0 GB Task Manager showed', () => {
  const est = estimateChrome(userTabs());
  assert.equal(est.live, 38);
  const gb = est.bytes / GB;
  assert.ok(gb > 1.6 && gb < 2.6, `estimate ${gb.toFixed(2)} GB`);
});

test('sleeping tabs cost nothing, audible tabs cost extra', () => {
  const base = estimateChrome([{ url: 'https://a.example' }]).bytes;
  assert.equal(estimateChrome([{ url: 'https://a.example', discarded: true }]).bytes, COST.base);
  assert.equal(estimateChrome([{ url: 'https://a.example', audible: true }]).bytes, base + COST.audible);
  assert.equal(estimateChrome([{ url: 'https://a.example', discarded: true }]).sleeping, 1);
});

test('colour follows Chrome\'s share of RAM, not the whole computer', () => {
  const pc = { capacity: 16 * GB, availableCapacity: 4.8 * GB };          // PC at 70 %
  assert.equal(ramLevel(pc, 2.0 * GB).level, 'ok');                       // Chrome 12.5 % → green
  assert.equal(ramLevel(pc, 4.0 * GB).level, 'mid');
  assert.equal(ramLevel(pc, 6.0 * GB).level, 'high');
  // PC almost full → one step worse.
  assert.equal(ramLevel({ capacity: 16 * GB, availableCapacity: 1 * GB }, 2.0 * GB).level, 'mid');
  assert.equal(ramLevel(null, GB), null);
});

test('display says ≈ Chrome GB, tooltip is honest about it being an estimate', () => {
  const est = estimateChrome(userTabs());
  const r = ramLevel({ capacity: 16 * GB, availableCapacity: 4.8 * GB }, 2017.7 * MB);
  assert.equal(formatRam(r), '≈ 2,0 GB');
  const tip = describeRam(r, est);
  assert.match(tip, /anslået ud fra 38 aktive faner/);
  assert.match(tip, /Computeren: 70 % af 16 GB i brug/);
});

test('manifest asks for system.memory (user-approved) and nothing for history', () => {
  const m = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url)));
  assert.ok(m.permissions.includes('system.memory'));
  assert.ok(!m.permissions.includes('history') && !(m.optional_permissions || []).includes('history'));
});

test('a fixed key gives Tabloom the same extension ID on every computer (needed for sync)', async () => {
  const crypto = await import('node:crypto');
  const m = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url)));
  assert.ok(m.key, 'manifest has a key');
  const id = [...crypto.createHash('sha256').update(Buffer.from(m.key, 'base64')).digest('hex').slice(0, 32)].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('');
  assert.equal(id, 'ofpdmjmjimfbglfjdpihdhlejhaalafl');
});
