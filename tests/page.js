#!/usr/bin/env node
// ============================================================
// YouTube Bulk Editor - Real Page Tests
// Run: node tests/page.js
//
// Copyright (c) 2026 Chirag Mehta
//
// Loads the real docs/index.html with the real docs/editor.js in headless
// Chrome, against a local server and a fake YouTube. No packages needed.
// Set CHROME_PATH if Chrome is not in a usual place. A missing browser is a
// failure, never a silent skip.
//
// Set DOCS_DIR to test another copy of the site, such as an older release.
// ============================================================

const fs    = require('fs');
const os    = require('os');
const path  = require('path');
const http  = require('http');
const { spawn } = require('child_process');

const DOCS   = process.env.DOCS_DIR || path.join(__dirname, '..', 'docs');
const page   = fs.readFileSync(path.join(DOCS, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(DOCS, 'editor.js'), 'utf8');

const results = [];
const record = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`  ${ok ? '✅' : '❌'} ${name}${!ok && detail ? `: ${detail}` : ''}`);
};

// ── 1. Every id the script asks for exists in the page ───────
function idsUsedByScript(code) {
  const ids = new Set();
  // $('id'), getElementById('id') and on('id', ...)
  for (const m of code.matchAll(/(?:\$|getElementById|\bon)\('([\w-]+)'/g)) ids.add(m[1]);
  // ['id1','id2'].forEach(id => ...) and .forEach(containerId => ...)
  for (const m of code.matchAll(/\[([^\]]+)\]\.forEach\((?:id|containerId) =>/g)) {
    for (const q of m[1].matchAll(/'([\w-]+)'/g)) ids.add(q[1]);
  }
  return [...ids];
}
const idsInPage = new Set([...page.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
const usedIds   = idsUsedByScript(script);
const missing   = usedIds.filter(id => !idsInPage.has(id));
record(`All ${usedIds.length} element ids used by editor.js exist in index.html`, usedIds.length > 40 && !missing.length, `missing ${missing.join(', ')}`);

// ── 2. Flows in a real browser ───────────────────────────────
// An older release as a browser may have cached it: no reconnect prompt and
// a script link without a version.
const oldPage = page
  .replace(/<div id="reconnectBanner"[\s\S]*?<\/div>/, '')
  .replace(/src="editor\.js[^"]*"/, 'src="editor.js"');

// Runs in the browser before editor.js. Fakes YouTube and records problems.
function fakeYouTube() {
  window.YT_EDITOR_CONFIG = { backendUrl: location.origin + T.base };
  window.T.errors = [];
  window.T.mode   = 'ok';
  addEventListener('error', e => T.errors.push(e.message));
  addEventListener('unhandledrejection', e => T.errors.push(String(e.reason)));
  T.realFetch = window.fetch.bind(window);
  // Tell the server at once, the app may reload an old page before it finishes loading
  if (T.isOld) T.realFetch(T.base + '/saw-old', { keepalive: true });
  // Also catches ids that editor.js builds while running
  else {
    const find = document.getElementById.bind(document);
    document.getElementById = id => {
      const found = find(id);
      if (!found) T.errors.push(`no element with id ${id}`);
      return found;
    };
  }
  const reply = (status, body) => new Response(JSON.stringify(body), { status });
  const channels = T.scenario === 'channels' ? ['c1', 'c2'] : ['c1'];
  window.fetch = async (url, opts = {}) => {
    url = String(url);
    if (opts.method === 'PUT') return T.mode === '401' ? reply(401, { error: { message: 'Invalid Credentials' } }) : reply(200, {});
    if (url.includes('/channels')) return reply(200, { items: channels.map(id => ({ id, snippet: { title: id }, contentDetails: { relatedPlaylists: { uploads: id } } })) });
    if (url.includes('/playlistItems')) return reply(200, { items: ['A1', 'B2'].map(videoId => ({ contentDetails: { videoId } })) });
    if (url.includes('/videos')) return reply(200, { items: ['A1', 'B2'].map(id => ({ id, snippet: { title: 'Title ' + id, description: '', tags: [] } })) });
    return reply(200, {});
  };
}

// Runs in the browser. Each scenario is called on every page load it causes,
// returns true when it passed, or nothing when it is about to leave the page.
function driver() {
  const el      = id => document.getElementById(id);
  const visible = id => !!el(id) && el(id).getClientRects().length > 0;
  const until   = async (what, test) => {
    for (let i = 0; i < 60; i++) { if (test()) return; await new Promise(r => setTimeout(r, 50)); }
    throw new Error(`timed out waiting for ${what}, toast: "${el('toast')?.textContent}", errors: ${T.errors.join(' | ')}`);
  };
  const must    = (what, ok) => { if (!ok) throw new Error(what); };
  const inEditor = () => until('the editor with 2 videos', () => visible('screenEditor') && !visible('screenLoading') && document.querySelectorAll('.video-row').length === 2);
  const title   = () => document.querySelector('.title-field[data-vid="A1"]');
  const edit    = text => { title().value = text; title().dispatchEvent(new Event('input')); };

  const scenarios = {
    // Landing page, sign in, editor
    async signin() {
      if (!T.token) { await until('the landing page', () => visible('screenSignIn')); el('btnSignIn').click(); return; }
      await inEditor();
      must('token still in the address bar', !location.hash);
      return true;
    },
    // Expired session while saving, reconnect, edits back
    async reconnect() {
      await inEditor();
      if (T.token === 'first') {
        must('prompt shown too early', !visible('reconnectBanner'));
        edit('Edited title');
        T.mode = '401';
        el('btnSaveAll').click();
        await until('the reconnect prompt', () => visible('reconnectBanner'));
        must('prompt has no text', el('reconnectMsg').textContent && el('btnReconnect').textContent);
        el('btnReconnect').click();
        return;
      }
      must('edits not restored', title().value === 'Edited title');
      return !visible('reconnectBanner');
    },
    // Refresh, Switch Channel and Disconnect ask before dropping edits
    async channels() {
      await until('the channel picker', () => visible('screenPicker'));
      document.querySelector('.channel-pick-btn').click();
      await inEditor();
      let asked = 0, answer = false;
      window.confirm = () => { asked++; return answer; };
      edit('Edited title');
      ['btnRefresh', 'btnSwitchChannel', 'btnSignOut'].forEach(id => el(id).click());
      must('not every action asked', asked === 3);
      must('Cancel lost the edit', visible('screenEditor') && title().value === 'Edited title');
      answer = true;
      el('btnRefresh').click();
      await until('fresh data', () => visible('screenEditor') && title()?.value === 'Title A1');
      el('btnSwitchChannel').click();
      must('picker not shown', visible('screenPicker'));
      document.querySelector('.channel-pick-btn').click();
      await inEditor();
      el('btnSignOut').click();
      await until('the landing page', () => visible('screenSignIn'));
      return !sessionStorage.getItem('yt_editor_token');
    },
    // The browser cached an older page, then a new script was released
    async stale() {
      await inEditor();
      must('browser did not use its cached old page', await (await T.realFetch(T.base + '/saw-old?ask')).text() === 'yes');
      return !T.isOld && !!el('reconnectBanner');
    },
    // Worst case: the older page keeps coming back. The app must still work.
    async alwaysold() {
      must('test page is not the old one', T.isOld && !el('reconnectBanner'));
      await inEditor();
      edit('Edited title');
      T.mode = '401';
      el('btnSaveAll').click();
      await until('a session message', () => visible('toast') && el('toast').textContent.includes('session has expired'));
      return title().value === 'Edited title';
    }
  };

  addEventListener('load', async () => {
    let outcome;
    try {
      const passed = await scenarios[T.scenario]();
      if (passed === undefined) return; // the page is about to be replaced
      outcome = passed && !T.errors.length ? 'ok' : `failed, errors: ${T.errors.join(' | ')}`;
    } catch (e) { outcome = e.message; }
    sessionStorage.clear();
    location.href = await (await T.realFetch(T.base + '/done', { method: 'POST', body: outcome })).text();
  });
}

const SCENARIOS = {
  signin:    'Signing in reaches the editor with no page errors',
  reconnect: 'An expired session shows Reconnect, and edits come back',
  channels:  'Refresh, Switch Channel and Disconnect ask first, then work',
  stale:     'An old page left in the browser cache updates itself and signs in',
  alwaysold: 'The editor still works if the old page cannot be updated'
};
const names   = Object.keys(SCENARIOS);
const first   = name => (name === 'signin' ? '/signin/' : name === 'stale' ? '/stale/prime' : `/${name}/?auth=success#token=first`);
const outcomes = {};
let stalePageHits = 0, sawOld = false, finish;
const finished = new Promise(r => { finish = r; });

function servePage(res, scenario, isOld, headers = {}) {
  const setup = `<script>window.T=${JSON.stringify({ scenario, isOld, base: `/${scenario}` })};` +
    `T.token=new URLSearchParams(location.hash.slice(1)).get('token')||sessionStorage.getItem('yt_editor_token');` +
    `(${fakeYouTube})();(${driver})();</script>`;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...headers });
  // A function, so that $ signs in the setup code are not read as patterns
  res.end((isOld ? oldPage : page).replace('<head>', () => `<head>${setup}`));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const [, scenario, file = ''] = url.pathname.split('/');
  const text = body => { res.writeHead(200, { 'Cache-Control': 'no-store' }); res.end(body); };

  if (file === 'editor.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(script); }
  if (url.pathname.endsWith('/auth/login')) { res.writeHead(302, { Location: `/${scenario}/?auth=success#token=fresh` }); return res.end(); }
  if (file === 'saw-old') { if (!url.search) sawOld = true; return text(sawOld ? 'yes' : 'no'); }
  if (file === 'done') {
    let body = '';
    req.on('data', d => { body += d; });
    return req.on('end', () => {
      outcomes[scenario] = body;
      const next = names[names.indexOf(scenario) + 1];
      text(next ? first(next) : 'about:blank');
      if (!next) finish();
    });
  }
  // Puts the old page in the browser cache, then signs in
  if (file === 'prime') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end('<script>fetch("/stale/?auth=success").then(r=>r.text()).then(()=>{location.href="/stale/?auth=success#token=first"})</script>');
  }
  if (SCENARIOS[scenario] && !file) {
    if (scenario === 'stale' && stalePageHits++ === 0) return servePage(res, scenario, true, { 'Cache-Control': 'max-age=3600' });
    return servePage(res, scenario, scenario === 'alwaysold');
  }
  res.writeHead(404); res.end();
});

function findChrome() {
  return [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].find(p => p && fs.existsSync(p));
}

(async () => {
  const chrome = findChrome();
  if (!chrome) record('Chrome is available for the page flows', false, 'install Chrome or set CHROME_PATH');
  else {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ybe-page-test-'));
    const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}${first(names[0])}`], { stdio: 'ignore' });
    const exited = new Promise(r => child.on('exit', r));
    await Promise.race([finished, exited, new Promise(r => setTimeout(r, 45000))]);
    child.kill();
    await exited;
    server.closeAllConnections();
    server.close();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    names.forEach(n => record(SCENARIOS[n], outcomes[n] === 'ok', outcomes[n] || 'did not finish'));
  }
  const passed = results.filter(Boolean).length;
  console.log(`PAGE  ${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
})();
