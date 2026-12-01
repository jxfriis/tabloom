// RAM. Chrome does not let extensions measure its own memory on the stable
// channel (chrome.processes is Dev-only), so Chrome's share is an *estimate*
// from its tabs, shown with "≈". The computer's real RAM comes from
// chrome.system.memory and only sharpens the colour when the PC is under pressure.

const MB = 1024 ** 2, GB = 1024 ** 3;

// Rough per-tab costs, calibrated against Windows Task Manager
// (38 tabs ≈ 2.0 GB): browser/GPU base + light pages + heavy web apps.
export const COST = { base: 300 * MB, page: 35 * MB, heavy: 80 * MB, audible: 60 * MB };
const HEAVY = /(^|\.)(youtube\.com|netflix\.com|twitch\.tv|figma\.com|canva\.com|docs\.google\.com|sheets\.google\.com|slides\.google\.com|drive\.google\.com|mail\.google\.com|maps\.google\.com|gemini\.google\.com|outlook\.(live|office|office365)\.com|teams\.(microsoft|live)\.com|slack\.com|discord\.com|notion\.so|chatgpt\.com|claude\.ai|perplexity\.ai|onedrive\.live\.com|sharepoint\.com|spotify\.com|instagram\.com|facebook\.com|x\.com|twitter\.com|web\.whatsapp\.com|web\.telegram\.org)$/i;

const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

export function estimateChrome(tabs = []) {
  let bytes = COST.base, live = 0, sleeping = 0;
  for (const t of tabs) {
    if (t.discarded) { sleeping++; continue; }
    live++;
    bytes += HEAVY.test(hostOf(t.url)) ? COST.heavy : COST.page;
    if (t.audible) bytes += COST.audible;
  }
  return { bytes, live, sleeping };
}

// Level from Chrome's share of the computer's RAM; one step worse when the
// whole computer is nearly full (then closing tabs matters most).
export const SHARE = { mid: 0.20, high: 0.35 };
export function ramLevel(info, chromeBytes) {
  if (!info || !(info.capacity > 0)) return null;
  const used = Math.max(0, info.capacity - (info.availableCapacity ?? 0));
  const system = used / info.capacity;
  const chrome = chromeBytes ?? 0, share = chrome / info.capacity;
  let n = share >= SHARE.high ? 2 : share >= SHARE.mid ? 1 : 0;
  if (system >= 0.9) n = Math.min(2, n + 1);
  return { chrome, used, total: info.capacity, share, system, level: ['ok', 'mid', 'high'][n] };
}

const gb = v => (Math.round(v / GB * 10) / 10).toLocaleString('da-DK', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export function formatRam(r) { return r ? `≈ ${gb(r.chrome)} GB` : ''; }

export function describeRam(r, est) {
  if (!r) return '';
  const word = r.level === 'high' ? 'Chrome bruger meget – luk gerne nogle faner' : r.level === 'mid' ? 'Chrome bruger en del' : 'Chrome har god plads';
  const tabs = est ? ` ud fra ${est.live} aktive faner${est.sleeping ? ` (${est.sleeping} sovende tæller ikke)` : ''}` : '';
  return `Chrome: ca. ${gb(r.chrome)} GB – anslået${tabs}.\nChrome lader ikke udvidelser måle det præcist.\nComputeren: ${Math.round(r.system * 100)} % af ${Math.round(r.total / GB)} GB i brug.\n${word}`;
}

export async function readSystemMemory() {
  try { return await chrome.system?.memory?.getInfo?.(); } catch { return null; }
}
