/* Gem ERP :: modules/drive.js
   Google Drive file storage. Firebase has little free space, so photos, certificates, document scans and the logo can live in
   your Google Drive instead. The app keeps only a short reference ("@d:<file id>:img") in your data, so Firebase stays small.
   How it works
   - Connect once (Google asks permission for the "drive.file" scope: the app can only see files it creates). The connection lasts
     about an hour per device; reconnect when asked.
   - While connected, any big file saved in the app (stone photos, certificates, scans, logo) is moved to a folder called
     "Gem ERP Files" in the Drive of the person who is connected. The first save is moved within seconds.
   - Files are shared as "anyone with the link can view" so the whole team sees them without their own Drive access. The link
     is long and unguessable, but anyone who has it can open the file. Customer ID scans stay in Firebase unless you untick that.
   - Images show through Google's thumbnail address; PDFs open in Drive.
   Setup in Google Cloud (once): enable the "Google Drive API" for the Firebase project and add the scope drive.file to the
   OAuth consent screen. */
const Drive = (function () {
  /* the sign-in lives in the Firebase SDK itself; the sync module (cloud.js) keeps its variables private, so read it here */
  const FB = () => (window.firebase && window.firebase.apps && window.firebase.apps.length) ? window.firebase : null;
  const AU = () => { const f = FB(); try { return f ? f.auth() : null; } catch (x) { return null; } };
  const USER = () => { const a = AU(); return a && a.currentUser ? a.currentUser : null; };
  const DB = () => { const f = FB(); try { return f ? f.firestore() : null; } catch (x) { return null; } };
  const CID = () => (window.GEM_FIREBASE && window.GEM_FIREBASE.companyId) || 'main';
  const API = 'https://www.googleapis.com', SCOPE = 'https://www.googleapis.com/auth/drive.file', TK = 'gem_drive_tok', FK = 'gem_drive_folder';
  let tok = null, exp = 0, busy = false, last = '', timer = 0;
  try { const t = JSON.parse(sessionStorage.getItem(TK) || 'null'); if (t && t.exp > Date.now()) { tok = t.t; exp = t.exp; } } catch (x) { }
  const cfg = () => (typeof D !== 'undefined' && D.drive) || {};
  const on = () => !!cfg().on, live = () => !!tok && Date.now() < exp - 60000;
  const ME = () => ((window.Me && Me.email) || 'local').toLowerCase();
  const is = v => typeof v === 'string' && /^@d:[\w-]+(:\w+)?$/.test(v);
  const parse = v => { const m = /^@d:([\w-]+)(?::(\w+))?$/.exec(v || ''); return m ? { id: m[1], kind: m[2] || 'file' } : null; };
  const thumb = id => 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1600';
  const viewUrl = id => 'https://drive.google.com/file/d/' + id + '/view';
  const dlUrl = id => 'https://drive.google.com/uc?export=download&id=' + id;
  const url = v => { const p = parse(v); return p ? (p.kind === 'img' ? thumb(p.id) : viewUrl(p.id)) : v; };
  const setTok = (t, ms) => { tok = t; exp = Date.now() + (ms || 55 * 60000); try { sessionStorage.setItem(TK, JSON.stringify({ t, exp })); } catch (x) { } };

  /* Two ways to get a Drive token:
     1. Google Identity Services with your OAuth Web client ID (File Storage → Advanced). Works in the installed app and
        on phones, and reconnecting later needs only one tap.
     2. Without a client ID: Firebase re-authentication popup with the Drive scope.
     Either way the token is checked: Google lets people untick the Drive box on its consent screen, which gives a token
     that cannot touch Drive. That was the usual reason "Connect" seemed to work but nothing moved. */
  const GIS = 'https://accounts.google.com/gsi/client';
  let gisP = null;
  const loadGis = () => gisP || (gisP = new Promise((res, rej) => { if (window.google && google.accounts && google.accounts.oauth2) return res(); const s = document.createElement('script'); s.src = GIS; s.async = true; s.onload = () => res(); s.onerror = () => { gisP = null; rej(new Error('Could not load Google sign-in (accounts.google.com). Check the internet connection, or an ad blocker.')); }; document.head.appendChild(s); }));
  function viaGis(id, hint) {
    return loadGis().then(() => new Promise((res, rej) => {
      const c = google.accounts.oauth2.initTokenClient({ client_id: id, scope: SCOPE, include_granted_scopes: true, login_hint: hint || undefined, prompt: '',
        callback: r => { if (r && r.access_token) res({ t: r.access_token, ms: (+r.expires_in || 3600) * 1000 }); else rej(new Error(gerr(r && r.error, r && r.error_description))); },
        error_callback: r => rej(new Error(gerr(r && r.type, r && r.message))) });
      c.requestAccessToken();
    }));
  }
  function gerr(code, msg) {
    const m = { popup_closed: 'The Google window was closed before finishing.', popup_failed_to_open: 'The browser blocked the Google window. Allow pop-ups for this site and press Connect again.', access_denied: 'Access to Google Drive was not allowed.', invalid_client: 'The OAuth client ID is wrong. Copy the Web client ID again (see Advanced below).', redirect_uri_mismatch: 'This web address is not allowed for the OAuth client. Add it under Authorised JavaScript origins (see Advanced below).' };
    return m[code] || ('Google sign-in: ' + (msg || code || 'unknown error'));
  }
  function ferr(x) {
    const c = (x && x.code) || '';
    if (/popup-blocked/.test(c)) return 'The browser blocked the Google window. Allow pop-ups for this site and press Connect again. On a phone or in the installed app, add the OAuth client ID under Advanced below; it works more reliably there.';
    if (/popup-closed|cancelled-popup/.test(c)) return 'The Google window was closed before finishing. Press Connect again and choose your account.';
    if (/user-mismatch/.test(c)) return 'Choose the same Google account you are signed in to the app with (' + ((USER() || {}).email || '') + ').';
    if (/operation-not-supported|web-storage-unsupported/.test(c)) return 'This browser mode cannot open the Google window (private mode or an in-app browser). Open the app in Chrome or Safari, or add the OAuth client ID under Advanced below.';
    if (/unauthorized-domain/.test(c)) return 'This web address is not in Firebase → Authentication → Settings → Authorised domains. Add it there.';
    if (/network/.test(c)) return 'No connection to Google. Check the internet and try again.';
    return (x && x.message) || String(x);
  }
  /* is the token allowed to use Drive? */
  async function scopeOk(t) {
    try { const r = await fetch('https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=' + encodeURIComponent(t), { cache: 'no-store' }); if (!r.ok) return true; const j = await r.json(); return String(j.scope || '').split(' ').some(s => /\/auth\/drive(\.file)?$/.test(s)); } catch (x) { return true; }
  }
  async function connect() {
    if (!USER()) throw new Error('Google Drive needs Google sign-in. Open the app online and sign in first (it does not work in "this device only" mode).');
    const hint = USER().email, cid = (cfg().clientId || '').trim(); let got;
    if (cid) got = await viaGis(cid, hint);
    else {
      const p = new (FB().auth.GoogleAuthProvider)(); p.addScope(SCOPE); p.setCustomParameters({ login_hint: hint, prompt: 'consent' });
      let r; try { r = await USER().reauthenticateWithPopup(p); } catch (x) { throw new Error(ferr(x)); }
      const t = r && r.credential && r.credential.accessToken; if (!t) throw new Error('Google did not give access. Try again and allow access to Google Drive.');
      got = { t, ms: 55 * 60000 };
    }
    if (!(await scopeOk(got.t))) throw new Error('Google Drive access was not ticked. Press Connect again and, on the Google screen, TICK the box “See, edit, create and delete only the specific Google Drive files that you use with this app”.');
    setTok(got.t, Math.min(got.ms, 3600000) - 60000); last = ''; return got.t;
  }
  /* step-by-step test: shows exactly which part fails */
  async function test(onStep) {
    const st = (ok, t, fix) => onStep && onStep({ ok, t, fix: fix || '' });
    if (!USER()) { st(false, 'Signed in with Google', FB() ? 'The app is still connecting to Google. Wait until it shows Synced, then test again.' : 'Sign in with Google (not “this device only”).'); return false; }
    st(true, 'Signed in as ' + USER().email);
    if (!live()) { try { await connect(); } catch (x) { st(false, 'Connect to Google Drive', x.message); return false; } }
    st(true, 'Google gave a Drive token (valid about ' + Math.max(1, Math.round((exp - Date.now()) / 60000)) + ' min)');
    let fid; try { fid = await folder(); st(true, 'Folder “Gem ERP Files” found or created'); } catch (x) { st(false, 'Open the Drive folder', /has not been used|disabled|accessNotConfigured/i.test(x.message) ? 'The Google Drive API is not enabled for this project. Open console.cloud.google.com → APIs & Services → Library → Google Drive API → Enable, wait 2 minutes, then test again.' : /insufficient|scope|permission/i.test(x.message) ? 'The token has no Drive permission. Press Connect and tick the Drive box on the Google screen.' : x.message); return false; }
    let id; try { id = await upload(new Blob(['Gem ERP test ' + new Date().toISOString()], { type: 'text/plain' }), 'gem-erp-test.txt'); st(true, 'Test file uploaded and shared by link'); } catch (x) { st(false, 'Upload a test file', x.message); return false; }
    try { await api('/drive/v3/files/' + id, { method: 'DELETE' }); st(true, 'Test file removed'); } catch (x) { st(true, 'Test file left in the folder (could not delete: ' + x.message + ')'); }
    void fid; return true;
  }
  async function api(path, o) {
    if (!live()) throw new Error('Google Drive is not connected on this device.');
    o = o || {}; const r = await fetch(path.startsWith('http') ? path : API + path, { cache: 'no-store', ...o, headers: { Authorization: 'Bearer ' + tok, ...(o.headers || {}) } });
    if (r.status === 401) { tok = null; try { sessionStorage.removeItem(TK); } catch (x) { } throw new Error('Google Drive access expired. Press Connect again.'); }
    if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (x) { } throw new Error('Google Drive: ' + (m || r.status)); }
    return r.status === 204 ? null : r.json();
  }
  async function folder() {
    const key = FK + '_' + ME(); let id = ''; try { id = localStorage.getItem(key) || ''; } catch (x) { }
    if (id) { try { const f = await api('/drive/v3/files/' + id + '?fields=id,trashed'); if (f && !f.trashed) return id; } catch (x) { if (!/not found|404/i.test(x.message)) throw x; } }
    const q = encodeURIComponent("name='Gem ERP Files' and mimeType='application/vnd.google-apps.folder' and trashed=false"), f = await api('/drive/v3/files?q=' + q + '&fields=files(id)');
    id = f && f.files && f.files[0] ? f.files[0].id : (await api('/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Gem ERP Files', mimeType: 'application/vnd.google-apps.folder' }) })).id;
    try { localStorage.setItem(key, id); } catch (x) { } return id;
  }
  async function upload(blob, name) {
    const fid = await folder(), meta = JSON.stringify({ name, parents: [fid] }), b = 'gembound' + Date.now();
    const body = new Blob(['--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + b + '\r\nContent-Type: ' + (blob.type || 'application/octet-stream') + '\r\n\r\n', blob, '\r\n--' + b + '--']);
    const f = await api('/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
    await api('/drive/v3/files/' + f.id + '/permissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'reader', type: 'anyone' }) });
    return f.id;
  }
  const kindOf = mime => /^image\//.test(mime) ? 'img' : /pdf/.test(mime) ? 'pdf' : 'file';
  const extOf = mime => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[mime] || 'bin');

  /* find every big file inside the data */
  const MIN = 20000;
  function targets() {
    const out = [], seen = new Set(), keepId = cfg().keepId !== false;
    const walk = (o, key, depth, ctx) => {
      if (!o || typeof o !== 'object' || depth > 5 || seen.has(o)) return; seen.add(o);
      Object.keys(o).forEach(k => {
        if (k[0] === '_') return; const v = o[k];
        if (typeof v === 'string' && v.length > MIN && v.startsWith('data:')) { if (keepId && o.cat === 'Customer ID') return; out.push({ o, k, v, label: o.code || o.title || o.name || (ctx && (ctx.code || ctx.title || ctx.name)) || key || k }); }
        else if (v && typeof v === 'object') walk(v, k, depth + 1, Array.isArray(o) ? o[0] && o[0].code ? o[0] : ctx : o);
      });
    };
    walk(D, 'data', 0, null); return out;
  }
  const pending = () => { try { return targets().length; } catch (x) { return 0; } };
  async function sweep(force, onProg) {
    if (busy || !live() || (!on() && !force) || (typeof window !== 'undefined' && window.__ro)) return 0;
    busy = true; let n = 0;
    try {
      const L = targets(), done = new Map(); let i = 0;
      for (const t of L.slice(0, force ? 400 : 12)) {
        if (t.o[t.k] !== t.v) continue; i++;
        if (done.has(t.v)) { t.o[t.k] = done.get(t.v); n++; continue; }
        const m = /^data:([^;,]+)/.exec(t.v), mime = m ? m[1] : 'application/octet-stream', blob = await (await fetch(t.v)).blob();
        const id = await upload(blob, String(t.label).replace(/[^\w .-]+/g, '_').slice(0, 60) + '-' + Date.now().toString(36) + '.' + extOf(mime)), ref = '@d:' + id + ':' + kindOf(mime);
        t.o[t.k] = ref; done.set(t.v, ref); n++; if (onProg) onProg(i, L.length);
      }
      if (n) { if (typeof log == 'function') log('Moved ' + n + ' file(s) to Google Drive'); window.__driveSave = true; save(); window.__driveSave = false; }
      last = '';
    } catch (x) { last = x.message || String(x); } finally { busy = false; }
    if (n && pending() && live() && on()) schedule(1500);
    return n;
  }
  function schedule(ms) { clearTimeout(timer); if (on() && live()) timer = setTimeout(() => sweep(false), ms || 4000); }
  /* delete from Firebase the files that nothing refers to any more (after moving them to Drive) */
  async function freeFirebase() {
    const db = DB(), cid = CID(); if (!db || !USER()) throw new Error('Cloud storage is not active on this device.');
    const used = new Set(); GemStore.keys().forEach(k => { try { GemSync.refsIn(GemStore.json(k)).forEach(h => used.add(h)); } catch (x) { } });
    const idx = await db.collection(`companies/${cid}/mediaidx`).get(), dead = idx.docs.map(d => d.id).filter(h => !used.has(h)); let n = 0;
    for (const h of dead) { const ch = await db.collection(`companies/${cid}/media`).where('h', '==', h).get(); for (let s = 0; s < ch.docs.length; s += 400) { const b = db.batch(); ch.docs.slice(s, s + 400).forEach(d => b.delete(d.ref)); await b.commit(); } await db.doc(`companies/${cid}/mediaidx/${h}`).delete(); n++; }
    return n;
  }
  async function open(v) { const p = parse(v); if (p) window.open(p.kind === 'img' ? viewUrl(p.id) : viewUrl(p.id), '_blank'); }
  function download(v) { const p = parse(v); if (p) window.open(dlUrl(p.id), '_blank'); }

  /* show Drive images wherever the app writes <img src="@d:…"> */
  function fix(root) { (root || document).querySelectorAll('img[src^="@d:"]').forEach(i => { const p = parse(i.getAttribute('src')); if (p) { i.setAttribute('data-d', i.getAttribute('src')); i.referrerPolicy = 'no-referrer'; i.src = thumb(p.id); } }); }
  new MutationObserver(() => fix()).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  setInterval(() => { if (on() && live() && !busy && pending()) schedule(500); }, 60000);
  return { signedIn: () => !!USER(), is, parse, url, thumb, connect, test, upload, sweep, schedule, pending, freeFirebase, open, download, fix, live, on, targets, state: () => ({ live: live(), on: on(), err: last, busy, exp }), _setToken: t => setTok(t, 3600000) };
})();
window.Drive = Drive;

/* the app's own save: after any save, move new big files to Drive */
(function () {
  const _s = window.save; if (typeof _s !== 'function') return;
  window.save = function () { const r = _s.apply(this, arguments); if (!window.__driveSave) Drive.schedule(4000); return r; };
})();
/* open / download / catalogue understand Drive files */
(function () {
  if (typeof docOpen == 'function') { const o = docOpen; docOpen = function (id) { const d = (D.docs || []).find(x => x.id === id); return d && Drive.is(d.u) ? Drive.open(d.u) : o(id); }; }
  if (typeof docSave == 'function') { const o = docSave; docSave = function (id) { const d = (D.docs || []).find(x => x.id === id); return d && Drive.is(d.u) ? Drive.download(d.u) : o(id); }; }
  if (typeof openData == 'function') { const o = openData; openData = function (id, k) { const s = S(id), u = s && s[k]; return Drive.is(u) ? Drive.open(u) : o(id, k); }; }
})();

/* ---------------- File Storage page ---------------- */
pages.storage = function () {
  const st = Drive.state(), cfg = D.drive || {}, pend = Drive.pending(), all = JSON.stringify(D), nd = (all.match(/"@d:[\w-]+/g) || []).length, nf = (all.match(/"@f:[a-z0-9-]+/g) || []).length;
  let mb = 0; try { Drive.targets().forEach(t => mb += t.v.length); } catch (x) { }
  const local = !Drive.signedIn();
  return `<h1>File Storage</h1><div class="kp"><div class="k"><small>On Google Drive</small><b>${nd}</b></div><div class="k"><small>Waiting to move</small><b>${pend}</b></div><div class="k"><small>Still in Firebase</small><b>${nf}</b></div><div class="k"><small>Big files in this device’s data</small><b>${(mb * 0.75 / 1048576).toFixed(1)} MB</b></div></div>
  <div class="card"><h3>Google Drive</h3><p>${st.live ? '<b style="color:var(--g)">✔ Connected on this device</b> (for about an hour; reconnect when asked).' : local ? '<span class="m">Not available in “this device only” mode. Sign in with Google to use Drive.</span>' : '<b>Not connected on this device.</b>'}${st.err ? `<br><span class="bad">${e(st.err)}</span>` : ''}</p>
  <div class="bar"><button class="b1" onclick="driveConnect()">${st.live ? 'Reconnect' : 'Connect Google Drive'}</button><label><input type="checkbox" ${cfg.on ? 'checked' : ''} onchange="driveToggle(this.checked)"> Save new photos and files to Google Drive</label></div>
  <div class="bar"><label><input type="checkbox" ${cfg.keepId !== false ? 'checked' : ''} onchange="D.drive=D.drive||{};D.drive.keepId=this.checked;save();go()"> Keep Customer ID scans in Firebase (not shared by link)</label></div>
  <div class="bar"><button onclick="driveMoveNow()" ${st.live ? '' : 'disabled'}>Move existing files now (${pend})</button><button onclick="driveFree()">Free Firebase space</button></div>
  <div class="bar"><button onclick="driveTest()">Test the connection</button></div><div id="dtest"></div>
  <p class="m">Files go to a folder called “Gem ERP Files” in the Google Drive of whoever is connected. They are shared as “anyone with the link can view” so your team can see them. The app keeps only a short reference, so Firebase stays small. “Free Firebase space” deletes the old copies in Firebase that nothing uses any more: run it after the move finishes and every device has synced.</p></div>
  <div class="card"><h3>One-time setup in Google Cloud</h3><ol style="padding-left:20px;line-height:1.7"><li>Open console.cloud.google.com, choose the project of this app, then APIs &amp; Services → Library → enable <b>Google Drive API</b>.</li><li>APIs &amp; Services → OAuth consent screen → Data access → add the scope <b>…/auth/drive.file</b>. If the app is in testing mode, add your team’s emails as test users.</li><li>Come back here and press Connect. On the Google screen <b>tick the Drive box</b> (“See, edit, create and delete only the specific Google Drive files that you use with this app”). If it stays unticked, nothing can be saved.</li></ol></div>
  <div class="card"><h3>Advanced: OAuth Web client ID (recommended for phones and the installed app)</h3><p class="m">With this set, Connect uses Google’s own sign-in window instead of the Firebase one. It is more reliable on phones and in the installed app, and reconnecting takes one tap. Where to find it: Firebase console → Authentication → Sign-in method → Google → Web SDK configuration → <b>Web client ID</b> (ends with .apps.googleusercontent.com). In Google Cloud → APIs &amp; Services → Credentials → that client → <b>Authorised JavaScript origins</b>, add <code>${e(location.origin)}</code>.</p>
  <div class="bar"><input id="dcid" placeholder="1234…-abc.apps.googleusercontent.com" value="${e(cfg.clientId || '')}" style="min-width:320px"><button onclick="driveCid()">Save client ID</button></div></div>`;
};
async function driveTest() {
  const box = document.getElementById('dtest'); if (!box) return; box.innerHTML = '<div class="card"><b>Testing…</b><ol id="dtl" style="padding-left:20px;line-height:1.8"></ol></div>';
  const ok = await Drive.test(s => { const l = document.getElementById('dtl'); if (l) l.insertAdjacentHTML('beforeend', `<li>${s.ok ? '<b style="color:var(--g)">✔</b>' : '<b class="bad">✘</b>'} ${e(s.t)}${s.fix ? `<div class="bad">${e(s.fix)}</div>` : ''}</li>`); });
  const l = document.getElementById('dtl'); if (l) l.insertAdjacentHTML('afterend', ok ? '<p><b style="color:var(--g)">Google Drive works on this device.</b> Tick “Save new photos and files to Google Drive” to use it.</p>' : '<p class="bad">Fix the step marked ✘, then test again.</p>');
}
function driveCid() { const v = (document.getElementById('dcid').value || '').trim(); if (v && !/\.apps\.googleusercontent\.com$/.test(v)) return alert('A Web client ID ends with .apps.googleusercontent.com'); D.drive = D.drive || {}; D.drive.clientId = v; log('Google Drive client ID ' + (v ? 'saved' : 'removed')); save(); toast(v ? 'Client ID saved. Press Connect Google Drive.' : 'Client ID removed.'); go(); }
async function driveConnect() { try { await Drive.connect(); toast('Google Drive connected.'); if (Drive.on()) Drive.schedule(500); go(); } catch (x) { alert(x.message || x); } }
function driveToggle(v) { D.drive = D.drive || {}; D.drive.on = v; log('Google Drive storage ' + (v ? 'turned on' : 'turned off')); save(); if (v && !Drive.live()) toast('Now press Connect Google Drive on this device.'); else Drive.schedule(300); go(); }
async function driveMoveNow() { const b = event && event.target; if (b) { b.disabled = true; b.textContent = 'Moving…'; } const n = await Drive.sweep(true, (i, t) => { if (b) b.textContent = 'Moving ' + i + ' of ' + t + '…'; }); const s = Drive.state(); go(); toast(s.err ? s.err : n + ' file(s) moved to Google Drive.'); }
async function driveFree() { if (!confirm('Delete files from Firebase that nothing refers to any more?\n\nDo this only after the move finished and your team has synced. Files still in use are not touched.')) return; try { const n = await Drive.freeFirebase(); toast(n + ' old file(s) removed from Firebase.'); go(); } catch (x) { alert(x.message || x); } }
NAV.push(['storage', 'File Storage']);
