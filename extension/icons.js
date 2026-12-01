// Preset line icons for group names. Simple 24×24 stroke glyphs drawn in the
// group's colour – generic symbols, not brand logos. Pure data + lookup, no DOM.

export const ICONS = {
  play: '<rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="M10 9.2v5.6l4.8-2.8Z" fill="currentColor"/>',
  branch: '<circle cx="6" cy="5.5" r="2"/><circle cx="6" cy="18.5" r="2"/><circle cx="18" cy="7.5" r="2"/><path d="M6 7.5v9M18 9.5v.5a4 4 0 0 1-4 4H8.5a2.5 2.5 0 0 0-2.5 2.5"/>',
  cloud: '<path d="M7 18.5h10.5a4 4 0 0 0 .4-7.98A6 6 0 0 0 6.3 10.6 4 4 0 0 0 7 18.5Z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
  doc: '<path d="M6 3h8l4 4v14H6Z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  pen: '<path d="M15 4l5 5-9 9H6v-5Z"/><path d="m13 6 5 5"/>',
  sparkle: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 16v4M17 18h4"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7.5 4v16M16.5 4v16M3 9h4.5M3 15h4.5M16.5 9H21M16.5 15H21"/>',
  music: '<path d="M9 18V6l11-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3h3A2.5 2.5 0 0 1 16 5.5V7M3 13h18"/>',
  chat: '<path d="M20.5 12a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1-4.3A8.5 8.5 0 1 1 20.5 12Z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6 6 0 0 1 3.5 5.5"/>',
  camera: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".9" fill="currentColor"/>',
  tv: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5Z"/><path d="M4 20.5V5.5M20 18v3H6.5M8.5 7.5h7"/>',
  tree: '<path d="m12 2.5 6 8H6Z"/><path d="m12 8 7.5 10h-15Z"/><path d="M12 18v3.5"/>',
  building: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h1.5M13.5 7H15M9 11h1.5M13.5 11H15M9 15h1.5M13.5 15H15M10.5 21v-2.5h3V21"/>',
  watch: '<circle cx="12" cy="12" r="6"/><path d="M12 9.5V12l1.8 1.2M9 6.6 9.7 3h4.6l.7 3.6M9 17.4l.7 3.6h4.6l.7-3.6"/>',
  chart: '<path d="M4 4v16h16"/><path d="m8 15 3.5-4.5 3 3L20 7"/>',
  news: '<path d="M4 5h13v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><path d="M17 9h3v10a2 2 0 0 1-2 2M7.5 9h6M7.5 13h6M7.5 17h3.5"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  brush: '<path d="M18.4 3.6a2.1 2.1 0 0 1 3 3L12.5 15.5l-3-3Z"/><path d="M9.5 12.5C6.8 12.5 5 14.3 5 16.6c0 1.6-.8 2.6-2.5 3.2 4.6 1.6 9.6.4 10-3.3"/>',
  cap: '<path d="M2 9.5 12 4.5l10 5-10 5Z"/><path d="M6 11.5v4.8c3.3 2.6 8.7 2.6 12 0v-4.8M22 9.5v5"/>',
  bag: '<path d="M5 8h14l-1.2 13H6.2Z"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
  cup: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Z"/><path d="M17 10.5h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12.5 3v3"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9.5 3 2.5-3 2.5M12.5 15H17"/>',
  wifi: '<path d="M2 9a14.5 14.5 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.3" r=".9" fill="currentColor"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20.5 20.5-4.8-4.8"/>',
  heart: '<path d="M12 20s-8-4.8-8-10.6A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.4C20 15.2 12 20 12 20Z"/>',
  game: '<rect x="2.5" y="7" width="19" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="15.5" cy="11.5" r=".9" fill="currentColor"/><circle cx="17.5" cy="13.5" r=".9" fill="currentColor"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'
};

// Exact names produced by the classifier (and Tabloom's own suggestion kinds).
const EXACT = {
  'YouTube': 'play', 'GitHub': 'branch', 'OneDrive': 'cloud', 'Google Drev': 'folder', 'Gmail': 'mail', 'Outlook': 'mail',
  'Notion': 'doc', 'Figma': 'pen', 'ChatGPT': 'sparkle', 'Netflix': 'film', 'Spotify': 'music', 'LinkedIn': 'briefcase',
  'Reddit': 'chat', 'Facebook': 'users', 'Instagram': 'camera', 'Discord': 'chat', 'Twitch': 'tv',
  'Anvisninger': 'book', 'Træ & konstruktion': 'tree', 'Byggeri & arkitektur': 'building', 'Ure & accessories': 'watch',
  'Økonomi': 'chart', 'Nyheder & samfund': 'news', 'Kode & teknologi': 'code', 'Design & inspiration': 'brush',
  'Studie & opgaver': 'cap', 'Arbejde & projekter': 'briefcase', 'Shopping': 'bag', 'Rejser & steder': 'pin',
  'Læring & research': 'book', 'Mad & hverdag': 'cup', 'Lokal udvikling': 'terminal', 'Lokalt netværk': 'wifi',
  'Dubletter': 'copy', 'Glemte faner': 'clock', 'Google': 'search', 'Stack Overflow': 'code', 'TRÆinfo': 'tree',
  'Ditur': 'watch', 'DR': 'news', 'TV 2': 'tv',
  'Jira': 'briefcase', 'Confluence': 'doc', 'Google Forms': 'doc', 'Google Classroom': 'cap', 'Google Meet': 'users', 'Google Keep': 'doc', 'Google Fotos': 'camera', 'Google Oversæt': 'chat', 'Google Scholar': 'book', 'iCloud': 'cloud',
  'OneNote': 'book', 'Word': 'doc', 'Excel': 'chart', 'PowerPoint': 'tv', 'Microsoft 365': 'folder',
  'Gemini': 'sparkle', 'Claude': 'sparkle', 'Perplexity': 'sparkle', 'Copilot': 'sparkle', 'Telegram': 'chat', 'WhatsApp': 'chat',
  'Messenger': 'chat', 'X': 'chat', 'Slack': 'chat', 'Microsoft Teams': 'briefcase', 'Canva': 'brush', 'Google Kalender': 'calendar', 'Google Maps': 'pin'
};

// Keyword rules for user-named groups and site-name fallbacks (Danish + English).
const RULES = [
  [/youtube|video|film|serie|stream|netflix|hbo|disney|viaplay/i, 'film'],
  [/musik|music|spotify|soundcloud|podcast|lyd/i, 'music'],
  [/mail|e-?post|indbakke|inbox/i, 'mail'],
  [/kode|code|coding|dev|program|github|gitlab|api|software|tech|tekno/i, 'code'],
  [/design|ui\b|ux\b|kunst|art\b|tegning|inspiration|figma|dribbble|behance|pinterest/i, 'brush'],
  [/studie|skole|uni|opgave|eksamen|kursus|undervis|lektie|moodle|itslearning|lms/i, 'cap'],
  [/arbejde|work|job|projekt|project|kunde|møde|meeting/i, 'briefcase'],
  [/shop|køb|indkøb|butik|amazon|zalando|ebay|tilbud/i, 'bag'],
  [/rejse|ferie|travel|hotel|fly|kort|map|steder/i, 'pin'],
  [/økonomi|bank|penge|aktie|invest|finance|budget|pension|nordnet/i, 'chart'],
  [/nyhed|news|avis|politik/i, 'news'],
  [/mad|opskrift|recipe|food|cook|kaffe|restaurant/i, 'cup'],
  [/læs|bog|book|research|wiki|læring|learn|artikel|guide|anvisning|manual|docs?\b|dokumentation/i, 'book'],
  [/byg|hus|bolig|arkitekt|renover|konstruktion/i, 'building'],
  [/træ|wood|skov|have|natur/i, 'tree'],
  [/\bure?\b|watch|smykke/i, 'watch'],
  [/chat|forum|social|reddit|discord|telegram|messenger|whatsapp|besked/i, 'chat'],
  [/foto|billed|photo|image|instagram|galleri/i, 'camera'],
  [/cloud|drive|onedrive|dropbox|sharepoint|icloud/i, 'cloud'],
  [/dokument|notat|note|notion|docs/i, 'doc'],
  [/\bai\b|gpt|claude|gemini|copilot|llm/i, 'sparkle'],
  [/spil|game|gaming|steam|twitch/i, 'game'],
  [/kalender|calendar|planlæg|plan\b/i, 'calendar'],
  [/sundhed|health|fitness|træning|sport/i, 'heart'],
  [/søg|search|google/i, 'search'],
  [/lokal|localhost|udvikling/i, 'terminal'],
  [/venner|familie|people|team|folk/i, 'users']
];

export function iconKey(name) {
  const n = String(name || '').trim();
  if (EXACT[n]) return EXACT[n];
  for (const [re, key] of RULES) if (re.test(n)) return key;
  return 'globe';
}

export function iconSvg(name, size = 14) {
  return `<svg class="gicon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[iconKey(name)]}</svg>`;
}
