/* Gem ERP :: modules/books.js
   The accounting books: Ledgers (every ledger with all its transactions), Day Book, Chart of Accounts (groups, ledgers
   and categories you can create), Trial Balance, Profit & Loss with Balance Sheet, and Books Check.
   Everything is read from the double-entry engine (core/acct.js) which rebuilds the vouchers from your records. */
const Books = (function () {
  const A = GemAcct;
  const fm = n => Math.abs(n) < 0.005 ? '' : Number(n).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const f0 = n => Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const side = n => Math.abs(n) < 0.005 ? '0.00' : f0(Math.abs(n)) + (n > 0 ? ' Dr' : ' Cr');
  const enc = s => encodeURIComponent(s).replace(/'/g, '%27');
  const H = (fn, id) => `Books.${fn}(decodeURIComponent('${enc(id)}'))`;
  const st = { led: '', per: 'all', from: '', to: '', q: '', grp: '', zero: false, tab: 'all', vt: '', vq: '' };
  const J = () => A.build(D);
  const pad = n => String(n).padStart(2, '0');
  const eom = (Y, M) => Y + '-' + pad(M) + '-' + pad(new Date(Y, M, 0).getDate());
  /* Sri Lankan financial year: 1 April to 31 March (the start month can be changed in D.fyMonth) */
  function fyStart(t, back) {
    const fm0 = +(D.fyMonth || 4), y = +t.slice(0, 4), m = +t.slice(5, 7);
    let Y = m >= fm0 ? y : y - 1; if (back) Y -= 1;
    return [Y + '-' + pad(fm0) + '-01', (fm0 === 1 ? Y : Y + 1) + '-' + pad(fm0 === 1 ? 12 : fm0 - 1) + '-' + pad(new Date(fm0 === 1 ? Y : Y + 1, fm0 === 1 ? 12 : fm0 - 1, 0).getDate())];
  }
  function range() {
    const t = today(), y = +t.slice(0, 4), m = +t.slice(5, 7), q = Math.floor((m - 1) / 3) * 3 + 1;
    switch (st.per) {
      case 'month': return [y + '-' + pad(m) + '-01', eom(y, m)];
      case 'last': { let Y = y, M = m - 1; if (!M) { M = 12; Y--; } return [Y + '-' + pad(M) + '-01', eom(Y, M)]; }
      case 'quarter': return [y + '-' + pad(q) + '-01', eom(y, q + 2)];
      case 'fy': return fyStart(t, false);
      case 'lastfy': return fyStart(t, true);
      case 'year': return [y + '-01-01', y + '-12-31'];
      case 'custom': return [st.from || '0000-01-01', st.to || '9999-12-31'];
      default: return ['', ''];
    }
  }
  const PER = [['all', 'All dates'], ['month', 'This month'], ['last', 'Last month'], ['quarter', 'This quarter'], ['fy', 'This financial year'], ['lastfy', 'Last financial year'], ['year', 'This calendar year'], ['custom', 'Custom dates']];
  const perBar = () => `<select onchange="Books.per(this.value)" aria-label="Period">${PER.map(x => `<option value="${x[0]}" ${st.per === x[0] ? 'selected' : ''}>${x[1]}</option>`).join('')}</select>${st.per === 'custom' ? `<input type="date" value="${st.from}" onchange="Books.set('from',this.value)"><input type="date" value="${st.to}" onchange="Books.set('to',this.value)">` : ''}`;
  const rangeText = () => { const r = range(); return r[0] || r[1] ? (r[0] || 'start') + ' to ' + (r[1] || 'today') : 'All dates'; };
  const gname = (Jx, id) => ((Jx.groups.find(g => g.id === id)) || {}).name || id;
  const pathName = (Jx, gid) => { const out = []; let g = Jx.groups.find(x => x.id === gid), n = 0; while (g && n++ < 8) { out.unshift(g.name); g = Jx.groups.find(x => x.id === g.parent); } return out.join(' › '); };
  const groupOptions = Jx => Jx.groups.map(g => ({ v: g.id, t: pathName(Jx, g.id) })).sort((a, b) => a.t < b.t ? -1 : 1);
  const lname = (Jx, id) => (Jx.LM[id] || {}).name || id;
  const PRINT = (title, body) => { const x = $('#dlg'); x.className = ''; x.innerHTML = (typeof lh == 'function' ? lh() : '') + `<h3>${e(title)}</h3><p class="m">${e(rangeText())} · printed ${today()}</p>` + body + (typeof lf == 'function' ? lf() : '') + '<div class="dlgbar noprint"><button onclick="dlg.close()">Close</button><button class="b1" onclick="window.print()">Print</button></div>'; x.showModal(); };
  const XLS = (name, rows) => { try { dl(name + '.xlsx', makeXlsx([{ name: name.slice(0, 28), rows }]), 'application/octet-stream'); } catch (x) { toast('Could not make the Excel file.'); } };
  const num = n => Math.round(n * 100) / 100;

  /* ---------- opening a ledger, a voucher ---------- */
  function open(id) { st.led = id; if (location.hash === '#ledger') go(); else location.hash = 'ledger'; }
  function vchOpen(vid) {
    const Jx = J(), v = Jx.vouchers.find(x => x.id === vid); if (!v) return toast('That voucher is no longer there.');
    const td = A.r2(v.lines.reduce((a, x) => a + x.dr, 0)), tc = A.r2(v.lines.reduce((a, x) => a + x.cr, 0));
    const src = v.src || {}, btn = [];
    if (src.k === 'sale' && D.sales.some(x => x.id === src.id)) btn.push(`<button onclick="inv('${src.id}')">Open invoice</button>`);
    if (src.k === 'chq') btn.push(`<button onclick="dlg.close();location.hash='cheques'">Open Cheque Desk</button>`);
    if (src.k === 'cn') btn.push(`<button onclick="cnView('${src.id}')">Open credit note</button>`);
    if (src.k === 'dn') btn.push(`<button onclick="dnView('${src.id}')">Open debit note</button>`);
    if (src.k === 'cash' && v.type === 'Receipt' && D.cash.some(c => c.id === src.id && c.ref && D.sales.some(s => s.id === c.ref))) btn.push(`<button onclick="receipt('${src.id}')">Print receipt</button>`);
    if (src.k === 'cash') { const c = D.cash.find(x => x.id === src.id); if (c && (c.manual || c.vgrp) && !window.__ro) btn.push(`<button onclick="Books.delCash('${src.id}')">Delete</button>`); if (c && !c.ref && !c.vgrp && !xferLine(c) && !window.__ro) btn.push(`<button onclick="Books.setLedger('${src.id}')">Change ledger</button>`); }
    if (src.k === 'vch' && !window.__ro) btn.push(`<button onclick="Books.delJournal('${src.id}')">Delete journal</button>`);
    const d = $('#dlg'); d.className = '';
    d.innerHTML = `<h3>${e(v.type)} voucher ${e(v.no || '')}</h3><p class="m">${v.date || 'Opening balance'} · ${e(v.narr || '')}</p><br>${tbl(['Particulars', '#Debit', '#Credit'], v.lines.map(x => `<tr><td>${x.dr ? 'Dr' : '&nbsp;&nbsp;To'} &nbsp;<a href="#" onclick="dlg.close();${H('open', x.l)};return false">${e(lname(Jx, x.l))}</a></td><td class="r">${fm(x.dr)}</td><td class="r">${fm(x.cr)}</td></tr>`).concat([`<tr style="font-weight:700;background:var(--s2)"><td>Total</td><td class="r">${f0(td)}</td><td class="r">${f0(tc)}</td></tr>`]))}<p class="m" style="margin-top:8px">${td === tc ? '✔ Debits equal credits.' : '⚠ Debits and credits differ.'}</p><div class="dlgbar noprint"><button onclick="dlg.close()">Close</button>${btn.join('')}<button class="b1" onclick="window.print()">Print</button></div>`;
    d.showModal();
  }
  const xferLine = c => /^Transfer (to|from) /.test(c.desc || '');
  function delCash(cid) {
    const c = D.cash.find(x => x.id === cid); if (!c) return;
    if (locked(c.date)) return lockMsg();
    if (!confirm('Delete this voucher? It is removed from the Cash Book and the ledgers.')) return;
    const g = c.vgrp, ids = g ? D.cash.filter(x => x.vgrp === g).map(x => x.id) : [cid];
    /* a party receipt/payment made through a voucher also settled invoices: put those amounts back */
    D.cash.filter(x => ids.includes(x.id) && x.settles).forEach(x => { const doc = [...D.sales, ...D.purchases, ...D.jobs].find(y => y.id === x.settles); if (doc) doc.paid = Math.max(0, doc.paid - x.amt); });
    D.cash = D.cash.filter(x => !ids.includes(x.id)); log('Deleted voucher ' + (c.vno || '') + ' (' + c.desc + ')'); save(); $('#dlg').close(); go();
  }
  function delJournal(id) {
    const v = (D.vch || []).find(x => x.id === id); if (!v) return;
    if (locked(v.date)) return lockMsg();
    if (!confirm('Delete journal ' + (v.no || '') + '?')) return;
    D.vch = D.vch.filter(x => x.id !== id); log('Deleted journal ' + (v.no || '')); save(); $('#dlg').close(); go();
  }
  /* give an unclassified cash-book line its proper other side */
  function setLedger(cid) {
    const c = D.cash.find(x => x.id === cid); if (!c) return; if (locked(c.date)) return lockMsg();
    const Jx = J(), L = Jx.ledgers.filter(l => !l.acct && l.id !== 'susp').sort((a, b) => (gname(Jx, a.group) + a.name) < (gname(Jx, b.group) + b.name) ? -1 : 1).map(l => ({ v: l.id, t: lname(Jx, l.id) + ' — ' + gname(Jx, l.group) }));
    $('#dlg').close();
    form((c.type === 'In' ? 'Money received' : 'Money paid') + ': ' + rs(c.amt) + ' on ' + c.date, [{ k: 'led', l: c.type === 'In' ? 'Credit which ledger? (where the money came from)' : 'Debit which ledger? (what the money was for)', o: L }], { led: c.led || '' }, r => { c.led = r.led; log('Cash line ' + (c.vno || '') + ' put to ledger ' + lname(Jx, r.led)); });
  }

  /* ---------- Ledgers ---------- */
  pages.ledgers = function () {
    const Jx = J(), M = A.balances(Jx), r = range(), P = r[0] || r[1] ? A.balances(Jx, r[1], r[0]) : M;
    const q = st.q.toLowerCase();
    let L = Jx.ledgers.filter(l => (!q || (l.name + ' ' + gname(Jx, l.group)).toLowerCase().includes(q)) && (!st.grp || A.descendants(Jx, st.grp).includes(l.group)));
    const bal = l => (P[l.id] || { bal: 0 }).bal;
    L = L.filter(l => st.zero || Math.abs(bal(l)) >= .005 || Math.abs((P[l.id] || { dr: 0 }).dr) + Math.abs((P[l.id] || { cr: 0 }).cr) >= .005);
    const top = Jx.groups.filter(g => !g.parent);
    const tD = A.r2(L.reduce((a, l) => a + Math.max(0, bal(l)), 0)), tC = A.r2(L.reduce((a, l) => a + Math.max(0, -bal(l)), 0));
    return `<h1>All Ledgers</h1><div class="bar noprint"><input type="search" id="lq" placeholder="Search ledger or group…" value="${e(st.q)}" oninput="Books.set('q',this.value,true)" style="min-width:220px"><select onchange="Books.set('grp',this.value)"><option value="">All groups</option>${groupOptions(Jx).map(o => `<option value="${o.v}" ${st.grp === o.v ? 'selected' : ''}>${e(o.t)}</option>`).join('')}</select>${perBar()}<label class="m"><input type="checkbox" ${st.zero ? 'checked' : ''} onchange="Books.set('zero',this.checked)"> show empty</label><button class="b1" onclick="Books.ledgerForm()">+ Ledger</button><button onclick="Books.allXls()">Excel: every ledger</button></div><p class="m">Open any ledger to see every transaction on it. ${rangeText()}.</p><div class="card">${tbl(['Ledger', 'Group', '#Debit', '#Credit', '#Closing balance'], L.sort((a, b) => (gname(Jx, a.group) + a.name) < (gname(Jx, b.group) + b.name) ? -1 : 1).map(l => { const p = P[l.id] || { dr: 0, cr: 0, bal: 0 }; return `<tr style="cursor:pointer" onclick="${H('open', l.id)}"><td><b>${e(l.name)}</b></td><td class="m">${e(pathName(Jx, l.group))}</td><td class="r">${fm(p.dr + (p.op > 0 ? p.op : 0))}</td><td class="r">${fm(p.cr + (p.op < 0 ? -p.op : 0))}</td><td class="r">${side(bal(l))}</td></tr>`; }).concat([`<tr style="font-weight:700;background:var(--s2)"><td>Total (${L.length} ledgers)</td><td></td><td class="r">${f0(tD)}</td><td class="r">${f0(tC)}</td><td></td></tr>`]))}</div>`;
  };
  function allXls() {
    const Jx = J(), r = range(), sheets = [];
    const sum = [['Ledger', 'Group', 'Opening', 'Debit', 'Credit', 'Closing']];
    Jx.ledgers.forEach(l => { const b = A.book(Jx, l.id, r[0], r[1]); if (!b.rows.length && Math.abs(b.opening) < .005) return; sum.push([l.name, pathName(Jx, l.group), b.opening, b.totDr, b.totCr, b.closing]); });
    sheets.push({ name: 'Summary', rows: sum });
    const used = new Set(['Summary']);
    Jx.ledgers.forEach(l => {
      const b = A.book(Jx, l.id, r[0], r[1]); if (!b.rows.length) return;
      let nm = l.name.replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 28) || 'Ledger'; let k = 2; while (used.has(nm)) nm = nm.slice(0, 25) + ' ' + (k++); used.add(nm);
      sheets.push({ name: nm, rows: [['Date', 'Particulars', 'Voucher type', 'Voucher no', 'Debit', 'Credit', 'Balance (+Dr / -Cr)'], ['', 'Opening balance', '', '', '', '', b.opening], ...b.rows.map(x => [x.v.date, x.vs, x.v.type, x.v.no, x.dr || '', x.cr || '', x.bal])] });
    });
    try { dl('all-ledgers.xlsx', makeXlsx(sheets.slice(0, 120)), 'application/octet-stream'); if (sheets.length > 120) toast('The first 120 ledgers are in the file. Use a shorter period or a group filter for the rest.'); } catch (x) { toast('Could not make the Excel file.'); }
  }

  /* ---------- one ledger: every transaction ---------- */
  pages.ledger = function () {
    const Jx = J();
    if ((!st.led || !Jx.LM[st.led]) && Jx.LM['a:' + AC()[0]]) st.led = 'a:' + AC()[0];
    if (!st.led || !Jx.LM[st.led]) {
      const sel = Jx.ledgers.slice().sort((a, b) => (pathName(Jx, a.group) + a.name) < (pathName(Jx, b.group) + b.name) ? -1 : 1);
      return `<h1>Ledger</h1><div class="card"><p>Choose a ledger to see all its transactions.</p><div class="bar"><select onchange="${'Books.open(this.value)'}"><option value="">Select ledger…</option>${sel.map(l => `<option value="${e(l.id)}">${e(l.name)} — ${e(gname(Jx, l.group))}</option>`).join('')}</select><button onclick="location.hash='ledgers'">Browse all ledgers</button></div></div>`;
    }
    const l = Jx.LM[st.led], r = range(), b = A.book(Jx, st.led, r[0], r[1]), grp = pathName(Jx, l.group);
    const sel = Jx.ledgers.slice().sort((a, b2) => (pathName(Jx, a.group) + a.name) < (pathName(Jx, b2.group) + b2.name) ? -1 : 1);
    const p = l.party ? (D.parties.find(x => x.id === l.party) || {}) : null;
    const rows = b.rows.map(x => `<tr style="cursor:pointer" onclick="Books.vch('${x.v.id}')"><td>${x.v.date}</td><td>${e(x.vs)}<div class="m" style="font-size:11.5px">${e((x.v.narr || '').slice(0, 90))}</div></td><td>${x.v.type}</td><td>${e(x.v.no || '')}</td><td class="r">${fm(x.dr)}</td><td class="r">${fm(x.cr)}</td><td class="r">${side(x.bal)}</td></tr>`);
    const head = `<tr style="background:var(--s2)"><td colspan="4"><b>Opening balance</b></td><td class="r"></td><td class="r"></td><td class="r"><b>${side(b.opening)}</b></td></tr>`;
    const tot = `<tr style="font-weight:700;background:var(--s2)"><td colspan="4">Total for the period</td><td class="r">${f0(b.totDr)}</td><td class="r">${f0(b.totCr)}</td><td></td></tr><tr style="font-weight:700"><td colspan="4">Closing balance</td><td></td><td></td><td class="r">${side(b.closing)}</td></tr>`;
    return `<h1>${e(l.name)}</h1><p class="m">${e(grp)}${p && p.phone ? ' · ' + e(p.phone) : ''} · ${rangeText()}</p><div class="kp"><div class="k"><small>Opening</small><b>${side(b.opening)}</b></div><div class="k"><small>Debit</small><b>${f0(b.totDr)}</b></div><div class="k"><small>Credit</small><b>${f0(b.totCr)}</b></div><div class="k"><small>Closing</small><b class="${b.closing * (A.isDebitNature(Jx, l.id) ? 1 : -1) < 0 ? 'bad' : ''}">${side(b.closing)}</b></div></div><div class="bar noprint"><select onchange="Books.open(this.value)" style="max-width:260px">${sel.map(x => `<option value="${e(x.id)}" ${x.id === st.led ? 'selected' : ''}>${e(x.name)} — ${e(gname(Jx, x.group))}</option>`).join('')}</select>${perBar()}<button class="b1" onclick="Books.ledPrint()">Print</button><button onclick="Books.ledXls()">Excel</button>${p && p.id ? `<button onclick="stmt('${p.id}')">Statement</button><button onclick="openProfile('${p.id}')">Profile</button>` : ''}${l.acct ? `<button onclick="location.hash='bankrec'">Reconcile</button>` : ''}</div><div class="card" style="overflow:auto">${tbl(['Date', 'Particulars', 'Voucher', 'No', '#Debit', '#Credit', '#Balance'], [head, ...rows, tot])}${rows.length ? '' : '<p class="m">No transactions in this period.</p>'}</div><p class="m">Click any line to open the voucher: you will see both sides of the entry.</p>`;
  };
  function ledRows() { const Jx = J(), r = range(), b = A.book(Jx, st.led, r[0], r[1]); return { Jx, b, rows: [['Date', 'Particulars', 'Voucher type', 'Voucher no', 'Debit', 'Credit', 'Balance (+Dr / -Cr)'], ['', 'Opening balance', '', '', '', '', b.opening], ...b.rows.map(x => [x.v.date, x.vs + (x.v.narr ? ' – ' + x.v.narr : ''), x.v.type, x.v.no, x.dr || '', x.cr || '', x.bal]), ['', 'Closing balance', '', '', b.totDr, b.totCr, b.closing]] }; }
  function ledXls() { const o = ledRows(); XLS('ledger-' + lname(o.Jx, st.led), o.rows); }
  function ledPrint() { const o = ledRows(); PRINT('Ledger: ' + lname(o.Jx, st.led), tbl(['Date', 'Particulars', 'Voucher', 'No', '#Debit', '#Credit', '#Balance'], [`<tr><td colspan="6"><b>Opening balance</b></td><td class="r">${side(o.b.opening)}</td></tr>`, ...o.b.rows.map(x => `<tr><td>${x.v.date}</td><td>${e(x.vs)}</td><td>${x.v.type}</td><td>${e(x.v.no || '')}</td><td class="r">${fm(x.dr)}</td><td class="r">${fm(x.cr)}</td><td class="r">${side(x.bal)}</td></tr>`), `<tr style="font-weight:700"><td colspan="4">Closing</td><td class="r">${f0(o.b.totDr)}</td><td class="r">${f0(o.b.totCr)}</td><td class="r">${side(o.b.closing)}</td></tr>`])); }

  /* ---------- Day Book ---------- */
  pages.daybook = function () {
    const Jx = J(), r = range(), types = [...new Set(Jx.vouchers.map(v => v.type))].filter(t => t !== 'Opening');
    const q = st.vq.toLowerCase();
    const V = Jx.vouchers.filter(v => v.type !== 'Opening' && (!r[0] || v.date >= r[0]) && (!r[1] || v.date <= r[1]) && (!st.vt || v.type === st.vt) && (!q || (v.narr + ' ' + v.no + ' ' + v.lines.map(x => lname(Jx, x.l)).join(' ')).toLowerCase().includes(q)));
    const tot = A.r2(V.reduce((a, v) => a + v.lines.reduce((x, y) => x + y.dr, 0), 0));
    const rows = V.slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.seq - a.seq).slice(0, 400);
    return `<h1>Day Book</h1><div class="bar noprint">${perBar()}<select onchange="Books.set('vt',this.value)"><option value="">All voucher types</option>${types.map(t => `<option ${st.vt === t ? 'selected' : ''}>${t}</option>`).join('')}</select><input type="search" id="vq" placeholder="Search narration, ledger, number…" value="${e(st.vq)}" oninput="Books.set('vq',this.value,true)" style="min-width:220px"><button class="b1" onclick="Vch.menu(this)">+ Voucher</button><button onclick="Books.dbXls()">Excel</button></div><div class="kp"><div class="k"><small>Vouchers</small><b>${V.length}</b></div><div class="k"><small>Total value (debits = credits)</small><b>${f0(tot)}</b></div></div><div class="card" style="overflow:auto">${tbl(['Date', 'Voucher', 'No', 'Particulars', '#Debit', '#Credit'], rows.map(v => { const d = v.lines.filter(x => x.dr), c = v.lines.filter(x => x.cr), nm = a => [...new Set(a.map(x => lname(Jx, x.l)))].join(', '); return `<tr style="cursor:pointer" onclick="Books.vch('${v.id}')"><td>${v.date}</td><td>${v.type}</td><td>${e(v.no || '')}</td><td><b>Dr</b> ${e(nm(d))}<br><span class="m"><b>Cr</b> ${e(nm(c))}</span></td><td class="r">${f0(d.reduce((a, x) => a + x.dr, 0))}</td><td class="r">${f0(c.reduce((a, x) => a + x.cr, 0))}</td></tr>`; }))}${V.length > 400 ? `<p class="m">Showing the latest 400 of ${V.length}. Narrow the dates to see the rest.</p>` : ''}</div>`;
  };
  function dbXls() { const Jx = J(), r = range(), rows = [['Date', 'Voucher type', 'Voucher no', 'Narration', 'Ledger', 'Debit', 'Credit']]; Jx.vouchers.filter(v => v.type !== 'Opening' && (!r[0] || v.date >= r[0]) && (!r[1] || v.date <= r[1])).forEach(v => v.lines.forEach(x => rows.push([v.date, v.type, v.no, v.narr, lname(Jx, x.l), x.dr || '', x.cr || '']))); XLS('day-book', rows); }

  /* ---------- Chart of accounts: groups, ledgers, categories ---------- */
  pages.coa = function () {
    const Jx = J(), M = A.balances(Jx);
    const kids = pid => Jx.groups.filter(g => (g.parent || '') === pid);
    const gb = gid => A.groupBal(Jx, M, gid);
    const render = (g, depth) => {
      const own = Jx.ledgers.filter(l => l.group === g.id);
      let h = `<tr style="background:var(--s2)"><td style="padding-left:${8 + depth * 18}px"><b>${e(g.name)}</b>${g.custom ? ' <span class="tag o">yours</span>' : ''}</td><td class="m">${{ A: 'Asset', L: 'Liability / capital', I: 'Income', E: 'Expense' }[g.nature] || ''}</td><td class="r"><b>${side(gb(g.id))}</b></td><td>${g.custom ? `<button class="sm" onclick="Books.groupForm('${g.id}')">Edit</button><button class="sm" onclick="Books.groupDel('${g.id}')">Delete</button>` : ''}<button class="sm" onclick="Books.ledgerForm('', '${g.id}')">+ Ledger</button></td></tr>`;
      own.sort((a, b) => a.name < b.name ? -1 : 1).forEach(l => {
        const bal = (M[l.id] || { bal: 0 }).bal, ed = l.custom ? `<button class="sm" onclick="Books.ledgerForm('${l.id.slice(2)}')">Edit</button><button class="sm" onclick="Books.ledgerDel('${l.id.slice(2)}')">Delete</button>` : l.cat ? `<button class="sm" onclick="${H('catDel', l.id)}">Delete</button>` : l.party ? `<button class="sm" onclick="partyForm('${l.party}')">Edit</button>` : l.acct ? `<button class="sm" onclick="location.hash='banks'">Bank details</button>` : '';
        h += `<tr style="cursor:pointer" onclick="${H('open', l.id)}"><td style="padding-left:${30 + depth * 18}px">${e(l.name)}${l.cat ? ' <span class="tag">category</span>' : ''}</td><td class="m">${l.party ? e(l.ptype || 'Party') : l.acct ? 'Cash / bank' : l.sys ? 'Built in' : ''}</td><td class="r">${side(bal)}</td><td onclick="event.stopPropagation()">${ed}</td></tr>`;
      });
      kids(g.id).forEach(k => { h += render(k, depth + 1); });
      return h;
    };
    return `<h1>Chart of Accounts</h1><div class="bar"><button class="b1" onclick="Books.ledgerForm()">+ Ledger</button><button onclick="Books.groupForm()">+ Group</button><button onclick="Books.catForm('exp')">+ Expense category</button><button onclick="Books.catForm('inc')">+ Income category</button></div><div class="card"><p class="m" style="margin-bottom:8px">Groups sit in a tree, like Tally Prime: Capital, Loans, Current Liabilities, Fixed Assets, Current Assets, Sales, Cost of Goods Sold, Incomes and Expenses. Ledgers for customers, suppliers, banks, partners and investors are created for you when you add the party or account. Create your own groups, ledgers and categories here; they appear in vouchers, the trial balance and the final accounts.</p><table><tr><th>Group / ledger</th><th>Kind</th><th class="r">Balance</th><th></th></tr>${kids('').map(g => render(g, 0)).join('')}</table></div>`;
  };
  function ledgerForm(id, gid) {
    const l = id ? (D.leds || []).find(x => x.id === id) : null, Jx = J(), G = groupOptions(Jx);
    form(l ? 'Edit ledger' : 'New ledger', [{ k: 'name', l: 'Ledger name' }, { k: 'group', l: 'Under group', o: G }, { k: 'open', l: 'Opening balance (Rs)', t: 'number' }, { k: 'ob', l: 'Opening balance is', o: ['Dr', 'Cr'] }, { k: 'note', l: 'Note (optional)' }], l || { group: gid || 'iexp', ob: 'Dr' }, r => {
      r.name = (r.name || '').trim(); if (!r.name) return alert('Enter a name.'), false;
      if (Jx.ledgers.some(x => x.name.toLowerCase() === r.name.toLowerCase() && !(l && 'c:' + l.id === x.id))) return alert('A ledger with this name already exists.'), false;
      D.leds = D.leds || []; if (l) Object.assign(l, r); else D.leds.push({ id: uid(), ...r }); log((l ? 'Edited' : 'Created') + ' ledger ' + r.name);
    });
  }
  function ledgerDel(id) {
    const Jx = J(), b = A.book(Jx, 'c:' + id); const l = (D.leds || []).find(x => x.id === id); if (!l) return;
    if (b.rows.length) return alert('This ledger has ' + b.rows.length + ' transaction(s) and cannot be deleted.');
    if (!confirm('Delete ledger ' + l.name + '?')) return; D.leds = D.leds.filter(x => x.id !== id); save(); go();
  }
  function groupForm(id) {
    const g = id ? (D.lgrp || []).find(x => x.id === id) : null, Jx = J();
    form(g ? 'Edit group' : 'New group', [{ k: 'name', l: 'Group name' }, { k: 'parent', l: 'Under', o: groupOptions(Jx).filter(o => !g || !A.descendants(Jx, g.id).includes(o.v)) }], g || { parent: 'iexp' }, r => {
      r.name = (r.name || '').trim(); if (!r.name) return alert('Enter a name.'), false;
      if (Jx.groups.some(x => x.name.toLowerCase() === r.name.toLowerCase() && !(g && x.id === g.id))) return alert('A group with this name already exists.'), false;
      D.lgrp = D.lgrp || []; if (g) { g.name = r.name; g.parent = r.parent; g.nature = A.GROUPS.find(x => x[0] === r.parent) ? A.GROUPS.find(x => x[0] === r.parent)[3] : ((Jx.groups.find(x => x.id === r.parent) || {}).nature || 'A'); } else D.lgrp.push({ id: 'g' + uid(), name: r.name, parent: r.parent, nature: (Jx.groups.find(x => x.id === r.parent) || {}).nature || 'A' }); log('Group ' + r.name);
    });
  }
  function groupDel(id) {
    const Jx = J(); if (Jx.groups.some(x => x.parent === id) || Jx.ledgers.some(l => l.group === id)) return alert('Move or delete the ledgers and groups inside it first.');
    if (!confirm('Delete this group?')) return; D.lgrp = D.lgrp.filter(x => x.id !== id); save(); go();
  }
  function ensureCats() { if (!D.excat || !D.excat.length) D.excat = A.expCats(D).map(c => ({ ...c })); if (!D.incat || !D.incat.length) D.incat = A.incCats(D).map(c => ({ ...c })); }
  function catForm(kind) {
    form(kind === 'exp' ? 'New expense category' : 'New income category', [{ k: 'n', l: 'Category name' }, ...(kind === 'exp' ? [{ k: 'g', l: 'Type', o: [{ v: 'iexp', t: 'Indirect expense (rent, salaries, utilities…)' }, { v: 'dexp', t: 'Direct expense (cost of earning sales)' }] }] : [{ k: 'g', l: 'Type', o: [{ v: 'iinc', t: 'Indirect income (interest, other income)' }, { v: 'dinc', t: 'Direct income (service income)' }] }])], { g: kind === 'exp' ? 'iexp' : 'iinc' }, r => {
      r.n = (r.n || '').trim(); if (!r.n) return alert('Enter a name.'), false; ensureCats(); const L = kind === 'exp' ? D.excat : D.incat;
      if (L.some(x => x.n.toLowerCase() === r.n.toLowerCase())) return alert('That category already exists.'), false; L.push({ n: r.n, g: r.g }); log('Category ' + r.n);
    });
  }
  function catDel(id) {
    const Jx = J(), kind = id[0] === 'x' ? 'exp' : 'inc', n = id.slice(2), b = A.book(Jx, id);
    if (b.rows.length) return alert('"' + n + '" has ' + b.rows.length + ' transaction(s), so it cannot be deleted.');
    ensureCats(); const k = kind === 'exp' ? 'excat' : 'incat'; if (D[k].length <= 1) return alert('Keep at least one category.');
    if (!confirm('Delete category ' + n + '?')) return; D[k] = D[k].filter(x => x.n !== n); save(); go();
  }

  /* ---------- Trial balance ---------- */
  pages.tbal = function () {
    const Jx = J(), r = range(), to = r[1] || today(), T = A.trial(Jx, to), M = A.balances(Jx, to);
    const top = Jx.groups.filter(g => !g.parent), body = [];
    top.forEach(g => {
      const ids = new Set(A.descendants(Jx, g.id)), rows = T.rows.filter(x => ids.has(x.l.group));
      if (!rows.length) return;
      const net = A.r2(rows.reduce((a, x) => a + x.b, 0));
      body.push(`<tr style="background:var(--s2)"><td><b>${e(g.name)}</b></td><td class="r"><b>${net > 0 ? f0(net) : ''}</b></td><td class="r"><b>${net < 0 ? f0(-net) : ''}</b></td></tr>`);
      rows.sort((a, b) => (pathName(Jx, a.l.group) + a.l.name) < (pathName(Jx, b.l.group) + b.l.name) ? -1 : 1).forEach(x => body.push(`<tr style="cursor:pointer" onclick="${H('open', x.l.id)}"><td style="padding-left:24px">${e(x.l.name)}</td><td class="r">${x.b > 0 ? f0(x.b) : ''}</td><td class="r">${x.b < 0 ? f0(-x.b) : ''}</td></tr>`));
    });
    body.push(`<tr style="font-weight:700;background:var(--s2)"><td>Grand total</td><td class="r">${f0(T.dr)}</td><td class="r">${f0(T.cr)}</td></tr>`);
    return `<h1>Trial Balance</h1><div class="bar noprint"><label class="m">As at <input type="date" value="${to}" onchange="Books.per('custom');Books.set('to',this.value)"></label><button class="b1" onclick="Books.tbPrint()">Print</button><button onclick="Books.tbXls()">Excel</button></div><div class="card"><p>${T.diff === 0 ? '<b style="color:var(--g)">✔ Total debits equal total credits (' + f0(T.dr) + ').</b>' : '<b style="color:var(--r)">⚠ Debits and credits differ by ' + f0(Math.abs(T.diff)) + '.</b>'} <span class="m">As at ${to}. Every ledger balance is rebuilt from vouchers; there is no balancing figure.</span></p></div><div class="card" style="overflow:auto">${tbl(['Particulars', '#Debit', '#Credit'], body)}</div>`;
  };
  function tbRows() { const Jx = J(), r = range(), T = A.trial(Jx, r[1] || today()); return [['Ledger', 'Group', 'Debit', 'Credit'], ...T.rows.map(x => [x.l.name, pathName(Jx, x.l.group), x.b > 0 ? x.b : '', x.b < 0 ? -x.b : '']), ['Total', '', T.dr, T.cr]]; }
  function tbXls() { XLS('trial-balance', tbRows()); }
  function tbPrint() { const rows = tbRows().slice(1); PRINT('Trial Balance', tbl(['Ledger', 'Group', '#Debit', '#Credit'], rows.map(x => `<tr><td>${e(x[0])}</td><td class="m">${e(x[1])}</td><td class="r">${x[2] === '' ? '' : f0(x[2])}</td><td class="r">${x[3] === '' ? '' : f0(x[3])}</td></tr>`))); }

  /* ---------- Profit & Loss and Balance Sheet ---------- */
  function finData() {
    const Jx = J(), r = range(), from = r[0], to = r[1] || today(), P = A.balances(Jx, to, from), M = A.balances(Jx, to);
    const ledIn = gids => { const ids = new Set(gids.flatMap(g => A.descendants(Jx, g))); return Jx.ledgers.filter(l => ids.has(l.group)); };
    const inc = (l, X) => A.r2(-((X[l.id] || { dr: 0, cr: 0 }).dr - (X[l.id] || { dr: 0, cr: 0 }).cr)), ex = (l, X) => A.r2((X[l.id] || { dr: 0, cr: 0 }).dr - (X[l.id] || { dr: 0, cr: 0 }).cr);
    const sec = (gids, f) => ledIn(gids).map(l => ({ l, v: f(l, P) })).filter(x => Math.abs(x.v) >= .005);
    const sal = sec(['sal'], inc), dinc = sec(['dinc'], inc), cogs = sec(['cogs'], ex), dexp = sec(['dexp'], ex), iinc = sec(['iinc'], inc), iexp = sec(['iexp'], ex);
    const S = a => A.r2(a.reduce((x, y) => x + y.v, 0));
    const gp = A.r2(S(sal) + S(dinc) - S(cogs) - S(dexp)), np = A.r2(gp + S(iinc) - S(iexp));
    /* balance sheet */
    const sideOf = (gids, sign) => gids.map(g => { const gr = Jx.groups.find(x => x.id === g), kids = ledIn([g]).map(l => ({ l, v: A.r2(sign * (M[l.id] || { bal: 0 }).bal) })).filter(x => Math.abs(x.v) >= .005); return { g: gr, rows: kids, tot: S(kids) }; }).filter(x => x.rows.length);
    const cum = A.r2(-Jx.ledgers.filter(l => { const n = (Jx.groups.find(g => g.id === l.group) || {}).nature; return n === 'I' || n === 'E'; }).reduce((a, l) => a + (M[l.id] || { bal: 0 }).bal, 0));
    const liab = sideOf(['cap', 'loan', 'cl'], -1), assets = sideOf(['fa', 'ca', 'sus'], 1);
    const tl = A.r2(S(liab.map(x => ({ v: x.tot }))) + cum), ta = A.r2(S(assets.map(x => ({ v: x.tot }))));
    return { Jx, from, to, sal, dinc, cogs, dexp, iinc, iexp, gp, np, liab, assets, cum, tl, ta, S };
  }
  pages.finals = function () {
    const d = finData(), line = (x, depth) => `<tr style="cursor:pointer" onclick="${H('open', x.l.id)}"><td style="padding-left:${12 + (depth || 0) * 14}px">${e(x.l.name)}</td><td class="r">${f0(x.v)}</td></tr>`;
    const blk = (title, a, sign) => a.length ? `<tr><td colspan="2" class="m" style="padding-top:8px"><b>${title}</b></td></tr>${a.map(x => line(x, 1)).join('')}<tr style="font-weight:600"><td style="padding-left:12px">Total ${title.toLowerCase()}</td><td class="r">${f0(d.S(a))}</td></tr>` : '';
    const pl = `<table><tr><th>Profit &amp; Loss Account</th><th class="r">Amount (Rs)</th></tr>${blk('Sales accounts', d.sal)}${blk('Direct incomes', d.dinc)}${blk('Cost of goods sold', d.cogs)}${blk('Direct expenses', d.dexp)}<tr style="font-weight:700;background:var(--s2)"><td>Gross profit</td><td class="r ${d.gp < 0 ? 'bad' : ''}">${f0(d.gp)}</td></tr>${blk('Indirect incomes', d.iinc)}${blk('Indirect expenses', d.iexp)}<tr style="font-weight:700;background:var(--s2)"><td>Net profit</td><td class="r ${d.np < 0 ? 'bad' : ''}">${f0(d.np)}</td></tr></table>`;
    const bsSide = (title, a, extra, tot) => `<table><tr><th>${title}</th><th class="r">Amount (Rs)</th></tr>${a.map(x => `<tr style="background:var(--s2)"><td><b>${e(x.g.name)}</b></td><td class="r"><b>${f0(x.tot)}</b></td></tr>${x.rows.map(y => line(y, 1)).join('')}`).join('')}${extra || ''}<tr style="font-weight:700;background:var(--s2)"><td>Total</td><td class="r">${f0(tot)}</td></tr></table>`;
    const bs = `<div class="fa2">${bsSide('Liabilities', d.liab, `<tr><td style="padding-left:12px">Profit &amp; Loss A/c (profit to date)</td><td class="r">${f0(d.cum)}</td></tr>`, d.tl)}${bsSide('Assets', d.assets, '', d.ta)}</div>`;
    const ok = Math.abs(d.ta - d.tl) < .005;
    return `<h1>Final Accounts</h1><div class="bar noprint">${perBar()}<button class="b1" onclick="Books.finPrint()">Print</button><button onclick="Books.finXls()">Excel</button></div><div class="card"><p>${ok ? '<b style="color:var(--g)">✔ Balance sheet balances: assets ' + f0(d.ta) + ' = liabilities and capital ' + f0(d.tl) + '.</b>' : '<b style="color:var(--r)">⚠ Assets and liabilities differ by ' + f0(Math.abs(d.ta - d.tl)) + '. See Books Check.</b>'} <span class="m">Profit and loss: ${rangeText()}. Balance sheet: as at ${d.to}.</span></p></div><div class="card"><h3>Profit &amp; Loss</h3>${pl}</div><div class="card"><h3>Balance Sheet as at ${d.to}</h3>${bs}</div>`;
  };
  function finRows() {
    const d = finData(), R = [['Profit & Loss', 'Amount']], add = (t, a) => { if (!a.length) return; R.push([t, '']); a.forEach(x => R.push(['  ' + x.l.name, x.v])); R.push(['Total ' + t, d.S(a)]); };
    add('Sales accounts', d.sal); add('Direct incomes', d.dinc); add('Cost of goods sold', d.cogs); add('Direct expenses', d.dexp); R.push(['Gross profit', d.gp]); add('Indirect incomes', d.iinc); add('Indirect expenses', d.iexp); R.push(['Net profit', d.np], ['', ''], ['Balance Sheet as at ' + d.to, 'Amount'], ['Liabilities', '']);
    d.liab.forEach(x => { R.push([x.g.name, x.tot]); x.rows.forEach(y => R.push(['  ' + y.l.name, y.v])); }); R.push(['  Profit & Loss A/c (profit to date)', d.cum], ['Total liabilities and capital', d.tl], ['Assets', '']);
    d.assets.forEach(x => { R.push([x.g.name, x.tot]); x.rows.forEach(y => R.push(['  ' + y.l.name, y.v])); }); R.push(['Total assets', d.ta]); return R;
  }
  function finXls() { XLS('final-accounts', finRows()); }
  function finPrint() { PRINT('Final Accounts', tbl(['Particulars', '#Amount'], finRows().slice(1).map(r => `<tr${/^(Total|Gross|Net|Liabilities|Assets|Balance)/.test(r[0]) ? ' style="font-weight:700"' : ''}><td style="white-space:pre">${e(r[0])}</td><td class="r">${r[1] === '' ? '' : f0(r[1])}</td></tr>`))); }

  /* ---------- Books Check ---------- */
  pages.acproof = function () {
    const Jx = J(), R = A.check(D, Jx), bad = R.filter(x => x.st === 'bad').length, wn = R.filter(x => x.st === 'warn').length, ok = R.filter(x => x.st === 'ok').length;
    const tag = { ok: '<span class="tag s">Agrees</span>', warn: '<span class="tag o">Review</span>', bad: '<span class="tag" style="background:#fde2e2;color:#b42318">Error</span>' };
    return `<h1>Books Check</h1><div class="card"><p>${bad ? `<b style="color:var(--r)">${bad} check(s) do not agree.</b>` : wn ? '<b>No errors; some items need review.</b>' : '<b style="color:var(--g)">The double-entry books agree with your records.</b>'} ${ok} of ${R.length} agree. ${Jx.vouchers.length} vouchers, ${Jx.ledgers.length} ledgers. As of ${today()}.</p><p class="m">Each check adds your records up a second, independent way and compares. Nothing is changed by this page.</p></div><div class="card">${R.map(r => `<div style="padding:12px 0;border-bottom:1px solid var(--bd)"><div style="display:flex;justify-content:space-between;gap:12px"><b>${e(r.name)}</b>${tag[r.st]}</div>${r.money ? `<div class="m" style="margin-top:4px">Expected ${f0(r.exp)} · Actual ${f0(r.act)} · Difference <b class="${Math.abs(r.d) > .5 ? 'bad' : ''}">${f0(r.d)}</b></div>` : `<div class="m" style="margin-top:4px">${r.act ? r.act + ' item(s) found' : 'Nothing found'}</div>`}${r.hint ? `<div class="m" style="font-size:12px;margin-top:2px">${e(r.hint)}</div>` : ''}${r.items.slice(0, 20).map(i => `<div class="m" style="margin-top:5px">• ${e(i)}</div>`).join('')}${r.items.length > 20 ? `<div class="m">…and ${r.items.length - 20} more</div>` : ''}</div>`).join('')}</div>`;
  };

  function set(k, v, keepFocus) { st[k] = v; const id = k === 'q' ? 'lq' : k === 'vq' ? 'vq' : ''; go(); if (keepFocus && id) { const el = document.getElementById(id); if (el) { el.focus(); el.setSelectionRange(v.length, v.length); } } }
  function per(v) { st.per = v; if (v === 'custom' && !st.from) { st.from = range()[0] || today().slice(0, 4) + '-01-01'; st.to = st.to || today(); } go(); }
  return { A, st, J, fm, f0, side, H, enc, range, perBar, rangeText, pathName, gname, lname, groupOptions, open, vch: vchOpen, delCash, delJournal, setLedger, ledgerForm, ledgerDel, groupForm, groupDel, catForm, catDel, ensureCats, allXls, ledXls, ledPrint, dbXls, tbXls, tbPrint, finXls, finPrint, set, per, PRINT, XLS, xferLine };
})();
window.Books = Books;
