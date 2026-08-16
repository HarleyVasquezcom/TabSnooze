const K = {
  SEEN: 'ts:seen',
  WL: 'ts:whitelist',
  TIMEOUT: 'ts:timeout',
  ENABLED: 'ts:enabled',
  LANG: 'ts:lang',
};
const ALARM = 'tsTick';

async function seed() {
  const cur = await chrome.storage.local.get(Object.values(K));
  const out = {};
  if (!cur[K.SEEN] || typeof cur[K.SEEN] !== 'object') out[K.SEEN] = {};
  if (!Array.isArray(cur[K.WL])) out[K.WL] = [];
  if (typeof cur[K.TIMEOUT] !== 'number') out[K.TIMEOUT] = 10;
  if (typeof cur[K.ENABLED] !== 'boolean') out[K.ENABLED] = true;
  if (Object.keys(out).length) await chrome.storage.local.set(out);
}

chrome.runtime.onInstalled.addListener(seed);

chrome.alarms.create(ALARM, { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === ALARM) await runSuspender();
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'loading' && tab.url && tab.url.startsWith('http')) {
    chrome.storage.local.get(K.SEEN).then((s) => {
      const seen = s[K.SEEN] || {};
      seen[tab.url] = Date.now();
      chrome.storage.local.set({ [K.SEEN]: seen });
    });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.ts === 'tick') {
    runSuspender().then((r) => sendResponse(r));
    return true;
  }
});

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch (e) {
    return '';
  }
}

async function runSuspender() {
  const s = await chrome.storage.local.get(Object.values(K));
  const list = await chrome.tabs.query({});
  const wl = (s[K.WL] || []).map((h) => String(h).toLowerCase());
  const seen = s[K.SEEN] || {};
  const timeoutMs = Math.max(0.001, Number(s[K.TIMEOUT]) || 10) * 60000;
  const now = Date.now();
  const live = new Set();
  const discarded = [];
  let skipped = 0;
  if (s[K.ENABLED] === false) return { discarded, skipped, enabled: false };
  for (const t of list) {
    if (!t.url || !t.url.startsWith('http')) continue;
    live.add(t.url);
    if (t.discarded || t.pinned || t.active) continue;
    const h = hostOf(t.url);
    if (wl.includes(h.toLowerCase())) {
      skipped++;
      continue;
    }
    const start = seen[t.url] || now;
    if (now - start >= timeoutMs) {
      try {
        await chrome.tabs.discard(t.id);
        discarded.push(t.url);
      } catch (e) {
        /* tab already gone */
      }
    }
  }
  for (const u of Object.keys(seen)) if (!live.has(u)) delete seen[u];
  await chrome.storage.local.set({ [K.SEEN]: seen });
  return { discarded, skipped, enabled: true };
}