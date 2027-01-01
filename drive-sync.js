/* World Ledger: opt-in, browser-only Google Drive synchronisation. */
'use strict';
(function (root) {
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const FILE_NAME = 'world-ledger.json';
  const FILE_QUERY = "trashed = false and appProperties has { key='worldLedger' and value='v1' }";
  const CONFIG_KEY = 'world-ledger-drive-config-v1';
  const RECOVERY_KEY = 'world-ledger-drive-recovery-v1';
  const BASE = 'https://www.googleapis.com/drive/v3';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  const FIELDS = 'id,name,modifiedTime,version,webViewLink';
  const clientPattern = /^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/;
  const decide = (local, cloud, baseline, seed) => {
    if (local === cloud) return 'equal';
    if (baseline) {
      if (local === baseline) return 'pull';
      if (cloud === baseline) return 'push';
      return 'conflict';
    }
    return local === seed ? 'pull' : 'conflict';
  };
  async function digest(data) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  }
  function readConfig(storage) {
    try { return JSON.parse(storage.getItem(CONFIG_KEY) || '{}') || {}; }
    catch { return {}; }
  }
  class DriveApi {
    constructor(token, fetcher = fetch) { this.token = token; this.fetcher = fetcher; }
    async request(url, init = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const res = await this.fetcher(url, { ...init, signal: controller.signal, headers: { Authorization: 'Bearer ' + this.token, ...(init.headers || {}) } });
        if (!res.ok) {
          const err = new Error('Google Drive returned HTTP ' + res.status);
          err.status = res.status;
          try { const data = await res.json(); if (data.error?.message) err.message += ': ' + data.error.message; } catch {}
          throw err;
        }
        return res;
      } finally { clearTimeout(timer); }
    }
    async list() {
      const files = [];
      let pageToken;
      do {
        const q = new URLSearchParams({ q: FILE_QUERY, spaces: 'drive', fields: 'nextPageToken,files(' + FIELDS + ')', pageSize: '100' });
        if (pageToken) q.set('pageToken', pageToken);
        const data = await (await this.request(BASE + '/files?' + q)).json();
        files.push(...(data.files || [])); pageToken = data.nextPageToken;
      } while (pageToken);
      return files;
    }
    async read(id) {
      const res = await this.request(BASE + '/files/' + encodeURIComponent(id) + '?alt=media');
      const json = await res.json();
      return { json, etag: res.headers.get('etag') };
    }
    async create(snapshot) {
      const boundary = 'world-ledger-' + globalThis.crypto.randomUUID();
      const metadata = { name: FILE_NAME, mimeType: 'application/json', appProperties: { worldLedger: 'v1' } };
      const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(snapshot) + '\r\n--' + boundary + '--\r\n';
      return (await this.request(UPLOAD + '/files?uploadType=multipart&fields=' + encodeURIComponent(FIELDS), { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body })).json();
    }
    async update(id, snapshot, etag) {
      const headers = { 'Content-Type': 'application/json; charset=UTF-8' };
      if (etag) headers['If-Match'] = etag;
      return (await this.request(UPLOAD + '/files/' + encodeURIComponent(id) + '?uploadType=media&fields=' + encodeURIComponent(FIELDS), { method: 'PATCH', headers, body: JSON.stringify(snapshot) })).json();
    }
  }

  // Pure helpers are exported for the repository's dependency-free Node tests.
  if (typeof module !== 'undefined' && module.exports) { module.exports = { decide, digest, DriveApi, clientPattern }; return; }
  if (typeof document === 'undefined') return;

  const storage = root.localStorage;
  let config = readConfig(storage);
  let api = null, expiresAt = 0, busy = false, queued = false, conflict = null, file = null, timer = null;
  let statusText = 'Disconnected. Your checklist remains saved on this device.';
  let statusKind = 'idle';
  let loginPending = false;
  let scriptRequested = false;
  const show = id => document.getElementById(id);
  const snapshot = () => ({ version: VERSION, projects: JSON.parse(JSON.stringify(projects)) });
  const canonical = data => ({ version: VERSION, projects: normalise(data) });
  const active = () => !!api && Date.now() < expiresAt;
  const editorOpen = () => show('editor')?.open;
  function cfgSave() { try { storage.setItem(CONFIG_KEY, JSON.stringify(config)); return true; } catch { return false; } }
  function state(text, kind = 'idle') {
    statusText = text; statusKind = kind; updateButton(); refreshDialog();
  }
  function updateButton() {
    const b = show('driveButton');
    if (!b) return;
    b.textContent = '☁ ' + (busy ? 'Syncing…' : conflict ? 'Sync conflict' : active() ? 'Drive connected' : 'Google Drive');
    b.style.color = conflict ? 'var(--amber)' : active() ? 'var(--green)' : '';
    b.title = statusText;
  }
  function refreshDialog() {
    const status = show('driveStatus');
    if (!status) return;
    status.textContent = statusText;
    status.style.color = statusKind === 'error' || statusKind === 'conflict' ? 'var(--amber)' : statusKind === 'ok' ? 'var(--green)' : 'var(--muted)';
    show('driveSyncNow').disabled = !active() || busy || !!conflict;
    show('driveConnect').disabled = busy || loginPending;
    show('driveDisconnect').disabled = busy || !api;
    show('driveClient').disabled = busy || loginPending || !!api;
    show('driveConflict').hidden = !conflict;
    show('driveUseCloud').disabled = busy;
    show('driveKeepLocal').disabled = busy;
    show('driveFile').hidden = !file?.id;
    const link = show('driveFileLink');
    if (file?.id) link.href = 'https://drive.google.com/open?id=' + encodeURIComponent(file.id);
    show('driveRecovery').hidden = !storage.getItem(RECOVERY_KEY);
    if (conflict) {
      show('driveConflictLocal').textContent = conflict.localCount + ' projects on this device';
      show('driveConflictCloud').textContent = conflict.cloudCount + ' projects in Drive';
    }
  }
  function close() { show('driveDialog').close(); }
  function open() {
    show('driveClient').value = config.clientId || '';
    refreshDialog();
    show('driveDialog').showModal();
    loadGis();
  }
  function loadGis() {
    if (root.google?.accounts?.oauth2 || scriptRequested) return;
    scriptRequested = true;
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onerror = () => { scriptRequested = false; state('Could not load Google sign-in. Check your connection or Firefox tracking protection and try again.', 'error'); };
    script.onload = () => { if (!active() && !busy && !loginPending) state('Google sign-in ready. Enter your OAuth client ID and connect.'); };
    document.head.append(script);
  }
  function authError(err) {
    loginPending = false;
    state('Google connection failed: ' + (err?.error_description || err?.type || err?.error || err?.message || 'unknown error'), 'error');
  }
  function connect() {
    const clientId = show('driveClient').value.trim();
    if (!clientPattern.test(clientId)) { state('Enter a valid Web application OAuth client ID ending in .apps.googleusercontent.com.', 'error'); return; }
    if (!root.google?.accounts?.oauth2) { loadGis(); state('Google sign-in is loading. Tap Connect again in a moment.'); return; }
    if (config.clientId !== clientId) {
      config = { clientId }; file = null; conflict = null; api = null;
    } else config.clientId = clientId;
    cfgSave();
    loginPending = true;
    state('Choose your Google account in the sign-in window.');
    try {
      const client = root.google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope: SCOPE,
        callback: response => {
          loginPending = false;
          if (response.error || !response.access_token || !root.google.accounts.oauth2.hasGrantedAllScopes(response, SCOPE)) { authError(response); return; }
          api = new DriveApi(response.access_token);
          expiresAt = Date.now() + Math.max(0, Number(response.expires_in || 3600) - 45) * 1000;
          file = null; conflict = null;
          void sync();
        },
        error_callback: authError
      });
      client.requestAccessToken({ prompt: 'select_account' });
    } catch (err) { authError(err); }
  }
  function disconnect() {
    api = null; expiresAt = 0; busy = false; conflict = null; file = null;
    clearTimeout(timer); timer = null; queued = false;
    state('Disconnected. Your local data and Drive file have been kept.');
  }
  function baseline(id) { return config.fileId === id ? config.hash || '' : ''; }
  function setBaseline(id, hash) {
    config.fileId = id; config.hash = hash; config.syncedAt = new Date().toISOString(); cfgSave();
  }
  function storeRecovery(data) {
    storage.setItem(RECOVERY_KEY, JSON.stringify(data));
  }
  function downloadRecovery() {
    const recovery = storage.getItem(RECOVERY_KEY);
    if (!recovery) return;
    const url = URL.createObjectURL(new Blob([recovery], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'world-ledger-before-conflict.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function findOrCreate(local, localHash) {
    const found = await api.list();
    if (found.length > 1) throw Error('More than one World Ledger sync file exists. Keep the correct world-ledger.json and move duplicate sync files to the bin in Drive, then reconnect.');
    if (found.length === 1) return found[0];
    // Never silently recreate a deleted or unavailable file that was previously synced.
    if (!root.confirm('No World Ledger sync file was found in this Google account. Create a new private world-ledger.json from your current device?')) {
      disconnect(); return null;
    }
    const made = await api.create(local);
    setBaseline(made.id, localHash);
    return made;
  }
  async function pull(remote, hash, startingLocalHash, preserve = false) {
    if (editorOpen() || await digest(snapshot()) !== startingLocalHash) { queued = true; return false; }
    if (preserve) storeRecovery(snapshot());
    // Persist before replacing in-memory data. Never silently discard local work on storage failure.
    storage.setItem(KEY, JSON.stringify(remote));
    projects = remote.projects;
    setBaseline(file.id, hash);
    render();
    return true;
  }
  function setConflict(localHash, cloudHash, local, remote) {
    conflict = { localHash, cloudHash, localCount: local.projects.length, cloudCount: remote.projects.length };
    state('Both copies contain changes, or this device has never synced. Choose which copy to keep. Nothing has been overwritten.', 'conflict');
  }
  async function sync(choice) {
    if (busy) { queued = true; return; }
    if (!active()) {
      if (api) { api = null; expiresAt = 0; state('Google session expired. Reconnect to sync pending changes.', 'error'); }
      return;
    }
    if (editorOpen()) { queued = true; return; }
    if (conflict && !choice) return;
    busy = true; queued = false; state('Checking Google Drive…');
    try {
      const local = canonical(snapshot()), localHash = await digest(local);
      if (!file) file = await findOrCreate(local, localHash);
      if (!file) return;
      const saved = await api.read(file.id);
      const remote = canonical(saved.json), cloudHash = await digest(remote);
      const base = baseline(file.id);
      let action = decide(localHash, cloudHash, base, await digest(canonical({ version: VERSION, projects: initial() })));
      if (choice) {
        if (!conflict || conflict.localHash !== localHash || conflict.cloudHash !== cloudHash) {
          setConflict(localHash, cloudHash, local, remote); return;
        }
        action = choice === 'cloud' ? 'pull' : 'push';
      }
      if (action === 'conflict') { setConflict(localHash, cloudHash, local, remote); return; }
      if (action === 'pull') {
        if (!await pull(remote, cloudHash, localHash, !!choice)) return;
      }
      if (action === 'push') {
        if (editorOpen() || await digest(snapshot()) !== localHash) { queued = true; return; }
        if (choice) storeRecovery(remote);
        // Re-read immediately before upload. Use ETag precondition when Drive provides one.
        const latest = await api.read(file.id);
        const latestRemote = canonical(latest.json), latestHash = await digest(latestRemote);
        if (latestHash !== cloudHash) { setConflict(localHash, latestHash, local, latestRemote); return; }
        await api.update(file.id, local, latest.etag);
        setBaseline(file.id, localHash);
        if (await digest(snapshot()) !== localHash) queued = true;
      }
      if (action === 'equal') setBaseline(file.id, localHash);
      conflict = null;
      state('Synced with Google Drive at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.', 'ok');
    } catch (err) {
      if (err.status === 401) { api = null; expiresAt = 0; state('Google session expired. Reconnect to sync pending changes.', 'error'); }
      else if (err.status === 412) { conflict = null; queued = true; state('Drive changed during the upload. Checking both copies again.', 'error'); }
      else state('Sync paused: ' + (err.message || 'Unable to reach Drive') + '. Your local data is unchanged.', 'error');
    } finally {
      busy = false; updateButton(); refreshDialog();
      if (queued && active() && !conflict && !editorOpen()) schedule();
    }
  }
  function schedule() {
    if (!active() || conflict) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void sync(); }, 1600);
  }
  function localChanged() {
    if (busy) queued = true;
    if (conflict) { conflict = null; state('Local copy changed. Checking both copies again.'); }
    schedule();
  }
  const dialog = document.createElement('dialog');
  dialog.id = 'driveDialog';
  dialog.setAttribute('aria-labelledby', 'driveTitle');
  dialog.innerHTML = '<div class="modal-head"><div><div class="eyebrow">Cloud storage</div><h2 id="driveTitle">Google Drive sync</h2></div><button class="subtle" id="driveClose" aria-label="Close">✕</button></div><div class="modal-body"><p class="hint">Use one private JSON file to keep your projects and shulker locations in sync across devices. Local storage and manual backups still work offline.</p><label>Google OAuth web client ID<input id="driveClient" autocomplete="off" spellcheck="false" placeholder="123…apps.googleusercontent.com"></label><p class="hint">Use the same client ID on every device. A client secret is never needed. <a href="https://github.com/adampaulsackfield/minecraft-world-tracker/blob/main/README.md#google-drive-sync" target="_blank" rel="noopener">Setup instructions</a></p><div class="secondary-links"><button id="driveConnect" class="primary">Connect Google Drive</button><button id="driveSyncNow">Sync now</button><button id="driveDisconnect" class="subtle">Disconnect</button></div><p id="driveStatus" class="hint" role="status" aria-live="polite" style="margin-top:15px"></p><p id="driveFile" hidden class="hint">Cloud file: <a id="driveFileLink" target="_blank" rel="noopener">world-ledger.json</a></p><div id="driveConflict" hidden class="box-edit"><h3>Choose which copy to keep</h3><p class="hint" id="driveConflictLocal"></p><p class="hint" id="driveConflictCloud"></p><p class="hint">A recovery backup of the copy being replaced is saved on this device. Export a manual backup as well if needed.</p><div class="secondary-links"><button id="driveUseCloud">Use Drive copy</button><button id="driveKeepLocal">Keep this device</button></div></div><button id="driveRecovery" hidden class="subtle">↓ Download conflict recovery backup</button><div class="hint">While connected, changes sync after a short delay and the app checks Drive periodically. Reconnect when Google sign-in expires or after reopening the app.</div></div><div class="modal-footer"><button class="primary" id="driveDone">Done</button></div>';
  document.body.append(dialog);
  show('driveClose').onclick = show('driveDone').onclick = close;
  show('driveConnect').onclick = connect;
  show('driveSyncNow').onclick = () => { void sync(); };
  show('driveDisconnect').onclick = disconnect;
  show('driveRecovery').onclick = downloadRecovery;
  show('driveUseCloud').onclick = () => { if (root.confirm('Replace the local checklist with the current Drive copy?')) void sync('cloud'); };
  show('driveKeepLocal').onclick = () => { if (root.confirm('Replace the Drive copy with this device’s checklist?')) void sync('local'); };
  document.addEventListener('click', e => { if (e.target.closest('[data-action="drive"]')) open(); });
  root.addEventListener('online', schedule);
  root.addEventListener('focus', () => { if (active() && !conflict && !editorOpen()) void sync(); });
  root.addEventListener('storage', e => { if (e.key === KEY && !editorOpen()) schedule(); });
  setInterval(() => { if (!document.hidden && active() && !conflict && !editorOpen()) void sync(); else if (api && !active()) { api = null; state('Google session expired. Reconnect to sync.', 'error'); } }, 30000);
  root.WorldDrive = { localChanged, updateButton };
  updateButton();
})(globalThis);
