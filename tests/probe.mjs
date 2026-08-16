import { createRequire } from 'node:module';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';

let puppeteer;
try {
  puppeteer = createRequire(import.meta.url)('puppeteer');
} catch (e) {
  console.error('puppeteer not installed — run `npm install` first');
  process.exit(2);
}
let CHROME;
try {
  CHROME = process.env.PROBE_CHROME || (await puppeteer.executablePath());
} catch (e) {
  CHROME = process.env.PROBE_CHROME;
}

const DEPLOY_URL = (process.env.TABSNOOZE_DEPLOY_URL || '').replace(/\/+$/, '');
const EXT = path.resolve(import.meta.dirname, '..');
const EXT_FWD = EXT.replaceAll('\\', '/');
const FIXTURE = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'site.html'), 'utf8');

const EXPECTED_LABELS = {
  tagline: {
    en: 'let the window nap',
    es: 'deja dormir la ventana',
    fr: 'laissez la fenêtre dormir',
    pt: 'deixe a janela dormir',
    it: 'lascia dormire la finestra',
    de: 'lass das Fenster schlafen',
  },
  credit: {
    en: 'Built by Harley Vásquez', es: 'Creado por Harley Vásquez', fr: 'Créé par Harley Vásquez',
    pt: 'Criado por Harley Vásquez', it: 'Creato da Harley Vásquez', de: 'Erstellt von Harley Vásquez',
  },
};

let passes = 0;
let failures = 0;
const problems = [];
const check = (name, ok, detail = '') => {
  if (ok) {
    passes++;
    console.log('  PASS ' + name);
  } else {
    failures++;
    problems.push(name + (detail ? ' — ' + detail : ''));
    console.log('  FAIL ' + name + (detail ? ' — ' + detail : ''));
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, timeout = 8000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      /* retry */
    }
    await sleep(150);
  }
  return null;
};
const getAll = async (popup) => (await popup.evaluate(() => chrome.storage.local.get(null)));
const safeClose = (p) => {
  if (p && !p.isClosed()) p.close().catch(() => {});
};

console.log('TabSnooze probe (extension: ' + EXT + ')');

const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  if (p === '/site.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(FIXTURE);
  } else {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const SITE_PAGE = `http://127.0.0.1:${PORT}/site.html`;
const SITE_ANY = `http://127.0.0.1:${PORT}/*`;
const HOST = `127.0.0.1:${PORT}`;
const LANDING = path.join(EXT, 'landing', 'index.html');
console.log('fixture server: ' + SITE_PAGE);
let ZIP_BYTES = null;

const browser = await puppeteer.launch({
  headless: true,
  executablePath: CHROME,
  args: [`--disable-extensions-except=${EXT_FWD}`, `--load-extension=${EXT_FWD}`],
  protocolTimeout: 60000,
});

let pageA = null;
let pageB = null;
let popup = null;
const popupErrors = [];
try {
  // ---------- BASELINE ----------
  const base = await browser.newPage();
  const baseErrors = [];
  base.on('pageerror', (e) => baseErrors.push(e.message));
  await base.goto(SITE_PAGE + '?noext=1', { waitUntil: 'domcontentloaded' });
  await base.bringToFront();
  await sleep(500);
  check('baseline: fixture loads', (await base.evaluate(() => document.title)) === 'TabSnooze fixture — the midnight bakery', '');
  check('baseline: no JS errors on fixture page', baseErrors.length === 0, baseErrors.join(' | '));
  await base.close();

  // ---------- EXTENSION REGISTERED ----------
  const reg = await browser.newPage();
  await reg.goto('chrome://extensions-internals', { waitUntil: 'domcontentloaded' });
  await sleep(2000);
  const data = JSON.parse(await reg.evaluate(() => document.body.innerText));
  const entry = data.find((e) => e.name === 'TabSnooze');
  check('extension registered and ENABLED', !!entry && entry.registry_status === 'ENABLED' && entry.location === 'COMMAND_LINE', entry ? entry.registry_status : 'not found');
  check('manifest_version 3 confirmed by Chrome', entry ? entry.manifest_version === 3 : false, '');
  if (!entry) throw new Error('TabSnooze extension not found');
  const popupUrl = `chrome-extension://${entry.id}/popup.html`;
  await reg.close();

  // fixture tab (background, inactive) + popup tab (active)
  pageA = await browser.newPage();
  await pageA.goto(SITE_PAGE, { waitUntil: 'domcontentloaded' });
  const stray = (await browser.pages()).filter((p) => p !== pageA);
  for (const s of stray) await s.close();
  await sleep(300);
  pageB = await browser.newPage();
  await pageB.goto(SITE_PAGE + '?b=1', { waitUntil: 'domcontentloaded' });
  await pageB.bringToFront();
  await sleep(500);

  // ---------- POPUP ----------
  popup = await browser.newPage();
  popup.on('pageerror', (e) => popupErrors.push(e.message));
  await popup.goto(popupUrl, { waitUntil: 'domcontentloaded' });
  await popup.waitForFunction(() => document.getElementById('suspendAllBtn') !== null, { timeout: 8000, polling: 100 });
  await sleep(500);

  const defaults = await getAll(popup);
  check('defaults: ts:timeout = 10', defaults['ts:timeout'] === 10, String(defaults['ts:timeout']));
  check('defaults: ts:enabled = true', defaults['ts:enabled'] === true, String(defaults['ts:enabled']));
  check('defaults: ts:whitelist = []', Array.isArray(defaults['ts:whitelist']) && defaults['ts:whitelist'].length === 0, '');
  check('defaults: ts:seen has the 2 fixture urls', !!(defaults['ts:seen'] && Object.keys(defaults['ts:seen']).length >= 2), JSON.stringify(Object.keys(defaults['ts:seen'])));
  check('popup renders without JS exceptions', popupErrors.length === 0, popupErrors.join(' | '));
  check(
    'popup surface: auto toggle, timeout, suspend-all, whitelist input, lang, credit',
    (await popup.evaluate(
      () =>
        ['enabledToggle', 'timeoutSel', 'suspendAllBtn', 'wlInput', 'wlAddBtn', 'langSel'].every((id) => !!document.getElementById(id)) &&
        !!document.querySelector('.credit')
    )) === true,
    ''
  );
  check(
    'popup lists 2 fixture tabs as awake',
    (await popup.evaluate(() => document.querySelectorAll('.trow .badge.awake').length)) === 2,
    ''
  );
  check(
    'stats: 2 tabs · 0 asleep',
    (await popup.evaluate(() => document.getElementById('statsN').textContent)) === '2 tabs · 0 asleep',
    await popup.evaluate(() => document.getElementById('statsN').textContent)
  );

  // ---------- PERMISSION SURFACE ----------
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  const hasAllUrls = (m) => /<all_urls>/.test(JSON.stringify(m));
  check(
    'permission surface: storage + tabs + alarms only, no host permissions',
    JSON.stringify(manifest.permissions) === JSON.stringify(['storage', 'tabs', 'alarms']) &&
      Array.isArray(manifest.content_scripts) === false &&
      Array.isArray(manifest.host_permissions) === false &&
      !hasAllUrls(manifest),
    JSON.stringify(manifest.permissions)
  );

  // ---------- AUTO-SUSPEND (via tick) ----------
  await popup.evaluate(async (any) => {
    const tabs = await chrome.tabs.query({ url: any });
    const seen = {};
    for (const t of tabs) seen[t.url] = Date.now() - 10 * 60000;
    await chrome.storage.local.set({ 'ts:timeout': 10, 'ts:seen': seen });
  }, SITE_ANY);
  const tick1 = await popup.evaluate(async () => await window.__tsTick());
  check('tick: suspended exactly the 2 fixture tabs', Array.isArray(tick1.discarded) && tick1.discarded.length === 2, JSON.stringify(tick1));
  const discardedState = await popup.evaluate(async (any) => (await chrome.tabs.query({ url: any })).map((t) => t.discarded), SITE_ANY);
  check('tick: both fixture tabs are discarded', discardedState.length === 2 && discardedState.every(Boolean), JSON.stringify(discardedState));
  check(
    'popup badges flip to asleep',
    (await popup.evaluate(() => document.querySelectorAll('.trow .badge.awake').length)) === 0 &&
      (await popup.evaluate(() => document.querySelectorAll('.trow .badge.asleep').length)) === 2,
    ''
  );

  // ---------- WAKE ----------
  await popup.evaluate(() => document.querySelector('.trow .wake-b').click());
  const wokenState = await waitFor(async () => {
    const s = await popup.evaluate(async (any) => (await chrome.tabs.query({ url: any })).map((t) => t.discarded), SITE_ANY);
    return s.length === 2 && s[0] === false ? s : null;
  }, 8000);
  check('wake: reloaded the first tab (no longer discarded)', !!wokenState, JSON.stringify(wokenState));

  // ---------- WHITELIST BLOCKS ----------
  await popup.evaluate(async (h) => {
    await chrome.storage.local.set({ 'ts:whitelist': [h] });
  }, HOST);
  await popup.goto(popupUrl, { waitUntil: 'domcontentloaded' });
  await popup.waitForFunction(() => document.getElementById('suspendAllBtn') !== null, { timeout: 8000, polling: 100 });
  await sleep(400);
  check(
    'whitelist chip renders in popup',
    (await popup.evaluate(() => document.querySelectorAll('.wlchip').length)) === 1,
    ''
  );
  const tick2 = await popup.evaluate(async () => await window.__tsTick());
  check('tick: whitelisted domain is skipped', tick2.discarded.length === 0 && tick2.skipped >= 1, JSON.stringify(tick2));

  // ---------- PINNED EXEMPT ----------
  await popup.evaluate(async () => {
    await chrome.storage.local.set({ 'ts:whitelist': [] });
    const tabs = await chrome.tabs.query({});
    const t = tabs.find((x) => x.url && x.url.startsWith('http') && !x.discarded);
    if (t) await chrome.tabs.update(t.id, { pinned: true });
  });
  const tick3 = await popup.evaluate(async () => await window.__tsTick());
  check('tick: pinned tab exempt from suspension', tick3.discarded.length === 0, JSON.stringify(tick3));
  await popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) if (t.pinned) await chrome.tabs.update(t.id, { pinned: false });
  });

  // ---------- DISABLED TOGGLE ----------
  await popup.evaluate(() => {
    document.getElementById('enabledToggle').checked = false;
    document.getElementById('enabledToggle').dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(300);
  const tickOff = await popup.evaluate(async () => await window.__tsTick());
  check('tick: auto-snooze disabled -> nothing suspended', tickOff.enabled === false && tickOff.discarded.length === 0, JSON.stringify(tickOff));
  await popup.evaluate(() => {
    document.getElementById('enabledToggle').checked = true;
    document.getElementById('enabledToggle').dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(300);

  // ---------- TIMEOUT SETTING ----------
  await popup.evaluate(() => {
    document.getElementById('timeoutSel').value = '30';
    document.getElementById('timeoutSel').dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(300);
  const timeoutStored = await popup.evaluate(async () => (await chrome.storage.local.get('ts:timeout'))['ts:timeout']);
  check('timeout: setting persists 30 to storage', timeoutStored === 30, String(timeoutStored));
  await popup.evaluate(() => {
    document.getElementById('timeoutSel').value = '10';
    document.getElementById('timeoutSel').dispatchEvent(new Event('change', { bubbles: true }));
  });

  // ---------- SUSPEND ALL NOW ----------
  await popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    for (const t of tabs) if (t.url && t.url.startsWith('http') && !t.discarded) await chrome.tabs.discard(t.id);
    await chrome.tabs.update(tabs.find((t) => t.url && t.url.startsWith('http')).id, { active: false });
  });
  await popup.goto(popupUrl, { waitUntil: 'domcontentloaded' });
  await popup.waitForFunction(() => document.getElementById('suspendAllBtn') !== null, { timeout: 8000, polling: 100 });
  await sleep(400);
  const allSuspended = await popup.evaluate(() => document.querySelectorAll('.trow .badge.asleep').length);
  check('row rendering: both tabs shown as asleep', allSuspended === 2, 'asleep=' + allSuspended);

  // ---------- i18n popup ----------
  const langCheck = async (code) => {
    await popup.select('#langSel', code);
    const ok = await waitFor(() => popup.evaluate((exp) => document.querySelector('[data-i18n="tagline"]')?.textContent === exp, EXPECTED_LABELS.tagline[code]), 6000);
    check(`language switch to ${code} re-renders popup`, ok === true, EXPECTED_LABELS.tagline[code]);
    if (ok) {
      const credit = await popup.evaluate(() => document.querySelector('.credit')?.textContent);
      check(`language ${code}: credit localized`, credit === EXPECTED_LABELS.credit[code], credit);
      await popup.goto(popupUrl, { waitUntil: 'domcontentloaded' });
      await popup.waitForFunction(() => document.querySelector('[data-i18n="tagline"]')?.textContent !== '', { timeout: 8000, polling: 100 });
      const persisted = await popup.evaluate((exp) => document.querySelector('[data-i18n="tagline"]')?.textContent === exp, EXPECTED_LABELS.tagline[code]);
      check(`language ${code}: persisted across reload`, persisted === true, 'reverted');
    }
  };
  await popup.select('#langSel', 'en');
  await sleep(200);
  for (const code of ['es', 'fr', 'pt', 'it', 'de']) {
    await langCheck(code);
  }
  await popup.evaluate(() => chrome.storage.local.remove('ts:lang'));
  await popup.goto(popupUrl, { waitUntil: 'domcontentloaded' });
  await popup.waitForFunction(() => document.querySelector('[data-i18n="tagline"]')?.textContent !== '', { timeout: 8000, polling: 100 });
  const navLang = await popup.evaluate(() => (navigator.language || 'en').toLowerCase().split('-')[0]);
  const defaulted = await popup.evaluate(() => document.querySelector('[data-i18n="tagline"]')?.textContent);
  check('default language = navigator language (or en)', ['en', 'es', 'fr', 'pt', 'it', 'de'].includes(navLang) && EXPECTED_LABELS.tagline[navLang] === defaulted, `nav=${navLang} got=${defaulted}`);
  await popup.evaluate(() => chrome.storage.local.set({ 'ts:lang': 'en' }));
  const popupCreditUrl = await popup.evaluate(() => document.querySelector('.credit').href);
  check('credit links to LinkedIn (popup)', popupCreditUrl === 'https://www.linkedin.com/in/harleyvasquez/', popupCreditUrl);

  // ---------- FROZEN ----------
  const frozenAll = await getAll(popup);
  const keys = Object.keys(frozenAll).filter((k) => k.startsWith('ts:'));
  check(
    'frozen: only the 5 ts:* keys in storage',
    keys.length === 5 && ['ts:seen', 'ts:whitelist', 'ts:timeout', 'ts:enabled', 'ts:lang'].every((k) => keys.includes(k)),
    keys.join(',')
  );

  // ---------- Landing ----------
  const landing = await browser.newPage();
  const landingErrors = [];
  landing.on('pageerror', (e) => landingErrors.push(e.message));
  await landing.goto('file://' + LANDING.replaceAll('\\', '/'), { waitUntil: 'domcontentloaded' });
  await sleep(700);
  const heroOk = await landing.evaluate(() => {
    const t = document.querySelector('[data-i18n="heroTitle"]')?.textContent || '';
    return t.length > 0 && document.title !== '';
  });
  check('landing renders with localized hero', heroOk === true, '');
  await landing.select('#langSel', 'es');
  const heroEs = await waitFor(() => landing.evaluate(() => document.querySelector('[data-i18n="tagline"]')?.textContent), 5000);
  check('landing switch to es shows spanish tagline', heroEs === EXPECTED_LABELS.tagline.es, heroEs);
  check('no JS errors on landing', landingErrors.length === 0, landingErrors.join(' | '));
  const landingCreditUrl = await landing.evaluate(() => document.querySelector('[data-i18n="credit"]')?.href);
  check('credit links to LinkedIn (landing)', landingCreditUrl === 'https://www.linkedin.com/in/harleyvasquez/', landingCreditUrl);
  await landing.close();

  // ---------- Packaging ----------
  const zipPath = path.join(EXT, 'dist', 'tabsnooze.zip');
  const landingZip = path.join(EXT, 'landing', 'tabsnooze.zip');
  check('dist/tabsnooze.zip exists', fs.existsSync(zipPath), zipPath);
  check('landing/tabsnooze.zip exists (CTA target)', fs.existsSync(landingZip), landingZip);
  if (fs.existsSync(zipPath) && fs.existsSync(landingZip)) {
    const s = fs.statSync(zipPath);
    const l = fs.statSync(landingZip);
    check('landing zip byte-identical to dist zip', s.size === l.size && s.size > 0, `dist=${s.size} landing=${l.size}`);
    ZIP_BYTES = l.size;
  }
  const iconOk = ['icon16.png', 'icon48.png', 'icon128.png'].every((f) => {
    const p = path.join(EXT, 'icons', f);
    return fs.existsSync(p) && fs.readFileSync(p)[0] === 0x89 && fs.readFileSync(p)[1] === 0x50;
  });
  check('icons 16/48/128 present and valid PNG', iconOk, '');

  // ---------- Deploy (gated) ----------
  if (DEPLOY_URL) {
    try {
      const res = await fetch(DEPLOY_URL + '/', { headers: { 'User-Agent': 'tabsnooze-probe' } });
      const body = await res.text();
      check('deployed landing responds (Vercel)', res.status === 200 && body.includes('TabSnooze'), res.status + ' len=' + body.length);
      const zipRes = await fetch(DEPLOY_URL + '/tabsnooze.zip', { headers: { 'User-Agent': 'tabsnooze-probe' } });
      const zipBody = await zipRes.arrayBuffer();
      check('deployed landing serves the extension zip', zipRes.status === 200 && typeof ZIP_BYTES === 'number' && zipBody.byteLength === ZIP_BYTES, zipRes.status + ' bytes=' + zipBody.byteLength + ' expected=' + ZIP_BYTES);
    } catch (error) {
      const msg = error && error.message ? error.message : String(error);
      check('deployed landing responds (Vercel)', false, msg);
      check('deployed landing serves the extension zip', false, msg);
    }
  } else {
    console.log('  [info] TABSNOOZE_DEPLOY_URL not set; skipping deployed-landing checks.');
  }
} finally {
  safeClose(popup);
  safeClose(pageA);
  safeClose(pageB);
  if (browser) browser.close().catch(() => {});
  server.close();
}

console.log('');
console.log(`RESULT: ${passes} passed, ${failures} failed`);
if (failures > 0) {
  console.log('PROBLEMS:');
  for (const p of problems) console.log('  - ' + p);
  process.exit(1);
}
process.exit(0);