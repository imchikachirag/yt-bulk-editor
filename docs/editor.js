// ============================================================
// YouTube Bulk Editor  -  Frontend Logic
// github.com/imchikachirag/youtube-bulk-editor
//
// Copyright (c) 2026 Chirag Mehta
// https://chiragmehta.info | @imchikachirag
//
// MIT License  -  free to use, modify, and distribute
//
// PRIVACY NOTE: This file makes all YouTube API calls directly
// from the browser to YouTube. The backend server (Google Cloud
// Run) is only used for the OAuth login handshake and is never
// involved in any video data operations.
// ============================================================

'use strict';

// ── Config ───────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
const APP_VERSION = '2.3.6';
const BACKEND_URL = window.YT_EDITOR_CONFIG?.backendUrl || 'https://youtube-bulk-editor-api-48045104741.asia-south1.run.app';
const YT_BASE     = 'https://www.googleapis.com/youtube/v3';
const TAGS_MAX    = 500; // YouTube's limit for all tags on a video combined

// sessionStorage key that holds unsaved edits only while the user is away
// on Google's sign-in page during a reconnect. Removed as soon as they return.
const PENDING_EDITS_KEY = 'yt_editor_pending_edits';

// sessionStorage key that stops an outdated page from reloading more than once
const PAGE_RELOAD_KEY = 'yt_editor_page_reload';

// ── Strings ──────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
// User-facing text lives here so wording can be reviewed in one place.
// Values are plain text: render them with textContent, or through esc() inside
// a row template. Never put them in innerHTML directly.
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const STRINGS = {
  // Loading screen
  loadingChannels: 'Fetching your YouTube channels...',
  loadingVideos:   'Loading your videos...',
  loadingCount: n => `${n} videos loaded...`,
  refreshing:      'Refreshing...',
  videosLoaded: n => `Loaded ${n} videos`,

  // Account and YouTube errors
  notSignedIn:     'Not signed in',
  signInAgain:     'Session expired. Please sign in again.',
  disconnected:    'Disconnected. Token revoked at Google.',
  noChannels:      'No YouTube channels found for this account.',
  noUploads:       'Could not find uploads playlist for this channel.',
  quotaExceeded:   'Daily YouTube API quota exceeded. Resets at 12:30 PM IST tomorrow.',
  unknownError:    'Unknown error',

  // Video table
  titlePlaceholder: 'Video title...',
  descPlaceholder:  'Video description...',
  tagsPlaceholder:  'tag1, tag2, tag3...',
  tagsHint:         'Comma separated',
  editHint:         'Click any field to edit',
  openOnYouTube:    'Open on YouTube',
  saveButton:       'Save',
  revertButton:     'Revert',
  original:  value => `Original: ${value}`,
  charCount: (len, max) => `${len} / ${max}`,
  showing: (start, end, total) => `Showing ${start} to ${end} of ${plural(total, 'video')}`,
  noMatches:        'No videos match your filters',
  videoCount: (shown, total, edited) => `${shown} of ${total} videos${edited ? ` · ${edited} edited` : ''}`,

  // Row status badges
  statusEdited: 'Edited',
  statusSaving: 'Saving...',
  statusSaved:  'Saved',
  statusError:  'Error',

  // Field validation (shown under the field and in a toast)
  titleEmpty:       'Title cannot be empty.',
  titleBrackets:    'Title contains < or > which YouTube does not allow.',
  descBrackets:     'Description contains < or > which YouTube does not allow.',
  tagsTooLong: len => `Tags are ${len} characters in total. YouTube allows up to ${TAGS_MAX}.`,

  // Save results
  saved:               'Saved!',
  saveFailed:     msg => `Save failed: ${msg}`,
  saveAllNone:         'No changes to save',
  saveAllProgress: (n, total) => `Saving ${n} of ${total}...`,
  saveAllDone:      n => `${plural(n, 'video')} saved successfully!`,
  saveAllFailed:    n => `All ${n} saves failed. Check your connection or quota.`,
  saveAllPartial:  (done, failed) => `${done} saved, ${failed} failed. Check the red rows.`,
  saveAllInvalid:  (done, invalid) => `${done} saved, ${invalid} not sent. Fix the notes on the red rows.`,
  saveAllExpired:   n => `${n} saved. Reconnect to save the rest.`,

  // Asked before an action that would drop unsaved edits
  discardRefresh: n => `Unsaved changes on ${plural(n, 'video')} will be lost if you refresh. Continue?`,
  discardSwitch:  n => `Unsaved changes on ${plural(n, 'video')} will be lost if you switch channel. Continue?`,
  discardSignOut: n => `Unsaved changes on ${plural(n, 'video')} will be lost if you disconnect. Continue?`,

  // Expired or revoked session
  sessionExpired:   'Your YouTube session has expired. Sign in again to keep saving. Your edits will be kept.',
  reconnectButton:  'Reconnect',
  editsRestored: n => `Reconnected. ${plural(n, 'edited video')} restored, ready to save.`,

  // Sign-in errors, keyed by what arrives in ?auth_error=. Google sends short
  // codes, our backend sends the full sentences. Anything else gets the default.
  authErrors: {
    access_denied:           'Sign-in was cancelled or permission was denied. Please try again.',
    admin_policy_enforced:   'Your Google Workspace administrator has blocked this app. Please try another account.',
    server_error:            'Google had a problem signing you in. Please try again.',
    temporarily_unavailable: 'Google sign-in is temporarily unavailable. Please try again in a few minutes.',
    'Invalid or expired login session. Please try again.': 'Your sign-in took too long or was interrupted. Please try again.'
  },
  authErrorDefault: 'Sign-in did not complete. Please try again.',

  // CSV export
  exportNone:       'No videos visible to export',
  exportAllDone:     n => `CSV downloaded (${n} videos)`,
  exportVisibleDone: n => `CSV downloaded (${n} visible videos)`,

  // CSV import
  importNoVideos:   'No videos loaded yet',
  importFailed:   msg => `Failed to read CSV: ${msg}`,
  importUnreadable: 'Could not read the file. Please try again.',
  importEmpty:      'CSV appears empty',
  importNoIdColumn: 'CSV missing "Video ID" column. Make sure the header row has a "Video ID" column.',
  importNoChanges: n => `No changes found in ${plural(n, 'row')}. The imported file matches your current data.`,
  importWillUpdate: 'will update',
  importUnchanged:  'no changes',
  importNotFound:   'not found in channel',
  importRows:     n => `${n} rows in file`,
  importBadges:     { ok: 'Will Update', skip: 'No Change', err: 'Not Found' },
  importRowMissing: 'Not in loaded channel',
  importRowSame:    'No changes',
  importFields:     { title: 'Title', description: 'Description', tags: 'Tags' },
  importNote:     n => `${plural(n, 'video')} will be marked as edited. Review each row before saving.`,
  importNothing:    'Nothing to import.',
  importApplied:  n => `${n} video${n > 1 ? 's' : ''} loaded  -  review edits and save`,

  // Feedback form
  feedbackEmpty:    'Please write your feedback before sending.',
  feedbackOpening:  'Opening your email client...'
};

// ── Dark Theme ───────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
(function initTheme() {
  const saved = localStorage.getItem('yt_editor_theme');
  // If no saved preference, follow system preference
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  if (saved === 'dark' || (!saved && prefersDark)) {
    document.body.classList.add('dark');
  }
  updateThemeIcon();
})();

function updateThemeIcon() {
  const isDark = document.body.classList.contains('dark');
  const sun  = document.getElementById('iconSun');
  const moon = document.getElementById('iconMoon');
  if (sun)  sun.style.display  = isDark ? 'block' : 'none';
  if (moon) moon.style.display = isDark ? 'none'  : 'block';
}

document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('btnTheme');
  if (btn) {
    btn.addEventListener('click', () => {
      document.body.classList.toggle('dark');
      const isDark = document.body.classList.contains('dark');
      localStorage.setItem('yt_editor_theme', isDark ? 'dark' : 'light');
      updateThemeIcon();
    });
  }
});

// ── DOM refs ─────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
const $ = id => document.getElementById(id);
const screens = {
  signIn:  $('screenSignIn'),
  loading: $('screenLoading'),
  picker:  $('screenPicker'),
  editor:  $('screenEditor')
};

// Adds a listener if the element exists. A missing element disables that one
// control and is reported in the console, it must never stop the whole script.
function on(id, type, handler) {
  const el = $(id);
  if (el) el.addEventListener(type, handler);
  else console.warn(`Page element missing: ${id}`);
}

// ── Outdated page check ──────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/yt-bulk-editor
// A browser can still hold an older index.html, most often for the address
// Google sign-in returns to (/?auth=success), and pair it with this newer
// script. The page names its version in the script link, so a mismatch means
// the page is old. Reloading once fetches the current page, and the sign-in
// token in the URL hash survives a reload. Returns true if a reload started.
function reloadIfOutdated(scriptUrl) {
  try {
    if (!scriptUrl || new URL(scriptUrl).searchParams.get('v') === APP_VERSION) {
      sessionStorage.removeItem(PAGE_RELOAD_KEY);
      return false;
    }
    if (sessionStorage.getItem(PAGE_RELOAD_KEY)) return false; // tried already, carry on
    sessionStorage.setItem(PAGE_RELOAD_KEY, '1');
  } catch (_) {
    return false; // storage blocked: without the marker a reload could loop
  }
  window.location.reload();
  return true;
}
const isReloading = reloadIfOutdated(document.currentScript?.src);

// ── State ─────────────────────────────────────────────────────
// Everything shared is declared here, above all code that can use it, so an
// early call can never reach a variable that does not exist yet.
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
let accessToken  = null;
let allVideos    = [];
let filteredVids = [];
let editedVideos = {};
let savedRows    = new Set();
let currentPage  = 1;
let perPage      = 25;
let sortMode     = 'default';
let filterMode   = 'all';
let searchQuery  = '';
let isBulkSaving = false;       // true while Save All runs, also suppresses per-row toasts
let savingRows   = new Set();   // video ids with an update request in flight
let leavingForSignIn = false;   // true once edits are parked for a reconnect
let cachedChannels   = [];
let currentChannelId = null;    // tracks selected channel so refresh stays on the right one
let importParsed     = [];      // populated by parseAndPreviewCSV, consumed by btnConfirmImport
let toastTimer       = null;    // hides the current toast

// ── Screen switcher ───────────────────────────────────────────
function showScreen(name) {
  Object.keys(screens).forEach(k => screens[k].classList.add('hidden'));
  screens[name].classList.remove('hidden');
}
function setLoading(msg, count = '') {
  $('loadingMsg').textContent   = msg;
  $('loadingCount').textContent = count;
  showScreen('loading');
}

// ── Init  -  check URL hash for token from backend ─────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
// The token arrives in the URL hash (#token=...) after OAuth.
// Hash fragments are never sent to servers or written to logs.
// We read it once, store in sessionStorage, then clean the URL.
window.addEventListener('DOMContentLoaded', () => {
  if (isReloading) return; // leave the token in the URL for the fresh page
  initReconnectPrompt();

  // Set version badge from constant
  const vBadge = $('appVersionBadge');
  if (vBadge) {
    vBadge.textContent = `v${APP_VERSION}`;
    // href already set in HTML as changelog/?from=app
  }
  const vFooter = $('footerVersion');
  if (vFooter) vFooter.textContent = `v${APP_VERSION}`;
  const vFooterSignin = $('footerVersionSignin');
  if (vFooterSignin) vFooterSignin.textContent = `v${APP_VERSION}`;

  const params    = new URLSearchParams(window.location.search);
  const hashToken = new URLSearchParams(window.location.hash.slice(1)).get('token');
  const authError = params.get('auth_error');

  if (authError) {
    $('authError').textContent = authErrorMessage(authError);
    $('authError').classList.remove('hidden');
    // Clean URL
    history.replaceState(null, '', window.location.pathname);
    showScreen('signIn');
    return;
  }

  if (hashToken) {
    // Store token in sessionStorage  -  cleared when tab closes
    sessionStorage.setItem('yt_editor_token', decodeURIComponent(hashToken));
    // Clean URL so token is not visible or bookmarkable
    history.replaceState(null, '', window.location.pathname);
  }

  const stored = sessionStorage.getItem('yt_editor_token');
  if (stored) {
    accessToken = stored;
    loadChannels();
  } else {
    showScreen('signIn');
  }
});

// ── Sign in  -  redirect to backend OAuth endpoint ─────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
// Used by the landing page button and by the reconnect prompt. The redirect
// unloads this page, so unsaved edits are parked in sessionStorage first and
// put back by restorePendingEdits() after sign-in.
function startSignIn() {
  if (hasPendingChanges()) {
    try {
      sessionStorage.setItem(PENDING_EDITS_KEY, JSON.stringify({ channelId: currentChannelId, edits: editedVideos }));
      leavingForSignIn = true;
    } catch (_) {
      // Storage full or blocked: the leave warning stays on so nothing is lost silently
    }
  }
  window.location.href = `${BACKEND_URL}/auth/login`;
}
on('btnSignIn', 'click', startSignIn);

// Turns the ?auth_error= value into a readable sentence. Unknown values are
// never echoed back, so a crafted link cannot put its own text on the page.
function authErrorMessage(code) {
  return Object.hasOwn(STRINGS.authErrors, code) ? STRINGS.authErrors[code] : STRINGS.authErrorDefault;
}

// ── Unsaved changes ──────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function hasPendingChanges() {
  return Object.keys(editedVideos).length > 0;
}

// Asks before an in-app action drops unsaved edits. True means go ahead.
function confirmDiscard(question) {
  return !hasPendingChanges() || window.confirm(question(Object.keys(editedVideos).length));
}

// Native "leave site?" prompt while edits are unsaved. Browsers ignore custom text.
window.addEventListener('beforeunload', e => {
  if (leavingForSignIn || !hasPendingChanges()) return;
  e.preventDefault();
  e.returnValue = '';
});
// Coming back with the browser Back button can revive this page as it was
window.addEventListener('pageshow', () => { leavingForSignIn = false; });

// ── Reconnect after an expired session ───────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function initReconnectPrompt() {
  const msg = $('reconnectMsg'), btn = $('btnReconnect');
  if (msg) msg.textContent = STRINGS.sessionExpired;
  if (btn) btn.textContent = STRINGS.reconnectButton;
  on('btnReconnect', 'click', startSignIn);
}

// Shows or hides the prompt. Without the prompt element a toast says the same.
function showReconnectPrompt(show) {
  const banner = $('reconnectBanner');
  if (banner) banner.classList.toggle('hidden', !show);
  else if (show) showToast(STRINGS.sessionExpired, 'error');
}

function readPendingEdits() {
  try {
    return JSON.parse(sessionStorage.getItem(PENDING_EDITS_KEY));
  } catch (_) {
    return null;
  }
}

// Puts parked edits back once the same channel is loaded again.
// Returns how many videos were restored.
function restorePendingEdits(channelId) {
  const parked = readPendingEdits();
  if (!parked || parked.channelId !== channelId) return 0;
  sessionStorage.removeItem(PENDING_EDITS_KEY);
  allVideos.forEach(v => {
    if (parked.edits?.[v.id]) editedVideos[v.id] = parked.edits[v.id];
  });
  return Object.keys(editedVideos).length;
}

// ── Switch Channel ────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
on('btnSwitchChannel', 'click', () => {
  if (cachedChannels.length > 1) {
    if (!confirmDiscard(STRINGS.discardSwitch)) return;
    editedVideos = {}; // the picker has no way back to these edits
    renderChannelPicker(cachedChannels);
    showScreen('picker');
  }
});

// ── Sign out  -  revoke token at Google ────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
on('btnSignOut', 'click', async () => {
  if (!confirmDiscard(STRINGS.discardSignOut)) return;
  if (accessToken) {
    // Best-effort token revocation at Google
    try {
      await fetch(`https://oauth2.googleapis.com/revoke?token=${accessToken}`, { method: 'POST' });
    } catch (_) {}
  }
  sessionStorage.removeItem('yt_editor_token');
  sessionStorage.removeItem(PENDING_EDITS_KEY);
  showReconnectPrompt(false);
  accessToken  = null;
  allVideos    = [];
  editedVideos = {};
  savedRows    = new Set();
  $('channelBadge').classList.add('hidden');
  ['exportBtnGroup', 'btnImport', 'btnSaveAll', 'btnSignOut', 'btnSwitchChannel'].forEach(id => $(id).classList.add('hidden'));
  showScreen('signIn');
  showToast(STRINGS.disconnected, 'success');
});

// ── Authenticated YouTube API fetch ──────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
// All calls go directly from this browser to YouTube.
// The backend server is never involved in these requests.
function parseYTError(err) {
  // Strip any HTML tags from error messages (e.g. YouTube quota error contains <a> tags)
  const raw = (typeof err === 'string' ? err : err?.message || STRINGS.unknownError);
  const stripped = raw.replace(/<[^>]*>/g, '').trim();

  // Detect quota exceeded
  if (stripped.toLowerCase().includes('quota') || stripped.toLowerCase().includes('exceeded')) {
    return { msg: STRINGS.quotaExceeded, type: 'quota' };
  }
  return { msg: stripped, type: 'error' };
}

async function ytFetch(path) {
  const res = await fetch(`${YT_BASE}${path}`, {
    headers: { 'Authorization': `Bearer ${accessToken}` }
  });
  if (res.status === 401) {
    sessionStorage.removeItem('yt_editor_token');
    showToast(STRINGS.signInAgain, 'error');
    setTimeout(() => showScreen('signIn'), 1500);
    throw new Error('Unauthorised');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const raw = err.error?.message || `HTTP ${res.status}`;
    const { msg, type } = parseYTError(raw);
    if (type === 'quota') showToast(msg, 'warning');
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

async function ytUpdate(videoId, snippet) {
  const res = await fetch(`${YT_BASE}/videos?part=snippet`, {
    method:  'PUT',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type':  'application/json'
    },
    body: JSON.stringify({ id: videoId, snippet })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    // Expired or revoked token: drop it and let the caller offer a reconnect
    if (res.status === 401) {
      sessionStorage.removeItem('yt_editor_token');
      throw Object.assign(new Error(STRINGS.sessionExpired), { isAuthError: true });
    }
    const raw = err.error?.message || `HTTP ${res.status}`;
    const { msg, type } = parseYTError(raw);
    if (type === 'quota') showToast(msg, 'warning');
    throw new Error(msg);
  }
  return res.json();
}

// ── Load channels ─────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
async function loadChannels() {
  setLoading(STRINGS.loadingChannels);
  try {
    const data     = await ytFetch('/channels?part=snippet,contentDetails&mine=true&maxResults=50');
    const channels = data.items || [];
    cachedChannels = channels;
    if (!channels.length) {
      showToast(STRINGS.noChannels, 'error');
      showScreen('signIn');
      return;
    }
    // After a reconnect go straight back to the channel that has parked edits
    const resume = channels.find(c => c.id === readPendingEdits()?.channelId);
    if (resume || channels.length === 1) {
      await loadVideos(resume || channels[0]);
    } else {
      renderChannelPicker(channels);
      showScreen('picker');
    }
  } catch (e) {
    if (e.message !== 'Unauthorised') showToast(e.message, 'error');
    showScreen('signIn');
  }
}

// ── Channel picker ────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function renderChannelPicker(channels) {
  const list = $('channelList');
  list.innerHTML = '';
  channels.forEach(ch => {
    const thumb = ch.snippet?.thumbnails?.default?.url || '';
    const btn   = document.createElement('button');
    btn.className = 'channel-pick-btn';
    btn.innerHTML = `
      ${thumb ? `<img src="${thumb}" alt="">` : `<div class="ch-thumb-placeholder"></div>`}
      <div class="ch-info">
        <div class="ch-name">${esc(ch.snippet?.title || ch.id)}</div>
        <div class="ch-id">${esc(ch.id)}</div>
      </div>`;
    btn.addEventListener('click', () => loadVideos(ch));
    list.appendChild(btn);
  });
}

// ── Load all videos ───────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
async function loadVideos(channel) {
  currentChannelId = channel.id; // track so refresh stays on the selected channel
  setLoading(STRINGS.loadingVideos);
  try {
    const thumb = channel.snippet?.thumbnails?.default?.url || '';
    $('channelThumb').src = thumb;
    $('channelName').textContent = channel.snippet?.title || channel.id;
    $('channelBadge').classList.remove('hidden');

    const uploadPlaylist = channel.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadPlaylist) throw new Error(STRINGS.noUploads);

    allVideos = [];
    let pageToken = '';

    do {
      const ptParam = pageToken ? `&pageToken=${pageToken}` : '';
      const page    = await ytFetch(
        `/playlistItems?part=contentDetails&playlistId=${uploadPlaylist}&maxResults=50${ptParam}`
      );
      const ids = (page.items || []).map(i => i.contentDetails.videoId);

      for (let i = 0; i < ids.length; i += 50) {
        const chunk  = ids.slice(i, i + 50).join(',');
        const detail = await ytFetch(`/videos?part=snippet,status,statistics,contentDetails&id=${chunk}&maxResults=50`);
        allVideos.push(...(detail.items || []));
        $('loadingCount').textContent = STRINGS.loadingCount(allVideos.length);
      }
      pageToken = page.nextPageToken || '';
    } while (pageToken);

    editedVideos = {};
    savedRows    = new Set();
    currentPage  = 1;
    const restored = restorePendingEdits(channel.id);

    applyFiltersAndRender();
    showScreen('editor');
    showReconnectPrompt(false);
    $('exportBtnGroup').classList.remove('hidden');
    $('btnImport').classList.remove('hidden');
    $('btnSaveAll').classList.remove('hidden');
    $('btnSignOut').classList.remove('hidden');
    // Only show Switch Channel if user has more than one channel
    if (cachedChannels.length > 1) {
      $('btnSwitchChannel').classList.remove('hidden');
    }
    showToast(restored ? STRINGS.editsRestored(restored) : STRINGS.videosLoaded(allVideos.length), 'success');
  } catch (e) {
    if (e.message !== 'Unauthorised') showToast(e.message, 'error');
    showScreen('signIn');
  }
}

// ── Filter, sort, paginate, render ───────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function applyFiltersAndRender() {
  const q = searchQuery.toLowerCase();

  let vids = allVideos.filter(v => {
    const sn = v.snippet || {};
    if (filterMode === 'changed' && !editedVideos[v.id]) return false;
    if (filterMode === 'saved'   && !savedRows.has(v.id)) return false;
    if (q) {
      const title = (sn.title || '').toLowerCase();
      const desc  = (sn.description || '').toLowerCase();
      const tags  = (sn.tags || []).join(' ').toLowerCase();
      if (!title.includes(q) && !desc.includes(q) && !tags.includes(q)) return false;
    }
    return true;
  });

  if (sortMode === 'title-az') vids.sort((a,b) => (a.snippet?.title||'').localeCompare(b.snippet?.title||''));
  if (sortMode === 'title-za') vids.sort((a,b) => (b.snippet?.title||'').localeCompare(a.snippet?.title||''));
  if (sortMode === 'date-new') vids.sort((a,b) => new Date(b.snippet?.publishedAt||0) - new Date(a.snippet?.publishedAt||0));
  if (sortMode === 'date-old') vids.sort((a,b) => new Date(a.snippet?.publishedAt||0) - new Date(b.snippet?.publishedAt||0));

  filteredVids = vids;
  const totalPages = Math.max(1, Math.ceil(filteredVids.length / perPage));
  if (currentPage > totalPages) currentPage = totalPages;

  renderPage();
  requestAnimationFrame(() => setTimeout(autoResizeAll, 0));
  renderPagination();
  updateVideoCount();
}

// ── Render one page of rows ───────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function renderPage() {
  const tbody = $('videoTableBody');
  tbody.innerHTML = '';
  const start = (currentPage - 1) * perPage;
  const slice = filteredVids.slice(start, start + perPage);

  slice.forEach((v, localIdx) => {
    const globalIdx = start + localIdx + 1;
    const id        = v.id;
    const sn        = v.snippet || {};
    const thumb     = sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url || '';
    const tags      = (sn.tags || []).join(', ');
    const isChanged = !!editedVideos[id];
    const isSaved   = savedRows.has(id);
    const ytUrl     = `https://www.youtube.com/watch?v=${id}`;
    const rowClass  = 'video-row' + (isChanged ? ' changed' : '') + (isSaved && !isChanged ? ' saved' : '');
    const statusHtml = isChanged
      ? `<span class="status-changed">${esc(STRINGS.statusEdited)}</span>`
      : (isSaved ? `<span class="status-saved">${esc(STRINGS.statusSaved)}</span>` : '');

    const tr = document.createElement('tr');
    tr.className   = rowClass;
    tr.dataset.vid = id;
    tr.innerHTML   = `
      <td class="row-num">${globalIdx}</td>
      <td class="thumb-wrap">
        ${thumb
          ? `<a href="${ytUrl}" target="_blank" rel="noopener noreferrer" title="${esc(STRINGS.openOnYouTube)}"><img src="${thumb}" alt="" loading="lazy"></a>`
          : `<div class="thumb-placeholder"></div>`}
      </td>
      <td><div class="field-wrap" data-field="title">
        <div class="field-original"></div>
        <textarea class="editable title-field" data-vid="${id}" data-field="title" maxlength="100" placeholder="${esc(STRINGS.titlePlaceholder)}">${esc(editedVideos[id]?.title ?? sn.title ?? '')}</textarea>
        <span class="char-count" data-max="100"></span>
      </div></td>
      <td><div class="field-wrap" data-field="description">
        <div class="field-original"></div>
        <textarea class="editable desc-field" data-vid="${id}" data-field="description" maxlength="5000" placeholder="${esc(STRINGS.descPlaceholder)}">${esc(editedVideos[id]?.description ?? sn.description ?? '')}</textarea>
        <span class="char-count" data-max="5000"></span>
      </div></td>
      <td><div class="field-wrap" data-field="tags">
        <div class="field-original"></div>
        <textarea class="editable tags-field" data-vid="${id}" data-field="tags" maxlength="${TAGS_MAX}" placeholder="${esc(STRINGS.tagsPlaceholder)}">${esc(editedVideos[id]?.tags ?? tags)}</textarea>
        <div class="tags-meta">
          <span class="tags-hint">${esc(STRINGS.tagsHint)}</span>
          <span class="char-count" data-max="${TAGS_MAX}"></span>
        </div>
      </div></td>
      <td><span class="row-status" data-vid="${id}">${statusHtml}</span></td>
      <td><div class="action-col">
        <div class="edit-hint" title="${esc(STRINGS.editHint)}">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </div>
        <button class="btn-save-row" data-vid="${id}">${esc(STRINGS.saveButton)}</button>
        <button class="btn-revert-row" data-vid="${id}">${esc(STRINGS.revertButton)}</button>
      </div></td>`;
    tbody.appendChild(tr);

    // Restore yellow highlight for already-edited rows
    if (isChanged) {
      ['title','description','tags'].forEach(field => {
        const el   = tr.querySelector(`textarea[data-field="${field}"]`);
        const wrap = el?.closest('.field-wrap');
        if (!el || !wrap) return;
        const origVal = field === 'tags' ? (sn.tags||[]).join(', ') : (sn[field]||'');
        if (el.value !== origVal) {
          wrap.classList.add('changed');
          el.classList.add('is-changed');
          const origEl = wrap.querySelector('.field-original');
          if (origEl) origEl.textContent = STRINGS.original(origVal);
        }
      });
      // Rows edited off screen or by CSV import get their notes when shown
      showFieldProblems(tr, findFieldProblems(buildSnippet(v), editedVideos[id]));
    }

    tr.querySelectorAll('.editable').forEach(el => {
      el.addEventListener('input', onFieldInput);
      if (el.classList.contains('title-field')) el.addEventListener('input', autoResize);
      refreshCharCount(el);
    });
    // saveRow already reports its own errors, it only re-throws for Save All
    tr.querySelector('.btn-save-row').addEventListener('click', () => saveRow(id).catch(() => {}));
    tr.querySelector('.btn-revert-row').addEventListener('click', () => revertRow(id));
  });
  syncSaveButtons(); // a re-render during a save must not bring back live buttons
}

function esc(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function autoResize() {
  this.style.height = 'auto';
  this.style.height = this.scrollHeight + 'px';
}
function autoResizeAll() {
  document.querySelectorAll('.title-field').forEach(el => {
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  });
}

// ── Pagination ────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function renderPagination() {
  const total      = filteredVids.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const start      = Math.min((currentPage-1)*perPage+1, total);
  const end        = Math.min(currentPage*perPage, total);
  const infoText   = total > 0
    ? STRINGS.showing(start, end, total)
    : STRINGS.noMatches;

  ['paginationInfo','paginationInfoTop'].forEach(id => {
    const el = $(id);
    if (el) el.textContent = infoText;
  });

  ['paginationControls','paginationControlsTop'].forEach(containerId => {
    const container = $(containerId);
    if (!container) return;
    container.innerHTML = '';

    const addBtn = (label, page, disabled, active) => {
      const b = document.createElement('button');
      b.className = 'page-btn' + (active ? ' active' : '');
      b.disabled  = disabled;
      b.innerHTML = label;
      if (!disabled) b.addEventListener('click', () => {
        currentPage = page;
        renderPage();
        renderPagination();
        window.scrollTo(0, 0);
      });
      container.appendChild(b);
    };

    addBtn('&laquo;', 1, currentPage===1, false);
    addBtn('&lsaquo;', currentPage-1, currentPage===1, false);
    let ps = Math.max(1, currentPage-2);
    let pe = Math.min(totalPages, ps+4);
    if (pe-ps < 4) ps = Math.max(1, pe-4);
    for (let p = ps; p <= pe; p++) addBtn(p, p, false, p===currentPage);
    addBtn('&rsaquo;', currentPage+1, currentPage===totalPages, false);
    addBtn('&raquo;', totalPages, currentPage===totalPages, false);
  });
}

function updateVideoCount() {
  const changed = Object.keys(editedVideos).length;
  $('videoCount').textContent = STRINGS.videoCount(filteredVids.length, allVideos.length, changed);
}

// ── Field input handler ───────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function onFieldInput(e) {
  const el    = e.target;
  const vid   = el.dataset.vid;
  const field = el.dataset.field;
  const row   = el.closest('tr');
  const wrap  = el.closest('.field-wrap');
  const orig  = allVideos.find(v => v.id === vid);
  if (!orig) return;

  const origVal = field === 'tags'
    ? (orig.snippet?.tags||[]).join(', ')
    : (orig.snippet?.[field]||'');
  const newVal  = el.value;
  const changed = newVal !== origVal;

  if (!editedVideos[vid]) editedVideos[vid] = {};
  editedVideos[vid][field] = newVal;

  wrap.classList.toggle('changed', changed);
  el.classList.toggle('is-changed', changed);
  const origEl = wrap.querySelector('.field-original');
  if (origEl) origEl.textContent = changed ? STRINGS.original(origVal) : '';

  refreshCharCount(el);
  setFieldNote(wrap, ''); // validated again on the next save
  if (!row.querySelector('.field-wrap.invalid')) row.classList.remove('error');

  const anyChanged = ['title','description','tags'].some(f => {
    const fEl = row.querySelector(`[data-vid="${vid}"][data-field="${f}"]`);
    if (!fEl) return false;
    const ov = f === 'tags' ? (orig.snippet?.tags||[]).join(', ') : (orig.snippet?.[f]||'');
    return fEl.value !== ov;
  });

  row.classList.toggle('changed', anyChanged);
  if (!anyChanged) delete editedVideos[vid];

  const statusEl = row.querySelector(`.row-status[data-vid="${vid}"]`);
  if (statusEl) statusEl.innerHTML = anyChanged ? `<span class="status-changed">${esc(STRINGS.statusEdited)}</span>` : '';
  updateVideoCount();
}

function updateCharCount(el, len, max) {
  el.textContent = STRINGS.charCount(len, max);
  el.className   = 'char-count' + (len > max*0.9 ? (len >= max ? ' over' : ' warn') : '');
}

// Updates the counter under a field. Tags use YouTube's own way of counting.
function refreshCharCount(el) {
  const counter = el.closest('.field-wrap').querySelector('.char-count');
  const len     = el.dataset.field === 'tags' ? tagsLength(parseTags(el.value)) : el.value.length;
  updateCharCount(counter, len, parseInt(counter.dataset.max));
}

// ── Field validation ─────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
// Catches what YouTube would reject before a request is sent. YouTube still
// has the final say: its own errors are handled in saveRow.
function parseTags(text) {
  return text.split(',').map(t => t.trim()).filter(Boolean);
}

// YouTube counts the comma between tags, plus two quote marks around any tag
// that contains a space.
function tagsLength(tags) {
  const chars = tags.reduce((sum, t) => sum + t.length + (t.includes(' ') ? 2 : 0), 0);
  return chars + Math.max(0, tags.length - 1);
}

// Returns { fieldName: message } for each invalid field, empty when all is well.
// Tags are only checked if edited, so existing tags never block a title change.
function findFieldProblems(snippet, edits) {
  const problems = {};
  if (!(snippet.title || '').trim())            problems.title       = STRINGS.titleEmpty;
  else if (/[<>]/.test(snippet.title))          problems.title       = STRINGS.titleBrackets;
  if (/[<>]/.test(snippet.description || ''))   problems.description = STRINGS.descBrackets;
  const tagLen = tagsLength(snippet.tags);
  if (edits.tags !== undefined && tagLen > TAGS_MAX) problems.tags   = STRINGS.tagsTooLong(tagLen);
  return problems;
}

// Shows (or with an empty message clears) the note under one field
function setFieldNote(wrap, msg) {
  let note = wrap.querySelector('.field-note');
  if (!note && msg) {
    note = document.createElement('span');
    note.className = 'field-note';
    wrap.appendChild(note);
  }
  if (note) note.textContent = msg;
  wrap.classList.toggle('invalid', !!msg);
}

function showFieldProblems(row, problems) {
  row.querySelectorAll('.field-wrap').forEach(wrap => setFieldNote(wrap, problems[wrap.dataset.field] || ''));
  row.classList.toggle('error', Object.keys(problems).length > 0);
}

// ── Save row ──────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
const findRow = vid => document.querySelector(`tr[data-vid="${vid}"]`);

function setRowStatus(vid, className, text) {
  const cell = document.querySelector(`.row-status[data-vid="${vid}"]`);
  if (!cell) return;
  const badge = document.createElement('span');
  badge.className   = className;
  badge.textContent = text;
  cell.replaceChildren(badge);
}

// Single place that decides which save buttons are clickable
function syncSaveButtons() {
  $('btnSaveAll').disabled = isBulkSaving || savingRows.size > 0;
  document.querySelectorAll('.btn-save-row').forEach(btn => {
    btn.disabled = isBulkSaving || savingRows.has(btn.dataset.vid);
  });
}

// The snippet YouTube would receive: pending edits on top of the loaded values
function buildSnippet(video) {
  const edits = editedVideos[video.id] || {};
  const sn    = video.snippet;
  return {
    title:       edits.title       ?? sn.title,
    description: edits.description ?? sn.description,
    tags:        edits.tags !== undefined ? parseTags(edits.tags) : (sn.tags || []),
    categoryId:  sn.categoryId || '22',
    defaultLanguage: sn.defaultLanguage
  };
}

async function saveRow(vid) {
  const orig = allVideos.find(v => v.id === vid);
  if (!orig || savingRows.has(vid)) return;
  const newSnippet = buildSnippet(orig);

  // Invalid rows are flagged and never sent
  const problems = findFieldProblems(newSnippet, editedVideos[vid] || {});
  const messages = Object.values(problems);
  if (findRow(vid)) showFieldProblems(findRow(vid), problems);
  if (messages.length) {
    setRowStatus(vid, 'status-error', STRINGS.statusError);
    if (!isBulkSaving) showToast(messages[0], 'error');
    throw Object.assign(new Error(messages[0]), { isInvalid: true });
  }

  savingRows.add(vid);
  syncSaveButtons();
  setRowStatus(vid, 'status-saving', STRINGS.statusSaving);

  try {
    await ytUpdate(vid, newSnippet);
    orig.snippet = { ...orig.snippet, ...newSnippet };
    delete editedVideos[vid];
    savedRows.add(vid);

    const row = findRow(vid); // looked up again, the table may have re-rendered
    if (row) {
      row.classList.remove('changed','error');
      row.classList.add('saved');
      row.querySelectorAll('.editable').forEach(el => {
        el.classList.remove('is-changed');
        el.closest('.field-wrap').classList.remove('changed');
        const origEl = el.closest('.field-wrap').querySelector('.field-original');
        if (origEl) origEl.textContent = '';
      });
    }
    setRowStatus(vid, 'status-saved', STRINGS.statusSaved);
    updateVideoCount();
    if (!isBulkSaving) showToast(STRINGS.saved, 'success');
  } catch (e) {
    findRow(vid)?.classList.add('error');
    setRowStatus(vid, 'status-error', STRINGS.statusError);
    if (e.isAuthError) showReconnectPrompt(true);
    else if (!isBulkSaving) showToast(STRINGS.saveFailed(e.message), 'error');
    throw e; // re-throw so Save All can count it
  } finally {
    savingRows.delete(vid);
    syncSaveButtons();
  }
}

// ── Revert row ────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function revertRow(vid) {
  const orig = allVideos.find(v => v.id === vid);
  if (!orig) return;
  const row  = document.querySelector(`tr[data-vid="${vid}"]`);
  const sn   = orig.snippet;

  if (row) {
    const tf  = row.querySelector(`textarea[data-field="title"]`);
    const df  = row.querySelector(`textarea[data-field="description"]`);
    const tgf = row.querySelector(`textarea[data-field="tags"]`);
    if (tf)  tf.value  = sn.title || '';
    if (df)  df.value  = sn.description || '';
    if (tgf) tgf.value = (sn.tags||[]).join(', ');
    row.querySelectorAll('.editable').forEach(el => {
      el.classList.remove('is-changed');
      el.closest('.field-wrap').classList.remove('changed');
      const origEl = el.closest('.field-wrap').querySelector('.field-original');
      if (origEl) origEl.textContent = '';
      setFieldNote(el.closest('.field-wrap'), '');
      refreshCharCount(el);
    });
    row.classList.remove('changed','error');
    const statusEl = row.querySelector(`.row-status[data-vid="${vid}"]`);
    if (statusEl) statusEl.innerHTML = '';
  }
  delete editedVideos[vid];
  updateVideoCount();
}

// ── Save all ──────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
on('btnSaveAll', 'click', async () => {
  const ids = Object.keys(editedVideos);
  if (!ids.length) { showToast(STRINGS.saveAllNone, 'error'); return; }
  const bar = $('saveBar'), msg = $('saveBarMsg'), prog = $('saveProgress');
  bar.classList.remove('hidden');
  isBulkSaving = true;
  syncSaveButtons();
  // failed = rejected by YouTube or the network, invalid = never sent
  let done = 0, failed = 0, invalid = 0, sessionExpired = false;
  try {
    for (const [i, id] of ids.entries()) {
      if (!editedVideos[id]) continue; // reverted while the batch was running
      msg.textContent = STRINGS.saveAllProgress(i + 1, ids.length);
      prog.innerHTML  = `<div class="save-progress-inner" style="width:${Math.round(i/ids.length*100)}%"></div>`;
      try {
        await saveRow(id);
        done++;
      } catch(e) {
        if (e.isAuthError) { sessionExpired = true; break; } // the rest would fail the same way
        if (e.isInvalid) invalid++;
        else failed++;
      }
      await new Promise(r => setTimeout(r, 80)); // small delay so progress is visible
    }
    prog.innerHTML = `<div class="save-progress-inner" style="width:100%"></div>`;
  } finally {
    isBulkSaving = false;
    syncSaveButtons();
  }

  // Show clear summary
  const allSaved = !sessionExpired && !failed && !invalid;
  let summary;
  if (sessionExpired)         summary = STRINGS.saveAllExpired(done);
  else if (allSaved)          summary = STRINGS.saveAllDone(done);
  else if (!failed)           summary = STRINGS.saveAllInvalid(done, invalid);
  else if (!done && !invalid) summary = STRINGS.saveAllFailed(failed);
  else                        summary = STRINGS.saveAllPartial(done, failed + invalid);
  msg.textContent = summary;
  // The reconnect prompt already covers an expired session, so no toast on top
  if (!sessionExpired) showToast(summary, allSaved ? 'success' : 'warning');
  setTimeout(() => bar.classList.add('hidden'), allSaved ? 3500 : 6000);
});

// ── Toolbar events ────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
on('searchInput', 'input', e => { searchQuery = e.target.value; currentPage = 1; applyFiltersAndRender(); });
on('sortSelect', 'change', e => { sortMode = e.target.value; currentPage = 1; applyFiltersAndRender(); });
on('filterSelect', 'change', e => { filterMode = e.target.value; currentPage = 1; applyFiltersAndRender(); });

// Sync both per-page selects
on('perPageSelect', 'change', e => {
  perPage = parseInt(e.target.value);
  if ($('perPageSelectTop')) $('perPageSelectTop').value = e.target.value;
  currentPage = 1;
  applyFiltersAndRender();
});
const topPP = $('perPageSelectTop');
if (topPP) topPP.addEventListener('change', e => {
  perPage = parseInt(e.target.value);
  $('perPageSelect').value = e.target.value;
  currentPage = 1;
  applyFiltersAndRender();
});

// ── Refresh ───────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
on('btnRefresh', 'click', async () => {
  if (!accessToken) { showToast(STRINGS.notSignedIn, 'error'); return; }
  if (!confirmDiscard(STRINGS.discardRefresh)) return;
  // Edits are cleared by loadVideos once fresh data arrives, so a failed refresh keeps them
  // Reset filter to All so table doesn't appear blank after refresh
  filterMode = 'all';
  const filterSel = $('filterSelect');
  if (filterSel) filterSel.value = 'all';
  currentPage = 1;
  setLoading(STRINGS.refreshing);
  try {
    const data     = await ytFetch('/channels?part=snippet,contentDetails&mine=true&maxResults=50');
    const channels = data.items || [];
    if (!channels.length) throw new Error(STRINGS.noChannels); // back to the editor, not stuck loading
    // Stay on the currently selected channel rather than always defaulting to the first
    await loadVideos(channels.find(c => c.id === currentChannelId) || channels[0]);
  } catch (e) {
    if (e.message === 'Unauthorised') return; // ytFetch already sends the user to sign in
    applyFiltersAndRender();
    showScreen('editor');
    showToast(e.message, 'error');
  }
});

// ── Export CSV ────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function buildCSV(videoList) {
  const headers = [
    'Video ID', 'Title', 'Description', 'Tags',
    'Privacy Status', 'Publish Status', 'Published At', 'Last Updated At',
    'Duration', 'Views', 'Likes', 'Comments',
    'Default Language', 'Category ID', 'Live Broadcast Content', 'URL'
  ];
  const rows = [headers];
  videoList.forEach(v => {
    const sn   = v.snippet        || {};
    const st   = v.status         || {};
    const cd   = v.contentDetails || {};
    const stat = v.statistics     || {};
    function parseDuration(iso) {
      if (!iso) return '';
      const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
      if (!m) return iso;
      const h = parseInt(m[1]||0), min = parseInt(m[2]||0), s = parseInt(m[3]||0);
      return [h && `${h}h`, min && `${min}m`, `${s}s`].filter(Boolean).join(' ');
    }
    function fmtDate(iso) {
      if (!iso) return '';
      return new Date(iso).toISOString().replace('T',' ').substring(0,19) + ' UTC';
    }
    rows.push([
      csvCell(v.id),
      csvCell(sn.title                      || ''),
      csvCell(sn.description                || ''),
      csvCell((sn.tags || []).join(', ')    || ''),
      csvCell(st.privacyStatus              || ''),
      csvCell(st.uploadStatus               || ''),
      csvCell(fmtDate(sn.publishedAt)       || ''),
      csvCell(fmtDate(cd.lastUpdated)        || ''),
      csvCell(parseDuration(cd.duration)    || ''),
      csvCell(stat.viewCount                || '0'),
      csvCell(stat.likeCount                || '0'),
      csvCell(stat.commentCount             || '0'),
      csvCell(sn.defaultLanguage            || ''),
      csvCell(sn.categoryId                 || ''),
      csvCell(sn.liveBroadcastContent       || ''),
      csvCell(`https://www.youtube.com/watch?v=${v.id}`)
    ]);
  });
  return rows.map(r => r.join(',')).join('\n');
}
function csvCell(val) { return `"${String(val).replace(/"/g,'""')}"`; }

function downloadCSV(csv, filename) {
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const a    = document.createElement('a');
  a.href     = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

// Export All: always downloads complete channel backup
on('btnDownload', 'click', () => {
  if (!allVideos.length) return;
  downloadCSV(buildCSV(allVideos), `youtube-videos-${new Date().toISOString().split('T')[0]}.csv`);
  showToast(STRINGS.exportAllDone(allVideos.length), 'success');
});

// Dropdown toggle
on('btnExportDropdown', 'click', e => {
  e.stopPropagation();
  $('exportDropdownMenu').classList.toggle('hidden');
});

// Close dropdown when clicking anywhere else
document.addEventListener('click', () => {
  const menu = $('exportDropdownMenu');
  if (menu) menu.classList.add('hidden');
});

// Export Visible: downloads only the currently filtered/searched rows
on('btnExportVisible', 'click', () => {
  $('exportDropdownMenu').classList.add('hidden');
  if (!filteredVids.length) { showToast(STRINGS.exportNone, 'error'); return; }
  const isFiltered = filteredVids.length < allVideos.length;
  const suffix     = isFiltered ? '-filtered' : '';
  downloadCSV(buildCSV(filteredVids), `youtube-videos${suffix}-${new Date().toISOString().split('T')[0]}.csv`);
  const message = isFiltered ? STRINGS.exportVisibleDone : STRINGS.exportAllDone;
  showToast(message(filteredVids.length), 'success');
});

// ── Import CSV ────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
// Accepts the same CSV format as Export CSV.
// Parses the file, matches video IDs against currently loaded videos,
// shows a preview modal, then loads changes into the editor on confirm.

on('btnImport', 'click', () => {
  if (!allVideos.length) { showToast(STRINGS.importNoVideos, 'error'); return; }
  $('csvFileInput').value = '';
  $('csvFileInput').click();
});

on('csvFileInput', 'change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      parseAndPreviewCSV(ev.target.result);
    } catch (err) {
      showToast(STRINGS.importFailed(err.message), 'error');
    }
  };
  reader.onerror = () => showToast(STRINGS.importUnreadable, 'error');
  reader.readAsText(file, 'UTF-8');
});

function parseAndPreviewCSV(raw) {
  // Strip BOM if present
  const text = raw.replace(/^\uFEFF/, '');

  // Parse entire CSV respecting quoted fields that span multiple lines
  function parseCSV(str) {
    const rows = [];
    let cur = [], field = '', inQuote = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '"') {
        if (inQuote && str[i+1] === '"') { field += '"'; i++; }
        else inQuote = !inQuote;
      } else if (ch === ',' && !inQuote) {
        cur.push(field); field = '';
      } else if ((ch === '\n' || (ch === '\r' && str[i+1] === '\n')) && !inQuote) {
        if (ch === '\r') i++; // skip \n after \r
        cur.push(field); field = '';
        if (cur.some(c => c.trim() !== '')) rows.push(cur); // skip blank lines
        cur = [];
      } else {
        field += ch;
      }
    }
    // Last field/row
    if (field || cur.length) { cur.push(field); if (cur.some(c => c.trim() !== '')) rows.push(cur); }
    return rows;
  }

  const allRows = parseCSV(text);
  if (allRows.length < 2) { showToast(STRINGS.importEmpty, 'error'); return; }

  // Strip any surrounding quotes from headers (Excel sometimes adds them) and normalise
  const headers = allRows[0].map(h => h.trim().replace(/^["']|["']$/g, '').toLowerCase());
  const idCol    = headers.indexOf('video id');
  const titleCol = headers.indexOf('title');
  const descCol  = headers.indexOf('description');
  const tagsCol  = headers.indexOf('tags');

  if (idCol === -1) {
    showToast(STRINGS.importNoIdColumn, 'error');
    return;
  }

  // Build lookup of currently loaded videos
  const loadedMap = {};
  allVideos.forEach(v => { loadedMap[v.id] = v; });

  importParsed = [];
  const tableRows = [];
  let countOk = 0, countSkip = 0, countErr = 0;

  for (let i = 1; i < allRows.length; i++) {
    const cols  = allRows[i];
    // Strip surrounding quotes from video ID (Excel can add extra quoting)
    const vid   = (cols[idCol] || '').trim().replace(/^["']|["']$/g, '');
    if (!vid) continue;

    const csvTitle = titleCol > -1 ? (cols[titleCol] || '').trim() || null : null;
    const csvDesc  = descCol  > -1 ? (cols[descCol]  || '').trim() || null : null;
    const csvTags  = tagsCol  > -1 ? (cols[tagsCol]  || '').trim() || null : null;

    const existing = loadedMap[vid];

    if (!existing) {
      countErr++;
      tableRows.push({ vid, status: 'err', title: csvTitle || vid, changes: STRINGS.importRowMissing });
      continue;
    }

    const sn = existing.snippet || {};
    const changes = [];
    // Trim both sides for comparison so trailing whitespace/newlines from YouTube
    // or from the CSV editor don't produce false "change detected" results
    const memTitle = (sn.title       || '').trim();
    const memDesc  = (sn.description || '').trim();
    const memTags  = (sn.tags        || []).join(', ').trim();
    if (csvTitle !== null && csvTitle !== memTitle)   changes.push('title');
    if (csvDesc  !== null && csvDesc  !== memDesc)    changes.push('description');
    if (csvTags  !== null && csvTags  !== memTags)    changes.push('tags');

    if (!changes.length) {
      countSkip++;
      tableRows.push({ vid, status: 'skip', title: sn.title || vid, changes: STRINGS.importRowSame });
      continue;
    }

    countOk++;
    importParsed.push({ vid, csvTitle, csvDesc, csvTags, changes });
    tableRows.push({ vid, status: 'ok', title: sn.title || vid, changes: changes.map(field => STRINGS.importFields[field]).join(', ') });
  }

  // Render summary
  $('importSummary').innerHTML = `
    <span><span class="ok">${countOk}</span> ${esc(STRINGS.importWillUpdate)}</span>
    <span><span class="warn">${countSkip}</span> ${esc(STRINGS.importUnchanged)}</span>
    <span><span class="err">${countErr}</span> ${esc(STRINGS.importNotFound)}</span>
    <span style="color:var(--text3)">${esc(STRINGS.importRows(allRows.length - 1))}</span>`;

  // Render table
  const tbody = $('importTableBody');
  tbody.innerHTML = tableRows.map(r => `
    <tr class="row-${r.status}">
      <td><span class="import-badge ${r.status}">${esc(STRINGS.importBadges[r.status])}</span></td>
      <td style="font-family:monospace;font-size:11px">${esc(r.vid)}</td>
      <td style="font-size:12px">${esc(r.title.substring(0, 55))}${r.title.length > 55 ? '...' : ''}</td>
      <td style="font-size:12px;color:var(--text2)">${esc(r.changes)}</td>
    </tr>`).join('');

  $('importFooterNote').textContent = countOk
    ? STRINGS.importNote(countOk)
    : STRINGS.importNothing;

  $('btnConfirmImport').disabled = countOk === 0;

  if (countOk === 0 && countErr === 0) {
    // All rows matched exactly - no edits detected
    showToast(STRINGS.importNoChanges(allRows.length - 1), 'warning');
    return;
  }

  $('importModal').classList.remove('hidden');
}

on('btnCloseImport', 'click',  () => $('importModal').classList.add('hidden'));
on('btnCancelImport', 'click', () => $('importModal').classList.add('hidden'));

on('btnConfirmImport', 'click', () => {
  if (!importParsed.length) return;

  const applyTitle = $('importApplyTitle')?.checked !== false;
  const applyDesc  = $('importApplyDesc')?.checked  !== false;
  const applyTags  = $('importApplyTags')?.checked  !== false;

  let applied = 0;

  importParsed.forEach(({ vid, csvTitle, csvDesc, csvTags, changes }) => {
    const existing = allVideos.find(v => v.id === vid);
    if (!existing) return;

    if (!editedVideos[vid]) editedVideos[vid] = {};
    if (applyTitle && csvTitle !== null && changes.includes('title'))       editedVideos[vid].title       = csvTitle;
    if (applyDesc  && csvDesc  !== null && changes.includes('description')) editedVideos[vid].description = csvDesc;
    if (applyTags  && csvTags  !== null && changes.includes('tags'))        editedVideos[vid].tags        = csvTags;

    // Check if anything was actually applied
    if (Object.keys(editedVideos[vid]).length === 0) {
      delete editedVideos[vid];
      return;
    }

    // Update the rendered row if visible
    const row = document.querySelector(`tr[data-vid="${vid}"]`);
    if (row) {
      const tf  = row.querySelector(`textarea[data-field="title"]`);
      const df  = row.querySelector(`textarea[data-field="description"]`);
      const tgf = row.querySelector(`textarea[data-field="tags"]`);
      if (tf  && applyTitle && changes.includes('title'))       { tf.value  = csvTitle; tf.dispatchEvent(new Event('input')); }
      if (df  && applyDesc  && changes.includes('description')) { df.value  = csvDesc;  df.dispatchEvent(new Event('input')); }
      if (tgf && applyTags  && changes.includes('tags'))        { tgf.value = csvTags;  tgf.dispatchEvent(new Event('input')); }
    }
    applied++;
  });

  $('importModal').classList.add('hidden');

  // Switch filter to show only imported/changed rows
  filterMode = 'changed';
  const filterSel = $('filterSelect');
  if (filterSel) filterSel.value = 'changed';
  currentPage = 1;

  applyFiltersAndRender();
  showToast(STRINGS.importApplied(applied), 'success');
  importParsed = [];
});

// ── Feedback form ─────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
on('btnSendFeedback', 'click', () => {
  const name    = $('fbName')?.value.trim()    || 'Anonymous';
  const channel = $('fbChannel')?.value.trim() || '';
  const type    = $('fbType')?.value           || 'General Feedback';
  const rating  = $('fbRating')?.value         || '';
  const message = $('fbMessage')?.value.trim() || '';
  if (!message) { showToast(STRINGS.feedbackEmpty, 'error'); return; }
  const subject = encodeURIComponent(`[YouTube Bulk Editor] ${type} from ${name}`);
  const body    = encodeURIComponent(
    `Name: ${name}\nChannel: ${channel||'N/A'}\nType: ${type}\nRating: ${rating}\n\nFeedback:\n${message}`
  );
  window.open(`mailto:jain.chirag+youtubebulkeditor@gmail.com?subject=${subject}&body=${body}`);
  showToast(STRINGS.feedbackOpening, 'success');
});

// ── Toast ─────────────────────────────────────────────────────
// Copyright (c) 2026 Chirag Mehta  -  github.com/imchikachirag/youtube-bulk-editor
function showToast(msg, type = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className   = 'toast' + (type ? ` ${type}` : '');
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  // Quota/warning messages stay longer so user can read them
  // Error messages also stay longer (5s) so they are not missed
  const duration = (type === 'warning') ? 8000 : (type === 'error') ? 5000 : 3500;
  toastTimer = setTimeout(() => t.classList.add('hidden'), duration);
}
