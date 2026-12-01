import test from 'node:test';
import assert from 'node:assert/strict';
import { iconKey, iconSvg, ICONS } from '../extension/icons.js';
import { TOPICS, classify } from '../extension/classifier.js';

test('every built-in group name has a specific preset icon (never the globe fallback)', () => {
  const names = ['YouTube', 'GitHub', 'OneDrive', 'Google Drev', 'Gmail', 'Outlook', 'Notion', 'Figma', 'ChatGPT', 'Netflix', 'Spotify', 'LinkedIn', 'Reddit', 'Facebook', 'Instagram', 'Discord', 'Twitch',
    'Jira', 'Confluence', 'Google Forms', 'Google Classroom', 'Google Meet', 'Google Keep', 'Google Fotos', 'Google Oversæt', 'Google Scholar', 'iCloud', 'OneNote', 'Word', 'Excel', 'PowerPoint', 'Microsoft 365', 'Gemini', 'Claude', 'Perplexity', 'Copilot', 'Telegram', 'WhatsApp', 'Messenger', 'X', 'Slack', 'Microsoft Teams', 'Canva', 'Google Kalender', 'Google Maps',
    'Anvisninger', 'Træ & konstruktion', 'Ure & accessories', 'Økonomi', 'Nyheder & samfund', 'Lokal udvikling', 'Lokalt netværk', 'Dubletter', 'Glemte faner', ...TOPICS.map(t => t[0])];
  for (const n of names) assert.notEqual(iconKey(n), 'globe', n);
  assert.equal(iconKey('YouTube'), 'play'); assert.equal(iconKey('Design & inspiration'), 'brush'); assert.equal(iconKey('Kode & teknologi'), 'code');
});

test('user-named groups get icons from keywords; unknown names fall back to the globe', () => {
  assert.equal(iconKey('Musik til arbejde'), 'music');
  assert.equal(iconKey('Skoleopgaver'), 'cap');
  assert.equal(iconKey('Ferie i Rom'), 'pin');
  assert.equal(iconKey('Xyzzy'), 'globe');
});

test('every icon key resolves to SVG markup and classifier output is covered', () => {
  for (const k of Object.values(ICONS)) assert.match(k, /<(path|rect|circle)/);
  const g = classify([{ id: 1, url: 'https://youtube.com/watch?v=1', title: 'x', windowId: 1 }]);
  assert.match(iconSvg(g[0].name), /^<svg class="gicon"/);
});
