#!/usr/bin/env node
// ============================================================
// YouTube Bulk Editor - Behaviour Tests
// Run: node tests/behaviour.js
//
// Copyright (c) 2026 Chirag Mehta
//
// Runs the real docs/editor.js against a small fake page and a fake
// YouTube, with no dependencies. Covers logic, not layout.
// ============================================================

const fs   = require('fs');
const path = require('path');
const vm   = require('vm');
const code = fs.readFileSync(path.join(__dirname, '..', 'docs', 'editor.js'), 'utf8');

// ── Fake page ────────────────────────────────────────────────
function fakeElement() {
  const classes = new Set(), handlers = {};
  return {
    style: {}, dataset: {}, value: '', textContent: '', innerHTML: '', disabled: false, handlers,
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      contains: c => classes.has(c),
      toggle: (c, on = !classes.has(c)) => { on ? classes.add(c) : classes.delete(c); }
    },
    addEventListener: (type, fn) => { handlers[type] = fn; },
    appendChild() {}, replaceChildren() {}, click() {},
    querySelector: () => fakeElement(), querySelectorAll: () => [], closest: () => fakeElement()
  };
}

const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
const VIDEOS = { A1: 'Alpha', B2: 'Beta', C3: 'Gamma' };

// Starts a fresh copy of the app. storage survives between copies like a real tab.
async function startApp({ storage = new Map([['yt_editor_token', 't']]), search = '' } = {}) {
  const els = {}, windowHandlers = {};
  const net = { mode: 'ok', puts: [], readsFail: false, channels: ['ch1', 'ch2'] };
  const app = { net, storage, confirms: [], answer: true };
  const store = m => ({ getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) });
  const context = {
    console, URLSearchParams, URL, Blob, requestAnimationFrame: fn => fn(), clearTimeout,
    setTimeout: fn => setTimeout(fn, 0),
    localStorage: store(new Map()), sessionStorage: store(storage),
    location: { search, hash: '', pathname: '/', href: '' }, history: { replaceState() {} },
    scrollTo() {}, confirm: q => { app.confirms.push(q); return app.answer; },
    addEventListener: (type, fn) => { windowHandlers[type] = fn; },
    document: {
      body: fakeElement(), addEventListener() {}, createElement: fakeElement,
      getElementById: id => (els[id] ??= fakeElement()),
      querySelector: () => null, querySelectorAll: () => []
    },
    fetch: async (url, opts = {}) => {
      if (opts.method === 'PUT') {
        net.puts.push(JSON.parse(opts.body));
        await new Promise(r => setTimeout(r, 2));
        if (net.mode === 'offline') throw new TypeError('Failed to fetch');
        if (net.mode === '401') return json(401, { error: { message: 'Invalid Credentials' } });
        return json(200, {});
      }
      if (net.readsFail) throw new TypeError('Failed to fetch');
      if (url.includes('/channels')) return json(200, { items: net.channels.map(id => ({ id, contentDetails: { relatedPlaylists: { uploads: id } } })) });
      if (url.includes('/playlistItems')) return json(200, { items: Object.keys(VIDEOS).map(videoId => ({ contentDetails: { videoId } })) });
      if (url.includes('/videos')) return json(200, { items: Object.entries(VIDEOS).map(([id, title]) => ({ id, snippet: { title, description: '', tags: [] } })) });
      return json(200, {});
    }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(code, context);
  app.run     = js => vm.runInContext(js, context);
  app.el      = id => context.document.getElementById(id);
  app.shown   = id => !app.el(id).classList.contains('hidden');
  app.click   = id => app.el(id).handlers.click({ stopPropagation() {} });
  app.edits   = () => JSON.parse(app.run('JSON.stringify(editedVideos)'));
  app.edit    = (id, fields) => app.run(`editedVideos[${JSON.stringify(id)}] = ${JSON.stringify(fields)}`);
  app.warnsOnLeave = () => { let warned = false; windowHandlers.beforeunload({ preventDefault() { warned = true; } }); return warned; };
  app.href    = () => context.location.href;
  windowHandlers.DOMContentLoaded();
  await new Promise(r => setTimeout(r, 10));
  return app;
}
async function openChannel() {
  const app = await startApp();
  await app.run('loadVideos(cachedChannels[1])');
  return app;
}

// ── Tests ────────────────────────────────────────────────────
const tests = {
  'Leaving warns only while edits are unsaved': async () => {
    const app = await openChannel();
    const clean = app.warnsOnLeave();
    app.edit('A1', { title: 'x' });
    const edited = app.warnsOnLeave();
    await app.run("saveRow('A1')");
    return !clean && edited && !app.warnsOnLeave();
  },
  'Refresh, Switch Channel and Disconnect ask first, Cancel keeps edits': async () => {
    const app = await openChannel();
    app.edit('A1', { title: 'x' });
    app.answer = false;
    for (const id of ['btnRefresh', 'btnSwitchChannel', 'btnSignOut']) await app.click(id);
    return app.confirms.length === 3 && app.confirms.every(q => q.includes('1 video will')) && app.edits().A1.title === 'x' && app.shown('screenEditor') && app.storage.has('yt_editor_token');
  },
  'No question is asked when nothing is unsaved': async () => {
    const app = await openChannel();
    for (const id of ['btnRefresh', 'btnSwitchChannel', 'btnSignOut']) await app.click(id);
    return app.confirms.length === 0 && app.shown('screenSignIn');
  },
  'Accepting a refresh discards edits and reloads': async () => {
    const app = await openChannel();
    app.edit('A1', { title: 'x' });
    await app.click('btnRefresh');
    return Object.keys(app.edits()).length === 0 && app.shown('screenEditor');
  },
  'Accepting a channel switch discards edits and opens the picker': async () => {
    const app = await openChannel();
    app.edit('A1', { title: 'x' });
    await app.click('btnSwitchChannel');
    return Object.keys(app.edits()).length === 0 && app.shown('screenPicker') && !app.warnsOnLeave();
  },
  'A failed refresh returns to the editor with edits intact': async () => {
    const app = await openChannel();
    app.edit('A1', { title: 'x' });
    app.net.readsFail = true;
    await app.click('btnRefresh');
    return app.shown('screenEditor') && !app.shown('screenLoading') && app.edits().A1.title === 'x';
  },
  'A refresh that finds no channels returns to the editor': async () => {
    const app = await openChannel();
    app.net.channels = [];
    await app.click('btnRefresh');
    return app.shown('screenEditor') && !app.shown('screenLoading') && app.el('toast').textContent.startsWith('No YouTube channels');
  },
  'An outdated page reloads once, a current page never does': async () => {
    const app = await startApp();
    const version = app.run('APP_VERSION'), old = 'https://x.test/editor.js';
    app.run('var reloads = 0; window.location.reload = () => { reloads++; }');
    const current = app.run(`reloadIfOutdated('${old}?v=${version}')`);
    const first   = app.run(`reloadIfOutdated('${old}')`);
    const second  = app.run(`reloadIfOutdated('${old}?v=2.3.5')`);
    const once    = app.run('reloads') === 1;
    app.run(`reloadIfOutdated('${old}?v=${version}')`); // the reload worked, so a later old page may reload again
    return !current && first && !second && once && app.run(`reloadIfOutdated('${old}')`);
  },
  'CSV import applies only the ticked fields that changed': async () => {
    const app = await openChannel();
    app.run("parseAndPreviewCSV('Video ID,Title,Description,Tags\\nA1,New,Text,\"x, y\"\\nB2,Beta,,\\nZ9,Zed,,\\n')");
    const html = app.el('importTableBody').innerHTML, summary = app.el('importSummary').innerHTML;
    app.el('importApplyDesc').checked = false;
    app.click('btnConfirmImport');
    return html.includes('Title, Description, Tags') && html.includes('No Change') && html.includes('Not Found') && summary.includes('3 rows in file') &&
      JSON.stringify(app.edits()) === '{"A1":{"title":"New","tags":"x, y"}}';
  },
  'Invalid titles, descriptions and tags are never sent': async () => {
    const app = await openChannel();
    const bad = [{ title: '  ' }, { title: 'a <b' }, { description: 'a > b' }, { tags: 'a'.repeat(501) }];
    let rejected = 0;
    for (const fields of bad) { app.edit('A1', fields); await app.run("saveRow('A1')").catch(e => { if (e.isInvalid) rejected++; }); }
    return rejected === bad.length && app.net.puts.length === 0;
  },
  'Tags are counted the way YouTube counts them': async () => {
    const app = await openChannel();
    return app.run("tagsLength(parseTags(''))") === 0 && app.run("tagsLength(parseTags('a, b'))") === 3 && app.run("tagsLength(parseTags('a b, c'))") === 7;
  },
  'Double-clicking Save sends one update': async () => {
    const app = await openChannel();
    app.edit('A1', { title: 'x' });
    const first = app.run("saveRow('A1')"), second = app.run("saveRow('A1')");
    const locked = app.el('btnSaveAll').disabled;
    await Promise.all([first, second]);
    return app.net.puts.length === 1 && locked && !app.el('btnSaveAll').disabled;
  },
  'Save All sends each valid row once and skips invalid ones': async () => {
    const app = await openChannel();
    app.edit('A1', { title: 'x' }); app.edit('B2', { title: '' }); app.edit('C3', { title: 'z' });
    await app.click('btnSaveAll');
    return app.net.puts.map(p => p.id).join() === 'A1,C3' && Object.keys(app.edits()).join() === 'B2' && !app.el('btnSaveAll').disabled;
  },
  'Offline save shows the network error, not the reconnect prompt': async () => {
    const app = await openChannel();
    app.el('reconnectBanner').classList.add('hidden');
    app.edit('A1', { title: 'x' }); app.net.mode = 'offline';
    await app.run("saveRow('A1')").catch(() => {});
    return !app.shown('reconnectBanner') && app.el('toast').textContent.includes('Failed to fetch') && app.edits().A1.title === 'x';
  },
  'Expired session stops Save All, then reconnect restores the edits': async () => {
    const app = await openChannel();
    app.edit('A1', { title: 'x' }); app.edit('B2', { tags: 'one, two' }); app.net.mode = '401';
    await app.click('btnSaveAll');
    const stopped = app.net.puts.length === 1 && app.shown('reconnectBanner') && !app.storage.has('yt_editor_token');
    app.click('btnReconnect');
    const left = app.href().endsWith('/auth/login') && !app.warnsOnLeave();
    app.storage.set('yt_editor_token', 'fresh');
    const back = await startApp({ storage: app.storage });
    return stopped && left && back.edits().A1.title === 'x' && back.edits().B2.tags === 'one, two' && back.run('currentChannelId') === 'ch2' && !back.storage.has('yt_editor_pending_edits');
  },
  'Sign-in errors are plain sentences and never echo unknown text': async () => {
    const show = async code => (await startApp({ search: `?auth_error=${encodeURIComponent(code)}` })).el('authError').textContent;
    return (await show('access_denied')).startsWith('Sign-in was cancelled') && (await show('<b>call me</b>')) === (await show('constructor'));
  },
  'CSV preview escapes file content and skips blank lines': async () => {
    const app = await openChannel();
    app.run("parseAndPreviewCSV('Video ID,Title\\n\\n,,\\n<img src=x>,<b>t</b>\\nB2,New\\n')");
    const html = app.el('importTableBody').innerHTML;
    return !html.includes('<img') && !html.includes('<b>') && app.el('importSummary').innerHTML.includes('2 rows in file');
  }
};

(async () => {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    let ok = false, detail = '';
    try { ok = await test(); } catch (e) { detail = `: ${e.message}`; }
    if (!ok) failed++;
    console.log(`  ${ok ? '✅' : '❌'} ${name}${detail}`);
  }
  const total = Object.keys(tests).length;
  console.log(`BEHAVIOUR  ${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
