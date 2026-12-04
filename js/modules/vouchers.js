/* Gem ERP :: modules/vouchers.js
   Voucher entry like Tally Prime: Payment (F5), Receipt (F6), Contra (F4) and Journal (F7). Every voucher shows its
   debit and credit while you type and cannot be saved unless they are equal. Receipts and payments for customers,
   suppliers and cutters also settle their oldest unpaid invoices, purchases or jobs, so the documents stay right. */
const Vch = (function () {
  const A = GemAcct, B = Books, f0 = B.f0;
  const dr = (n) => Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const opt = (Jx, filter) => Jx.ledgers.filter(filter).sort((a, b) => (B.pathName(Jx, a.group) + a.name) < (B.pathName(Jx, b.group) + b.name) ? -1 : 1);
  const grouped = (Jx, list, sel) => { const m = {}; list.forEach(l => (m[B.pathName(Jx, l.group)] = m[B.pathName(Jx, l.group)] || []).push(l)); return Object.keys(m).map(g => `<optgroup label="${e(g)}">${m[g].map(l => `<option value="${e(l.id)}" ${l.id === sel ? 'selected' : ''}>${e(l.name)}</option>`).join('')}</optgroup>`).join(''); };
  const docsFor = (kind, party) => (kind === 'In' ? D.sales.filter(x => x.party === party) : [...D.purchases, ...D.jobs].filter(x => x.party === party)).map(x => ({ x, due: A.r2((x.items ? A.saleTotal(x) : x.cost) - (x.paid || 0)) })).filter(o => o.due > 0.004).sort((a, b) => a.x.date < b.x.date ? -1 : a.x.date > b.x.date ? 1 : 0);
  const docName = x => x.no || ('Purchase ' + ((S(x.stone) || {}).code || ''));

  /* pay or receive against a party: settles oldest documents first, any extra stays on account */
  function settle(kind, party, amt, acct, date, desc) {
    const vg = uid(), vno = GemAcct.stamp(D, kind, desc).vno; let rest = A.r2(amt);
    docsFor(kind, party).forEach(o => { if (rest <= 0) return; const p = Math.min(o.due, rest); o.x.paid = A.r2((o.x.paid || 0) + p); rest = A.r2(rest - p); cb(kind, acct, desc + ' – ' + docName(o.x), p, date, o.x.id, { vgrp: vg, vno, settles: o.x.id }); });
    if (rest > 0) cb(kind, acct, desc + ' (on account)', rest, date, party, { vgrp: vg, vno });
    return vno;
  }

  function menu(a) {
    const T = [['Payment', 'F5', 'Money paid out: suppliers, expenses, drawings'], ['Receipt', 'F6', 'Money received: customers, capital, other income'], ['Contra', 'F4', 'Cash to bank, bank to bank'], ['Journal', 'F7', 'Adjustments between ledgers (no cash)']];
    DD.show(a, `<div class="ddh"><b>New voucher</b></div>${T.map(x => `<button class="ddi" onclick="DD.close();Vch.${x[0].toLowerCase()}()"><span><b>${x[0]}</b><small>${x[2]}</small></span><kbd>${x[1]}</kbd></button>`).join('')}`, { cls: 'wide' });
  }

  /* ----- Receipt and Payment ----- */
  function cashVoucher(kind, pre) {
    pre = pre || {};
    if (window.__ro) return toast('View-only access.');
    const Jx = B.J(), In = kind === 'In', acc = A.acList(D);
    const lstAll = opt(Jx, l => !l.acct && l.id !== 'susp'), d = $('#dlg'); d.className = '';
    d.innerHTML = `<h3>${In ? 'Receipt voucher' : 'Payment voucher'}</h3><p class="m">${In ? 'Money coming in: debit the cash or bank account, credit the ledger it came from.' : 'Money going out: debit the ledger it was for, credit the cash or bank account.'}</p><div class="g"><label>Date<input id="vd" type="date" value="${pre.date || today()}"></label>${In ? `<label id="vacw">Received into<select id="va">${acc.map(a => `<option ${a === pre.acct ? 'selected' : ''}>${e(a)}</option>`).join('')}</select></label>` : ''}<label>${In ? 'Received from (ledger)' : 'Paid to (ledger)'}<select id="vl"><option value="">Choose…</option>${grouped(Jx, lstAll, pre.led)}</select></label><label>Amount (Rs)<input id="vm" type="number" step="any" value="${pre.amt || ''}"></label><label>Reference (cheque no, slip no)<input id="vr" value=""></label><label>Narration<input id="vn" value="${e(pre.narr || '')}"></label>${In ? `<label>How<select id="vmode" class="nopick"><option value="">Cash / bank transfer now</option><option value="chq">By cheque (post-dated allowed)</option></select></label><label class="vck" style="display:none">Cheque no<input id="vcn"></label><label class="vck" style="display:none">Cheque bank<input id="vcb"></label><label class="vck" style="display:none">Cheque date<input id="vcd" type="date" value="${today()}"></label>` : ''}</div>${In ? '' : PM.html('vpm', { acct: pre.acct })}<div id="vp" class="card" style="margin-top:10px"></div><div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button class="b1" id="ok">Save voucher</button></div>`;
    const g = id => $('#' + id), prev = () => {
      const lid = g('vl').value, amt = +g('vm').value || 0, ps = In ? null : PM.read('vpm'), a = In ? g('va').value : ps.m === 'acct' ? ps.acct : ps.m === 'own' ? 'Cheques issued (PDC)' : 'Cheques in hand', L = Jx.LM[lid];
      let h = '';
      if (!lid || !(amt > 0)) h = '<span class="m">Enter the ledger and amount to see the entry.</span>';
      else {
        const left = In ? [['Dr', a, amt]] : [['Dr', L.name, amt]], right = In ? [['Cr', L.name, amt]] : [['Cr', a, amt]];
        h = tbl(['Particulars', '#Debit', '#Credit'], [...left.map(x => `<tr><td>Dr &nbsp;${e(x[1])}</td><td class="r">${dr(x[2])}</td><td></td></tr>`), ...right.map(x => `<tr><td>&nbsp;&nbsp;To ${e(x[1])}</td><td></td><td class="r">${dr(x[2])}</td></tr>`)]);
        if (L.party) {
          const k = D.parties.find(p => p.id === L.party) || {}, docs = docsFor(In ? 'In' : 'Out', L.party);
          if ((In && k.type === 'Customer') || (!In && (k.type === 'Supplier' || k.type === 'Cutter'))) {
            let rest = amt; const used = [];
            docs.forEach(o => { if (rest <= 0) return; const p = Math.min(o.due, rest); used.push(docName(o.x) + ' ' + dr(p) + (p < o.due ? ' (part)' : ' (paid in full)')); rest = A.r2(rest - p); });
            h += `<p class="m" style="margin-top:8px">${docs.length ? 'Open ' + (In ? 'invoices' : 'purchases and jobs') + ': ' + dr(docs.reduce((s, o) => s + o.due, 0)) + '. ' : 'Nothing outstanding. '}${used.length ? 'This settles: ' + e(used.join('; ')) + '.' : ''}${rest > 0 ? ' ' + dr(rest) + ' is kept on account (' + (In ? 'advance from the customer' : 'advance paid') + ').' : ''}</p>`;
          }
        }
        if (In && g('vmode').value && L.party) { const hand = D.chq.filter(k => k.party === L.party && k.type === (In ? 'Received' : 'Issued') && k.status === 'Pending'); h += `<p class="m" style="margin-top:8px">By cheque the entry is: Dr ${In ? 'Cheques in hand' : e(L.name)}, Cr ${In ? e(L.name) : 'Cheques issued (PDC)'}. The bank moves only when you clear the cheque.${hand.length ? ' Cheques already ' + (In ? 'in hand' : 'issued') + ': ' + hand.map(k => e(k.no) + ' ' + dr(k.amt) + ' (' + k.date + ')').join(', ') + '.' : ''}</p>`; }
        if (!In && ps.m === 'acct') { const bal = (A.balances(Jx)['a:' + a] || { bal: 0 }).bal; if (bal < amt) h += `<p class="bad" style="margin-top:6px">⚠ ${e(a)} has only ${dr(bal)}; this will take it negative.</p>`; }
      }
      g('vp').innerHTML = h;
    };
    ['vl', 'vm', 'va'].forEach(i => { if (g(i)) { g(i).oninput = prev; g(i).onchange = prev; } });
    if (In) g('vmode').onchange = () => { const q = !!g('vmode').value; d.querySelectorAll('.vck').forEach(x => x.style.display = q ? '' : 'none'); g('vacw').style.display = q ? 'none' : ''; prev(); };
    else PM.bind('vpm', { amount: () => +g('vm').value || 0, drName: () => (Jx.LM[g('vl').value] || {}).name || 'the ledger', setAmount: v => { g('vm').value = v || ''; g('vm').readOnly = true; }, unlock: () => { g('vm').readOnly = false; }, onChange: () => prev(), payee: '' });
    prev();
    g('ok').onclick = () => {
      const ps = In ? null : PM.read('vpm'), lid = g('vl').value, amt = A.r2(ps && ps.m === 'endorse' ? ps.total : +g('vm').value || 0), a = In ? g('va').value : ps.acct, date = g('vd').value, L = Jx.LM[lid];
      if (!date) return alert('Choose a date.'); if (!lid) return alert('Choose the ledger.'); if (!(amt > 0)) return alert(ps && ps.m === 'endorse' ? 'Tick the customer cheques to give.' : 'Enter an amount above zero.');
      if (locked(date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.');
      const desc = (g('vn').value.trim() || (In ? 'Receipt from ' : 'Payment to ') + L.name) + (g('vr').value.trim() ? ' [' + g('vr').value.trim() + ']' : '');
      if (!In && ps.m !== 'acct') {
        const bad = PM.check(ps, amt); if (bad) return alert(bad);
        const cs = PM.issue(ps, { party: L.party || undefined, led: L.party ? undefined : lid, payee: L.party ? L.name : (ps.payee || L.name), amt, date, links: [], alloc: pre.lot ? [{ lot: pre.lot, amt }] : [], note: desc });
        save(); d.close(); go(); return toast(PM.label(ps, cs) + ' recorded. ' + (ps.m === 'own' ? 'The bank moves when you clear it in Cheques.' : 'No bank entry is needed.'));
      }
      if (!In && !chk(a, amt)) return;
      if (In && g('vmode').value) {
        if (!L.party) return alert('Cheques are recorded against a customer, supplier or other party. Choose a party ledger.');
        if (!g('vcn').value.trim()) return alert('Enter the cheque number.');
        const L1 = [{ no: g('vcn').value.trim(), bank: g('vcb').value.trim(), amt, date: g('vcd').value || date }], bad = chqRowsBad(L1, L.party, In ? 'Received' : 'Issued'); if (bad) return alert(bad);
        chqCreate(L1, L.party, In ? 'Received' : 'Issued', a, []); save(); d.close(); go(); return toast('Cheque ' + L1[0].no + ' recorded. It posts when you clear it in Cheques.');
      }
      let vno;
      const pt = L.party ? D.parties.find(p => p.id === L.party) : null;
      if (pt && ((In && pt.type === 'Customer') || (!In && (pt.type === 'Supplier' || pt.type === 'Cutter')))) vno = settle(In ? 'In' : 'Out', pt.id, amt, a, date, desc);
      else if (pt) { vno = GemAcct.stamp(D, kind, desc).vno; cb(kind, a, desc, amt, date, pt.id, { vno, manual: true, lot: pre.lot }); }
      else { vno = GemAcct.stamp(D, kind, desc).vno; cb(kind, a, desc, amt, date, '', { vno, manual: true, led: lid }); }
      log((In ? 'Receipt ' : 'Payment ') + vno + ' ' + rs(amt) + ' ' + L.name); save(); d.close(); go(); toast((In ? 'Receipt ' : 'Payment ') + vno + ' saved.');
    };
    d.showModal();
  }

  /* ----- Journal ----- */
  function journal(pre) {
    if (window.__ro) return toast('View-only access.');
    const Jx = B.J(), L = opt(Jx, l => !l.acct), d = $('#dlg'); d.className = '';
    const row = (i, p) => `<tr data-r="${i}"><td><select class="jt"><option ${p && p.cr ? '' : 'selected'}>Dr</option><option ${p && p.cr ? 'selected' : ''}>Cr</option></select></td><td><select class="jl"><option value="">Ledger…</option>${grouped(Jx, L, p && p.l)}</select></td><td><input class="ja" type="number" step="any" value="${p ? (p.dr || p.cr || '') : ''}" style="width:130px"></td><td><button class="sm" onclick="this.closest('tr').remove();Vch.jsum()">✕</button></td></tr>`;
    d.innerHTML = `<h3>Journal voucher</h3><p class="m">Move value between ledgers without cash. Debits must equal credits. Example: write off a bad debt: debit Bad debts, credit the customer.</p><div class="g"><label>Date<input id="jd" type="date" value="${today()}"></label><label>Narration<input id="jn"></label></div><table id="jt" style="margin-top:8px"><tr><th>Dr / Cr</th><th>Ledger</th><th>Amount</th><th></th></tr>${(pre || [{}, {}]).map((p, i) => row(i, p)).join('')}</table><div class="bar"><button class="sm" id="jadd">+ Line</button></div><div id="jsum" class="card" style="margin-top:8px"></div><div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button class="b1" id="ok">Save journal</button></div>`;
    let n = 10; $('#jadd').onclick = () => { $('#jt').insertAdjacentHTML('beforeend', row(n++, null)); bind(); };
    function bind() { d.querySelectorAll('#jt select,#jt input').forEach(x => { x.oninput = jsum; x.onchange = jsum; }); jsum(); }
    function read() { return [...d.querySelectorAll('#jt tr[data-r]')].map(r => { const t = r.querySelector('.jt').value, a = A.r2(+r.querySelector('.ja').value || 0), l = r.querySelector('.jl').value; return { l, dr: t === 'Dr' ? a : 0, cr: t === 'Cr' ? a : 0 }; }).filter(x => x.l || x.dr || x.cr); }
    function jsum() { const L2 = read(), D1 = A.r2(L2.reduce((a, x) => a + x.dr, 0)), C1 = A.r2(L2.reduce((a, x) => a + x.cr, 0)), diff = A.r2(D1 - C1); $('#jsum').innerHTML = `<div style="display:flex;gap:20px;flex-wrap:wrap"><span>Total debit <b>${dr(D1)}</b></span><span>Total credit <b>${dr(C1)}</b></span><span>${Math.abs(diff) < .005 && D1 > 0 ? '<b style="color:var(--g)">✔ Balanced</b>' : `<b class="bad">Difference ${dr(Math.abs(diff))} (${diff > 0 ? 'credit' : 'debit'} needed)</b>`}</span></div>`; }
    window.Vch.jsum = jsum; bind();
    $('#ok').onclick = () => {
      const v = { date: $('#jd').value, lines: read() }, msg = A.validJournal(v, Jx); if (msg) return alert(msg);
      if (locked(v.date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.');
      D.vch = D.vch || []; const no = GemAcct.nextNo(D, 'JV'); D.vch.push({ id: uid(), no, date: v.date, narr: $('#jn').value.trim(), lines: v.lines, by: (window.Me && Me.email) || '' }); log('Journal ' + no); save(); d.close(); go(); toast('Journal ' + no + ' saved.');
    };
    d.showModal();
  }

  pages.vouchers = function () {
    const Jx = B.J(), recent = Jx.vouchers.filter(v => v.type !== 'Opening').slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.seq - a.seq).slice(0, 30);
    const T = [['Payment', 'F5', 'Pay a supplier, an expense or drawings', 'payment'], ['Receipt', 'F6', 'Receive from a customer, investor or other income', 'receipt'], ['Contra', 'F4', 'Move money between cash and bank accounts', 'contra'], ['Journal', 'F7', 'Adjust ledgers without cash: write-offs, corrections', 'journal']];
    return `<h1>Vouchers</h1><div class="hubgrid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin-bottom:14px">${T.map(x => `<button class="card" style="text-align:left;cursor:pointer" onclick="Vch.${x[3]}()"><b>${x[0]} <kbd>${x[1]}</kbd></b><div class="m">${x[2]}</div></button>`).join('')}<button class="card" style="text-align:left;cursor:pointer" onclick="saleForm()"><b>Sales <kbd>F8</kbd></b><div class="m">Invoice a customer (stock, income and debtor posted together)</div></button><button class="card" style="text-align:left;cursor:pointer" onclick="buyForm()"><b>Purchase <kbd>F9</kbd></b><div class="m">Buy a stone from a supplier</div></button></div><div class="card"><h3>Latest vouchers</h3>${tbl(['Date', 'Type', 'No', 'Particulars', '#Amount'], recent.map(v => `<tr style="cursor:pointer" onclick="Books.vch('${v.id}')"><td>${v.date}</td><td>${v.type}</td><td>${e(v.no || '')}</td><td>${e((v.narr || '').slice(0, 70))}</td><td class="r">${f0(v.lines.reduce((a, x) => a + x.dr, 0))}</td></tr>`))}<p class="m" style="margin-top:8px"><a href="#daybook">Open the Day Book</a> for every voucher.</p></div>`;
  };

  document.addEventListener('keydown', ev => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || document.querySelector('dialog[open]')) return;
    const m = { F4: contra, F5: () => cashVoucher('Out'), F6: () => cashVoucher('In'), F7: () => journal(), F8: () => typeof saleForm == 'function' && saleForm(), F9: () => typeof buyForm == 'function' && buyForm() }[ev.key];
    if (m) { ev.preventDefault(); try { m(); } catch (x) { toast('Could not open that voucher.'); } }
  });
  function contra() { xferForm(); }
  return { menu, payment: () => cashVoucher('Out'), receipt: () => cashVoucher('In'), cashVoucher, contra, journal, settle, docsFor, jsum: () => { } };
})();
window.Vch = Vch;
