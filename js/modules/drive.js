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
  const fbAuth = () => { try { return (typeof Cloud !== 'undefined' && Cloud.auth) || null; } catch (x) { return null; } };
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

  async function connect() {
    const auth = fbAuth(), fb = typeof Cloud !== 'undefined' ? Cloud.fb : null;
    if (!auth || !auth.currentUser || !fb) throw new Error('Google Drive needs Google sign-in. Open the app online and sign in first (it does not work in "this device only" mode).');
    const p = new fb.auth.GoogleAuthProvider(); p.addScope(SCOPE); p.setCustomParameters({ login_hint: auth.currentUser.email });
    const r = await auth.currentUser.reauthenticateWithPopup(p), t = r && r.credential && r.credential.accessToken;
    if (!t) throw new Error('Google did not give access. Try again and allow access to Google Drive.');
    setTok(t); last = ''; return t;
  }
  async function api(path, o) {
    if (!live()) throw new Error('Google Drive is not connected on this device.');
    o = o || {}; const r = await fetch(path.startsWith('http') ? path : API + path, { ...o, headers: { Authorization: 'Bearer ' + tok, ...(o.headers || {}) } });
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
    if (typeof db === 'undefined' || !db || typeof CID === 'undefined') throw new Error('Cloud storage is not active on this device.');
    const used = new Set(); GemStore.keys().forEach(k => { try { GemSync.refsIn(GemStore.json(k)).forEach(h => used.add(h)); } catch (x) { } });
    const idx = await db.collection(`companies/${CID}/mediaidx`).get(), dead = idx.docs.map(d => d.id).filter(h => !used.has(h)); let n = 0;
    for (const h of dead) { const ch = await db.collection(`companies/${CID}/media`).where('h', '==', h).get(); for (let s = 0; s < ch.docs.length; s += 400) { const b = db.batch(); ch.docs.slice(s, s + 400).forEach(d => b.delete(d.ref)); await b.commit(); } await db.doc(`companies/${CID}/mediaidx/${h}`).delete(); n++; }
    return n;
  }
  async function open(v) { const p = parse(v); if (p) window.open(p.kind === 'img' ? viewUrl(p.id) : viewUrl(p.id), '_blank'); }
  function download(v) { const p = parse(v); if (p) window.open(dlUrl(p.id), '_blank'); }

  /* show Drive images wherever the app writes <img src="@d:…"> */
  function fix(root) { (root || document).querySelectorAll('img[src^="@d:"]').forEach(i => { const p = parse(i.getAttribute('src')); if (p) { i.setAttribute('data-d', i.getAttribute('src')); i.referrerPolicy = 'no-referrer'; i.src = thumb(p.id); } }); }
  new MutationObserver(() => fix()).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  setInterval(() => { if (on() && live() && !busy && pending()) schedule(500); }, 60000);
  return { is, parse, url, thumb, connect, upload, sweep, schedule, pending, freeFirebase, open, download, fix, live, on, targets, state: () => ({ live: live(), on: on(), err: last, busy, exp }), _setToken: t => setTok(t, 3600000) };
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
  let _a = null; try { _a = (typeof Cloud !== 'undefined' && Cloud.auth) || null; } catch (x) { }
  const local = !_a || !_a.currentUser;
  return `<h1>File Storage</h1><div class="kp"><div class="k"><small>On Google Drive</small><b>${nd}</b></div><div class="k"><small>Waiting to move</small><b>${pend}</b></div><div class="k"><small>Still in Firebase</small><b>${nf}</b></div><div class="k"><small>Big files in this device’s data</small><b>${(mb * 0.75 / 1048576).toFixed(1)} MB</b></div></div>
  <div class="card"><h3>Google Drive</h3><p>${st.live ? '<b style="color:var(--g)">✔ Connected on this device</b> (for about an hour; reconnect when asked).' : local ? '<span class="m">Not available in “this device only” mode. Sign in with Google to use Drive.</span>' : '<b>Not connected on this device.</b>'}${st.err ? `<br><span class="bad">${e(st.err)}</span>` : ''}</p>
  <div class="bar"><button class="b1" onclick="driveConnect()">${st.live ? 'Reconnect' : 'Connect Google Drive'}</button><label><input type="checkbox" ${cfg.on ? 'checked' : ''} onchange="driveToggle(this.checked)"> Save new photos and files to Google Drive</label></div>
  <div class="bar"><label><input type="checkbox" ${cfg.keepId !== false ? 'checked' : ''} onchange="D.drive=D.drive||{};D.drive.keepId=this.checked;save();go()"> Keep Customer ID scans in Firebase (not shared by link)</label></div>
  <div class="bar"><button onclick="driveMoveNow()" ${st.live ? '' : 'disabled'}>Move existing files now (${pend})</button><button onclick="driveFree()">Free Firebase space</button></div>
  <p class="m">Files go to a folder called “Gem ERP Files” in the Google Drive of whoever is connected. They are shared as “anyone with the link can view” so your team can see them. The app keeps only a short reference, so Firebase stays small. “Free Firebase space” deletes the old copies in Firebase that nothing uses any more: run it after the move finishes and every device has synced.</p></div>
  <div class="card"><h3>One-time setup in Google Cloud</h3><ol style="padding-left:20px;line-height:1.7"><li>Open console.cloud.google.com, choose the project of this app, then APIs &amp; Services → Library → enable <b>Google Drive API</b>.</li><li>APIs &amp; Services → OAuth consent screen → Data access → add the scope <b>…/auth/drive.file</b>. If the app is in testing mode, add your team’s emails as test users.</li><li>Come back here and press Connect.</li></ol></div>`;
};
async function driveConnect() { try { await Drive.connect(); toast('Google Drive connected.'); if (Drive.on()) Drive.schedule(500); go(); } catch (x) { alert(x.message || x); } }
function driveToggle(v) { D.drive = D.drive || {}; D.drive.on = v; log('Google Drive storage ' + (v ? 'turned on' : 'turned off')); save(); if (v && !Drive.live()) toast('Now press Connect Google Drive on this device.'); else Drive.schedule(300); go(); }
async function driveMoveNow() { const b = event && event.target; if (b) { b.disabled = true; b.textContent = 'Moving…'; } const n = await Drive.sweep(true, (i, t) => { if (b) b.textContent = 'Moving ' + i + ' of ' + t + '…'; }); const s = Drive.state(); go(); toast(s.err ? s.err : n + ' file(s) moved to Google Drive.'); }
async function driveFree() { if (!confirm('Delete files from Firebase that nothing refers to any more?\n\nDo this only after the move finished and your team has synced. Files still in use are not touched.')) return; try { const n = await Drive.freeFirebase(); toast(n + ' old file(s) removed from Firebase.'); go(); } catch (x) { alert(x.message || x); } }
NAV.push(['storage', 'File Storage']);
