const K = { SEEN: 'ts:seen', WL: 'ts:whitelist', TIMEOUT: 'ts:timeout', ENABLED: 'ts:enabled' };

let wl = [];
let enabled = true;
let timeoutMin = 10;

const getLocal = (keys) => chrome.storage.local.get(keys);
const setLocal = (obj) => chrome.storage.local.set(obj);

function L(key, params) {
  return window.__tsT(key, undefined, params);
}

function setStatus(msg) {
  document.getElementById('status').textContent = msg || '';
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch (e) {
    return '';
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function windowHttpTabs() {
  const win = await chrome.windows.getCurrent({ populate: true });
  return win.tabs.filter((t) => t && t.url && t.url.startsWith('http'));
}

async function tick() {
  const r = await chrome.runtime.sendMessage({ ts: 'tick' });
  await renderTabs();
  return r;
}

function render() {
  const listEl = document.getElementById('list');
  void listEl;
  renderTabs();
  renderWhitelist();
  document.getElementById('enabledToggle').checked = enabled;
  document.getElementById('timeoutSel').value = String(timeoutMin);
}

async function renderTabs() {
  const listEl = document.getElementById('list');
  const tabs = await windowHttpTabs();
  const n = tabs.length;
  const m = tabs.filter((t) => t.discarded).length;
  document.getElementById('statsN').textContent = L('statsN', { n, m });
  listEl.textContent = '';
  if (!tabs.length) {
    const div = document.createElement('div');
    div.className = 'empty';
    div.textContent = L('noTabs');
    listEl.appendChild(div);
    return;
  }
  for (const t of tabs) {
    const row = document.createElement('div');
    row.className = 'trow';
    row.dataset.tabId = String(t.id);

    const info = document.createElement('div');
    info.className = 'tinfo';
    const title = document.createElement('div');
    title.className = 'ttitle';
    title.textContent = t.title || t.url;
    const sub = document.createElement('div');
    sub.className = 'tsub';
    sub.textContent = (t.pinned ? '📌 ' : '') + t.url;
    info.appendChild(title);
    info.appendChild(sub);
    row.appendChild(info);

    const badge = document.createElement('span');
    badge.className = 'badge ' + (t.discarded ? 'asleep' : 'awake');
    badge.textContent = L(t.discarded ? 'asleep' : 'awake');
    row.appendChild(badge);

    if (t.discarded) {
      const wake = document.createElement('button');
      wake.className = 'wake-b';
      wake.textContent = L('wake');
      wake.addEventListener('click', async () => {
        await chrome.tabs.reload(t.id);
        setStatus(L('woken'));
        await renderTabs();
      });
      row.appendChild(wake);
    } else {
      const suspend = document.createElement('button');
      suspend.className = 'suspend-b';
      suspend.textContent = L('suspend');
      suspend.addEventListener('click', async () => {
        await chrome.tabs.discard(t.id);
        setStatus(L('snoozed', { n: 1 }));
        await renderTabs();
      });
      row.appendChild(suspend);

      const h = hostOf(t.url);
      const blocked = wl.includes(h.toLowerCase());
      const block = document.createElement('button');
      block.className = 'block-b' + (blocked ? ' blocked' : '');
      block.textContent = h;
      block.title = L('whitelist');
      block.addEventListener('click', async () => {
        if (wl.includes(h.toLowerCase())) {
          wl = wl.filter((x) => x.toLowerCase() !== h.toLowerCase());
          setStatus(L('removed'));
        } else {
          wl.push(h);
          setStatus(L('added'));
        }
        await setLocal({ [K.WL]: wl });
        renderWhitelist();
        await renderTabs();
      });
      row.appendChild(block);
    }
    listEl.appendChild(row);
  }
}

function renderWhitelist() {
  const chips = document.getElementById('wlChips');
  chips.textContent = '';
  for (const h of wl) {
    const c = document.createElement('span');
    c.className = 'wlchip';
    c.textContent = h;
    c.addEventListener('click', async () => {
      wl = wl.filter((x) => x !== h);
      await setLocal({ [K.WL]: wl });
      setStatus(L('removed'));
      renderWhitelist();
      await renderTabs();
    });
    chips.appendChild(c);
  }
}

function addFromInput() {
  const inp = document.getElementById('wlInput');
  const raw = inp.value.trim().toLowerCase();
  inp.value = '';
  if (!raw) return;
  let host = raw;
  if (/^https?:\/\//.test(host)) {
    try {
      host = new URL(raw).host;
    } catch (e) {
      return;
    }
  }
  if (!wl.includes(host)) {
    wl.push(host);
    setLocal({ [K.WL]: wl });
    setStatus(L('added'));
    renderWhitelist();
    renderTabs();
  }
}

async function init() {
  await window.__tsApply(document);
  const s = await getLocal([K.WL, K.ENABLED, K.TIMEOUT]);
  wl = Array.isArray(s[K.WL]) ? s[K.WL] : [];
  enabled = s[K.ENABLED] !== false;
  timeoutMin = typeof s[K.TIMEOUT] === 'number' ? s[K.TIMEOUT] : 10;

  document.getElementById('enabledToggle').addEventListener('change', async (e) => {
    enabled = e.target.checked;
    await setLocal({ [K.ENABLED]: enabled });
  });

  document.getElementById('timeoutSel').addEventListener('change', async (e) => {
    timeoutMin = Number(e.target.value);
    await setLocal({ [K.TIMEOUT]: timeoutMin });
  });

  document.getElementById('suspendAllBtn').addEventListener('click', async () => {
    const tabs = await windowHttpTabs();
    let n = 0;
    for (const t of tabs) {
      if (t.discarded || t.pinned || t.active) continue;
      const h = hostOf(t.url);
      if (wl.includes(h.toLowerCase())) continue;
      try {
        await chrome.tabs.discard(t.id);
        n++;
      } catch (e) {
        /* ignore */
      }
    }
    setStatus(n ? L('snoozed', { n }) : '');
    await renderTabs();
  });

  document.getElementById('wlAddBtn').addEventListener('click', addFromInput);
  document.getElementById('wlInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addFromInput();
  });

  render();
}

init();

window.__tsTick = tick;
window.__tsWindowHttpTabs = windowHttpTabs;
window.__tsTabs = () => chrome.tabs.query({});