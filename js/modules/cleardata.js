/* Gem ERP :: modules/cleardata.js
   Delete Data (System → Delete Data): clear test or demo records before entering real data.
   Works by category, on this device and in Firestore. Collections are emptied (not removed): the empty version is newer
   than every other copy, so Firestore and every other device take it on their next sync. Removing the documents instead
   would let an older device push its old copy back. Photos and files that nothing uses any more are then deleted from
   Firebase. Team members, sign-in and the Google Drive connection are never touched. Owner only. */
const WIPE = {
  cats: [
    { id: 'stock', n: 'Stock, purchases and lots', d: 'Stones, purchases, lots, purchase expenses, cutting jobs, stock movements, stock takes, supplier memos (stones on approval to us), debit notes', k: ['stones', 'purchases', 'lots', 'pexp', 'jobs', 'moves', 'take', 'takes', 'minn', 'dn'], tx: 1 },
    { id: 'sales', n: 'Sales and customer documents', d: 'Invoices, cancelled invoices, quotations, memos out on approval, credit notes, payment promises, customer wish lists', k: ['sales', 'void', 'quotes', 'memo', 'cn', 'prom', 'wants'], tx: 1 },
    { id: 'money', n: 'Money', d: 'Cash book, cheques (received and issued), vouchers and journals, company expenses, daily cash counts', k: ['cash', 'chq', 'vch', 'exp', 'counts'], tx: 1 },
    { id: 'work', n: 'Tasks, documents and approvals', d: 'Tasks and follow-ups, stored documents, approval requests', k: ['tasks', 'docs', 'appr'], tx: 1 },
    { id: 'log', n: 'Activity log', d: 'The list of who did what (System → Activity Log)', k: ['log'], tx: 1 },
    { id: 'parties', n: 'Parties', d: 'Customers, suppliers, cutters, investors, partners', k: ['parties', 'partners'], need: ['stock', 'sales', 'money', 'work'] },
    { id: 'banks', n: 'Bank and cash accounts', d: 'Account list (back to just Cash), opening balances, bank details, cheque books', k: ['accts', 'open', 'banks', 'chqbooks'], need: ['money'] },
    { id: 'ledgers', n: 'Ledgers and categories', d: 'Your own ledgers and groups, expense / income / purchase-cost categories, price tiers, recurring expenses', k: ['leds', 'lgrp', 'excat', 'incat', 'pcat', 'tiers', 'recur'], need: ['money', 'stock'] },
    { id: 'settings', n: 'Company details and settings', d: 'Company name, logo and address, tax, USD rate, targets, commission, message templates, menu tabs, reminders, book lock', k: ['co', 'tax', 'rate', 'fx', 'tabs', 'remind', 'msgTpl', 'target', 'ptarget', 'discLimit', 'commBasis', 'steamC', 'steamT', 'fyMonth', 'certYears', 'bdTpl', 'cc', 'noQuoteTask', 'lastBackup'] }
  ],
  /* never cleared: Google Drive settings and one-time upgrade flags (clearing v2 would bring the demo cutter back) */
  keep: ['drive', 'v2'],
  /* cleared together with all transactions: numbering restarts at 0001 and the book lock goes */
  withTx: ['vseq', 'rcptNo', 'lock'],
  sel: null, preset: 'tx', bk: false, busy: false
};
WIPE.sel = new Set(WIPE.cats.filter(c => c.tx).map(c => c.id));
const wipeIsOwner = () => window.Me && Me.role === 'owner';
const wipeCount = k => { const v = D[k]; return Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : v == null || v === '' ? 0 : 1; };
const wipeKnown = () => new Set([].concat(...WIPE.cats.map(c => c.k), WIPE.keep, WIPE.withTx));
const wipeOther = () => GemStore.keys().filter(k => !wipeKnown().has(k));
function wipeEmpty(k) {
  if (k === 'accts') return ['Cash'];
  if (k === 'tiers') return [{ n: 'Retail', p: 0 }, { n: 'Wholesale', p: -10 }, { n: 'Dealer', p: -15 }];
  if (k === 'co') return {};
  const v = D[k]; return Array.isArray(v) ? [] : v && typeof v === 'object' ? {} : null;
}
/* the categories that must go with a chosen one (records point at each other) */
function wipeFix(id, on) {
  const S = WIPE.sel; WIPE.preset = 'custom'; const tx = WIPE.cats.filter(c => c.tx && c.id !== 'log').map(c => c.id);
  if (on) { S.add(id); if (tx.includes(id)) tx.forEach(x => S.add(x)); (WIPE.cats.find(c => c.id === id).need || []).forEach(x => { S.add(x); if (tx.includes(x)) tx.forEach(y => S.add(y)); }); }
  else { S.delete(id); if (tx.includes(id)) { tx.forEach(x => S.delete(x)); WIPE.cats.filter(c => c.need && c.need.some(n => tx.includes(n))).forEach(c => S.delete(c.id)); } WIPE.cats.filter(c => (c.need || []).includes(id)).forEach(c => S.delete(c.id)); }
}
function wipePreset(p) {
  WIPE.preset = p;
  if (p === 'tx') WIPE.sel = new Set(WIPE.cats.filter(c => c.tx).map(c => c.id));
  if (p === 'all') WIPE.sel = new Set(WIPE.cats.map(c => c.id));
  go();
}
function wipeKeys() {
  const S = WIPE.sel, ks = [].concat(...WIPE.cats.filter(c => S.has(c.id)).map(c => c.k));
  if (['stock', 'sales', 'money'].every(x => S.has(x))) ks.push(...WIPE.withTx);
  if (WIPE.cats.every(c => S.has(c.id))) ks.push(...wipeOther());
  return [...new Set(ks)];
}

pages.cleardata = function () {
  if (!wipeIsOwner()) return `<h1>Delete Data</h1><div class="card"><p>Only the owner can delete data. Ask the owner (${e((window.Me && Me.email) || '')} is signed in as ${e((window.Me && Me.role) || '-')}).</p></div>`;
  const cloud = typeof Cloud !== 'undefined' && Cloud.enabled && !(window.Me && Me.local), S = WIPE.sel, ks = wipeKeys(), tot = ks.reduce((a, k) => a + wipeCount(k), 0);
  const card = (p, t, d, rec) => `<div class="card wp-pre ${WIPE.preset === p ? 'on' : ''}" role="radio" aria-checked="${WIPE.preset === p}" tabindex="0" onclick="wipePreset('${p}')" onkeydown="if(event.key==='Enter'||event.key===' ')wipePreset('${p}')"><div class="wp-h"><span class="wp-dot"></span><b>${t}</b>${rec ? '<span class="tag">Recommended</span>' : ''}</div><div class="m" style="margin-top:6px">${d}</div></div>`;
  const rows = WIPE.cats.map(c => { const n = c.k.reduce((a, k) => a + wipeCount(k), 0); return `<tr><td style="width:34px"><input type="checkbox" ${S.has(c.id) ? 'checked' : ''} ${WIPE.preset === 'custom' ? '' : 'disabled'} onchange="wipeFix('${c.id}',this.checked);go()"></td><td><b>${c.n}</b><div class="m" style="font-size:12.5px">${c.d}</div></td><td class="r">${n.toLocaleString()}</td><td>${S.has(c.id) ? '<b class="bad">Delete</b>' : '<span class="m">Keep</span>'}</td></tr>`; });
  const oth = wipeOther();
  return `<h1>Delete Data</h1>
  <div class="card wp-warn"><b>Use this once, to clear test and demo records before you start entering real data.</b><div class="m" style="margin-top:4px">Deleted records are removed from this device and from Firestore, and every other device follows on its next sync. Team members, Google sign-in and the Google Drive connection are kept. ${cloud ? '' : '<b>This device is in “this device only” mode: only this device is cleared.</b>'}</div></div>
  <div class="card"><h3>Step 1 · Download a backup</h3><p class="m">The backup file has everything as it is now, so you can still get any record back later (Backup → Restore).</p><div class="bar"><button class="${WIPE.bk ? '' : 'b1'}" onclick="backupNow();WIPE.bk=true;go()">Download backup</button>${WIPE.bk ? '<b style="color:var(--g)">✔ Backup downloaded</b>' : '<label class="wp-ck m"><input type="checkbox" id="wpnobk">I do not need a backup</label>'}</div></div>
  <div class="card"><h3>Step 2 · Choose what to delete</h3><div class="g" style="gap:10px">${card('tx', 'All transactions – keep master data', 'Deletes stock, purchases, lots, sales, cash, cheques, vouchers, expenses, tasks and the log. Keeps parties, bank accounts, ledgers, categories and settings. Voucher numbers restart at 0001.', 1)}${card('all', 'Everything – start completely fresh', 'Deletes all of the above plus parties, bank accounts, opening balances, cheque books, ledgers, categories and company settings.')}${card('custom', 'Choose categories', 'Tick categories yourself. Records that point at each other are deleted together.')}</div>
  <div style="overflow:auto;margin-top:10px">${tbl(['', 'Category', '#Records', ''], rows)}</div>
  ${oth.length && WIPE.cats.every(c => S.has(c.id)) ? `<p class="m">Also cleared: ${oth.map(e).join(', ')}.</p>` : ''}
  <p class="m">Stock, sales and money always go together, because invoices point at stones and payments point at invoices. Deleting parties, bank accounts or ledgers also deletes the transactions that use them.</p>
  <h4 style="margin:12px 0 4px">Also</h4>
  ${cloud ? '<label class="wp-ck"><input type="checkbox" id="wpmed" checked>Delete photos and files in Firebase that nothing uses any more</label>' : ''}
  <label class="wp-ck"><input type="checkbox" id="wprp" checked>Delete this device’s restore points (they still hold the test data)</label>
  <label class="wp-ck"><input type="checkbox" id="wpau" checked>Clear this device’s copy of the audit trail</label></div>
  <div class="card"><h3>Step 3 · Confirm</h3><p>${tot ? `<b class="bad">${tot.toLocaleString()} records</b> in ${S.size} categor${S.size === 1 ? 'y' : 'ies'} will be deleted${cloud ? ' here and in Firestore' : ''}.` : 'Nothing is selected.'}</p><div class="bar"><input id="wpok" placeholder="Type DELETE" autocomplete="off" style="max-width:180px"><button class="wp-del" ${tot && !WIPE.busy ? '' : 'disabled'} onclick="wipeRun()">Delete now</button></div><ol id="wpst" style="padding-left:20px;line-height:1.8"></ol></div>
  ${wipeGuide(cloud)}`;
};

function wipeGuide(cloud) {
  const pid = ((window.GEM_FIREBASE || {}).config || {}).projectId || 'your-project', cid = (window.GEM_FIREBASE || {}).companyId || 'main';
  return `<div class="card"><h3>Complete clean-out: step by step</h3><ol style="padding-left:20px;line-height:1.75">
  <li><b>Sync every device first.</b> On each phone and computer that uses the app, open it online and wait until it shows <b>Synced</b>. Then close the app on every device except this one. (A device that was offline with unsaved changes could bring those records back.)</li>
  <li>On this device, signed in as the owner: <b>System → Delete Data</b>. Download the backup, choose <b>Everything</b> (or <b>All transactions</b> to keep parties and accounts), type DELETE and press <b>Delete now</b>. Wait until every line shows ✔.</li>
  <li><b>Check it:</b> System → Data Check should show no problems; Dashboard, Stock and Cash Book should be empty.</li>
  <li><b>Other devices:</b> open the app online on each one. It takes the empty data within a few seconds. If a device still shows old records, open the account menu (top right) → <b>Sign out &amp; clear device</b>, then sign in again.</li>
  ${cloud ? `<li><b>Audit trail in Firestore (optional).</b> The app can never delete audit entries; that is what keeps them trustworthy. To remove the test history too: open <code>console.firebase.google.com</code> → project <b>${e(pid)}</b> → Firestore Database → Data → <code>companies</code> → <code>${e(cid)}</code> → <code>audit</code> → the ⋮ menu next to <b>audit</b> → <b>Delete collection</b> → type the name to confirm. Do <b>not</b> delete <code>members</code> (your team and sign-in) or the <code>${e(cid)}</code> document itself.</li>
  <li><b>Check Firestore:</b> under <code>companies/${e(cid)}</code>, <code>data</code> now holds small, empty documents (one per collection, that is normal and needed for sync), <code>media</code> and <code>mediaidx</code> hold only files still in use (for example your logo).</li>` : ''}
  <li><b>Google Drive (if you used it):</b> files are not deleted from Drive automatically. Open drive.google.com → folder <b>Gem ERP Files</b> and delete the test photos you no longer want.</li>
  <li><b>Start entering real data</b> in this order: Company details and settings → Bank and cash accounts with opening balances (Bank Accounts) → cheque books (Cheques → Cheque books) → parties → opening stock (Buy a stone / lot) → then daily work.</li></ol></div>`;
}

async function wipeRun() {
  if (!wipeIsOwner()) return alert('Only the owner can delete data.');
  if (WIPE.busy) return;
  if (!WIPE.bk && !(document.getElementById('wpnobk') || {}).checked) return alert('Download a backup first (Step 1), or tick “I do not need a backup”.');
  if ((document.getElementById('wpok').value || '').trim().toUpperCase() !== 'DELETE') return alert('Type DELETE in the box to confirm.');
  const cloud = typeof Cloud !== 'undefined' && Cloud.enabled && !(window.Me && Me.local), keys = wipeKeys();
  if (cloud && !navigator.onLine) return alert('You are offline. Connect to the internet so Firestore is cleared too, then try again.');
  const med = (document.getElementById('wpmed') || {}).checked, rp = document.getElementById('wprp').checked, au = document.getElementById('wpau').checked;
  if (!confirm('Delete ' + keys.reduce((a, k) => a + wipeCount(k), 0).toLocaleString() + ' records' + (cloud ? ' from this device and from Firestore' : '') + '?\n\nThis cannot be undone except from a backup.')) return;
  WIPE.busy = true; const L = document.getElementById('wpst'), btn = document.querySelector('[onclick="wipeRun()"]'); if (btn) btn.disabled = true;
  const step = (t, ok) => { L.insertAdjacentHTML('beforeend', `<li>${ok === false ? '<b class="bad">✘</b>' : ok === 0 ? '…' : '<b style="color:var(--g)">✔</b>'} ${t}</li>`); return L.lastElementChild; };
  const done = (li, t) => { li.innerHTML = '<b style="color:var(--g)">✔</b> ' + t; }, fail = (li, t) => { li.innerHTML = '<b class="bad">✘</b> ' + e(t); };
  try {
    if (!rp) { const li = step('Making a restore point on this device…', 0); await GemStore.Snap.take('Before deleting data'); done(li, 'Restore point “Before deleting data” made'); }
    const n = keys.reduce((a, k) => a + wipeCount(k), 0);
    keys.forEach(k => { D[k] = wipeEmpty(k); });
    delete D._seed; ensureData(); log('Data deleted: ' + WIPE.cats.filter(c => WIPE.sel.has(c.id)).map(c => c.n).join(', ') + ' (' + n + ' records)');
    save(); await GemStore.flush();
    step(n.toLocaleString() + ' records deleted on this device');
    if (cloud) {
      const li = step('Clearing Firestore…', 0), t0 = Date.now();
      while (Cloud.pending > 0 && Date.now() - t0 < 120000) { if (Cloud.status === 'error') break; await new Promise(r => setTimeout(r, 700)); }
      if (Cloud.pending > 0) fail(li, 'Firestore is not finished (' + (Cloud.status === 'error' ? 'sync error – see the status at the bottom left' : 'still syncing') + '). Keep this page open; it carries on by itself. Press Delete now again later only if records come back.');
      else done(li, 'Firestore cleared: every collection now holds the empty version');
      if (med && Cloud.pending === 0 && typeof Drive !== 'undefined' && Drive.freeFirebase) {
        const lm = step('Deleting unused photos and files in Firebase…', 0);
        try { const k = await Drive.freeFirebase(); done(lm, k + ' unused file(s) deleted from Firebase'); } catch (x) { fail(lm, 'Files: ' + (x.message || x)); }
      }
    }
    if (rp) { const lr = step('Deleting restore points…', 0); const idx = await GemStore.Snap.index(); for (const x of idx) await GemStore.Snap.remove(x.id); done(lr, idx.length + ' restore point(s) deleted'); }
    if (au && window.GemDB) { try { await GemDB.set('kv', 'audit', []); step('This device’s audit trail copy cleared'); } catch (x) { } }
    step('<b>Done.</b> ' + (cloud ? 'Now follow “Complete clean-out” below for the other devices and the Firestore audit trail.' : 'You can start entering real data.') + ' <button class="sm" onclick="go()">Refresh the page</button>');
    toast('Data deleted.');
  } catch (x) { step('Stopped: ' + e(x.message || String(x)), false); }
  WIPE.busy = false; WIPE.bk = false;
}
NAV.push(['cleardata', 'Delete Data']);
