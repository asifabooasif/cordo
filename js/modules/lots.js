/* Gem ERP :: modules/lots.js
   Lot-wise purchasing and stock, with investors funding part of a lot.
   Buy stones: Single stone or Lot (categories with carats, rate per carat and amount; total at the bottom). For both you
   say who paid: company accounts ("Paid from") and investors (paid the supplier directly, or money received into an account).
   Each investor has an agreed profit share %. When stones of the lot are sold, the investor is credited their share of the
   profit (or loss); their capital is released in proportion to the cost sold. Everything posts as double-entry vouchers. */
const lotById = id => (D.lots || []).find(l => l.id === id) || null;
const lotNoById = id => { const l = lotById(id); return l ? l.no : ''; };
const lotNo = s => lotNoById(s && s.lotId);
const m2 = n => Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2x = n => Math.round((+n || 0) * 100) / 100;
/* split an amount over weights so the parts add up exactly */
function splitAmt(total, w) { const sw = w.reduce((a, x) => a + x, 0) || 1; let left = r2x(total), out = []; w.forEach((x, i) => { const p = i === w.length - 1 ? left : r2x(total * x / sw); out.push(p); left = r2x(left - p); }); return out; }
const LT = { q: '', from: '', to: '', sup: '', cat: '', st: '', id: '' };

/* ---------------- buy stones: single or lot ---------------- */
function buyForm() {
  if (typeof myRole == 'function' && !['owner', 'manager'].includes(myRole())) return deny();
  if (window.__ro) return toast('View-only access.');
  if (!pOpts('Supplier').length) return alert('Add a supplier first (Parties → + Supplier).');
  const d = $('#dlg'); d.className = ''; d.style.width = 'min(1000px,96vw)';
  const accs = AC(), invs = pOpts('Investor'), opts = (a, sel) => a.map(o => `<option value="${e(o.v ?? o)}" ${(o.v ?? o) === sel ? 'selected' : ''}>${e(o.t ?? o)}</option>`).join('');
  d.innerHTML = `<h3>Buy stones</h3>
  <div class="g"><label>Buying as<select id="bk" class="nopick"><option value="lot">Lot (several categories bought together)</option><option value="single">Single stone</option></select></label><label>Supplier<select id="bs">${opts(pOpts('Supplier'))}</select></label><label>Date<input id="bd" type="date" value="${today()}"></label><label id="bnl">Lot reference (optional note)<input id="bn" placeholder="e.g. Ratnapura rough, 2 bags"></label></div>
  <h4 style="margin:12px 0 4px" id="bh">Categories in this lot</h4>
  <div style="overflow:auto"><table id="bt"><tr><th>Category (gem type)</th><th>Shape</th><th class="r">Carats</th><th class="r">Rate per ct (Rs)</th><th class="r">Amount (Rs)</th><th class="r">Sell price / ct</th><th></th></tr></table></div>
  <div class="bar"><button class="sm" id="badd">+ Add category</button><span id="btot" class="m" style="margin-left:auto"></span></div>
  <div class="g" id="bsingle" style="display:none"><label>Colour<input id="bcol"></label><label>Origin<input id="bor"></label><label>Treatment<select id="btr">${opts(TREAT)}</select></label><label>Certificate no.<input id="bce"></label><label>Selling price total (Rs)<input id="bsp" type="number" step="any"></label></div>
  <h4 style="margin:14px 0 4px">Paid from (company accounts)</h4>
  <div style="overflow:auto"><table id="bp"><tr><th>Account</th><th class="r">Amount paid to supplier (Rs)</th><th>Note / reference</th><th></th></tr></table></div>
  <div class="bar"><button class="sm" id="bpadd">+ Another account</button><span class="m">Leave empty if nothing was paid now: the supplier is owed the balance.</span></div>
  ${chqRowsHtml('ckB', 'Issued').replace('Our cheques (post-dated allowed)', 'Our cheques to the supplier (post-dated allowed)')}
  ${PM.html('bpe', { modes: ['endorse'], title: 'Customer cheques given to the supplier' })}
  <h4 style="margin:14px 0 4px">Investors funding this purchase</h4>
  <div style="overflow:auto"><table id="bi"><tr><th>Investor</th><th class="r">Amount (Rs)</th><th class="r">Profit share %</th><th>How the money reached the supplier</th><th>Account</th><th></th></tr></table></div>
  <div class="bar"><button class="sm" id="biadd">+ Add investor</button><span class="m">Profit share % left blank = their share of the money put in. The company keeps the rest.</span></div>
  <div class="card" id="bsum" style="margin-top:10px"></div>
  <div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button class="b1" id="ok">Save purchase</button></div>`;
  const q = (s, r) => (r || d).querySelector(s), qa = (s, r) => [...(r || d).querySelectorAll(s)], num = el => +(el && el.value) || 0;
  const typeSel = () => `<select class="ln-t">${opts(TYPES)}</select>`, shapeSel = def => `<select class="ln-s">${opts(SHAPES, def)}</select>`;
  function addLine() { const single = q('#bk').value === 'single'; q('#bt').insertAdjacentHTML('beforeend', `<tr class="lotrow ln"><td>${typeSel()}</td><td>${shapeSel(single ? 'Oval' : 'Parcel')}</td><td><input class="ln-c" type="number" step="any"></td><td><input class="ln-r" type="number" step="any"></td><td><input class="ln-a" type="number" step="any"></td><td><input class="ln-p" type="number" step="any"></td><td>${single ? '' : '<button class="sm ln-x" type="button">✕</button>'}</td></tr>`); }
  function addPay() { q('#bp').insertAdjacentHTML('beforeend', `<tr class="lotrow py"><td><select class="py-a">${opts(accs)}</select></td><td><input class="py-m" type="number" step="any"></td><td><input class="py-n"></td><td><button class="sm py-x" type="button">✕</button></td></tr>`); }
  function addInv() { if (!invs.length) return alert('Add an investor first (Investors → + Add investor).'); q('#bi').insertAdjacentHTML('beforeend', `<tr class="lotrow iv"><td><select class="iv-p">${opts(invs)}</select></td><td><input class="iv-m" type="number" step="any"></td><td><input class="iv-s" type="number" step="any" placeholder="auto"></td><td><select class="iv-h nopick"><option value="direct">Investor paid the supplier directly</option><option value="bank">Investor gave me the money (into an account)</option></select></td><td><select class="iv-a nopick">${opts(accs)}</select></td><td><button class="sm iv-x" type="button">✕</button></td></tr>`); }
  function read() {
    const single = q('#bk').value === 'single';
    const lines = qa('tr.ln').map(r => { let c = num(q('.ln-c', r)), rate = num(q('.ln-r', r)), a = num(q('.ln-a', r)); if (!a && c && rate) a = r2x(c * rate); return { type: q('.ln-t', r).value, shape: q('.ln-s', r).value, carats: c, rate: rate || (c && a ? r2x(a / c) : 0), amt: r2x(a), sp: num(q('.ln-p', r)) }; });
    const C = r2x(lines.reduce((a, x) => a + x.amt, 0));
    const pays = qa('tr.py').map(r => ({ acct: q('.py-a', r).value, amt: r2x(num(q('.py-m', r))), note: q('.py-n', r).value.trim() })).filter(x => x.amt > 0);
    const fund = qa('tr.iv').map(r => { const amt = r2x(num(q('.iv-m', r))), raw = q('.iv-s', r).value; return { inv: q('.iv-p', r).value, amt, pct: raw === '' ? (C ? r2x(amt / C * 100) : 0) : +raw, auto: raw === '', mode: q('.iv-h', r).value, acct: q('.iv-a', r).value }; }).filter(x => x.amt > 0);
    return { single, lines, C, pays, fund };
  }
  function sum() {
    if (!q('#bk')) return;
    const v = read(), ckT = chqRowsRead('ckB').reduce((a, x) => a + x.amt, 0) + ((PM.read('bpe') || {}).total || 0), paid = v.pays.reduce((a, x) => a + x.amt, 0), direct = v.fund.filter(f => f.mode === 'direct').reduce((a, f) => a + f.amt, 0), bank = v.fund.filter(f => f.mode === 'bank').reduce((a, f) => a + f.amt, 0), invT = direct + bank;
    const ct = v.lines.reduce((a, x) => a + x.carats, 0), spaid = paid + direct, rem = r2x(v.C - spaid - ckT), pctT = v.fund.reduce((a, f) => a + f.pct, 0), co = r2x(paid - bank);
    q('#btot').innerHTML = `Total <b>${ct.toFixed(2)} ct</b> · average ${ct ? m2(v.C / ct) : '0.00'} per ct · <b>Total cost Rs ${m2(v.C)}</b>`;
    q('#bsum').innerHTML = `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px"><div><small class="m">Total cost</small><br><b>Rs ${m2(v.C)}</b></div><div><small class="m">Company's own money</small><br><b>Rs ${m2(co)}</b> <span class="m">${v.C ? (co / v.C * 100).toFixed(1) : 0}% of cost</span></div><div><small class="m">Investors' money</small><br><b>Rs ${m2(invT)}</b> <span class="m">${v.C ? (invT / v.C * 100).toFixed(1) : 0}%</span></div><div><small class="m">Paid to supplier now</small><br><b>Rs ${m2(spaid)}</b></div><div><small class="m">Still owed to supplier</small><br><b class="${rem < 0 ? 'bad' : ''}">Rs ${m2(rem)}</b>${ckT ? ` <span class="m">after cheques ${m2(ckT)}</span>` : ''}</div><div><small class="m">Profit shares</small><br><b>Investors ${pctT.toFixed(2)}%</b> · company ${(100 - pctT).toFixed(2)}%</div></div>${rem < -0.005 ? '<p class="bad">⚠ More paid than the cost of the stones.</p>' : ''}${pctT > 100.01 ? '<p class="bad">⚠ Investor profit shares add up to more than 100%.</p>' : ''}${co < -0.005 ? '<p class="m">Investors gave more into the account than you paid out; the difference stays in the account.</p>' : ''}`;
  }
  function mode() {
    if (!q('#bk')) return;
    const single = q('#bk').value === 'single';
    q('#bh').textContent = single ? 'The stone' : 'Categories in this lot'; q('#bsingle').style.display = single ? '' : 'none'; q('#badd').style.display = single ? 'none' : ''; q('#bnl').style.display = single ? 'none' : '';
    qa('tr.ln').forEach((r, i) => { if (single && i > 0) r.remove(); }); if (!qa('tr.ln').length) addLine();
    if (single) { const r = q('tr.ln'); const sh = q('.ln-s', r); sh.value = 'Oval'; const x = r.querySelector('.ln-x'); if (x) x.remove(); }
    sum();
  }
  d.addEventListener('input', sum); d.addEventListener('change', ev => { if (!q('#bk')) return; if (ev.target.id === 'bk') mode(); sum(); });
  d.onclick = ev => { if (!q('#bk')) return; const t = ev.target; if (t.id === 'badd') { addLine(); sum(); } else if (t.id === 'bpadd') { addPay(); } else if (t.id === 'biadd') { addInv(); sum(); } else if (t.classList.contains('ln-x') || t.classList.contains('py-x') || t.classList.contains('iv-x')) { t.closest('tr').remove(); sum(); } };
  /* amount and rate follow each other */
  d.addEventListener('input', ev => { if (!q('#bk')) return; const r = ev.target.closest('tr.ln'); if (!r) return; const c = num(q('.ln-c', r)); if (ev.target.classList.contains('ln-r')) q('.ln-a', r).value = c && num(ev.target) ? r2x(c * num(ev.target)) : ''; else if (ev.target.classList.contains('ln-a') || ev.target.classList.contains('ln-c')) { const a = num(q('.ln-a', r)), rt = num(q('.ln-r', r)); if (ev.target.classList.contains('ln-a')) q('.ln-r', r).value = c && a ? r2x(a / c) : ''; else if (rt) q('.ln-a', r).value = r2x(c * rt); } sum(); });
  addLine(); addLine(); addPay(); PM.bind('bpe', { drName: () => P0(q('#bs').value) + ' (supplier)' }); mode(); sum();
  q('#ok').onclick = () => {
    const v = read(), date = q('#bd').value, party = q('#bs').value, single = v.single;
    if (!date) return alert('Choose the date.'); if (locked(date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.');
    const lines = v.lines.filter(x => x.amt > 0 || x.carats > 0);
    if (!lines.length) return alert('Enter at least one category with carats and an amount.');
    if (lines.some(x => !(x.carats > 0))) return alert('Every category needs its carats.'); if (lines.some(x => !(x.amt > 0))) return alert('Every category needs a rate or an amount.');
    const C = r2x(lines.reduce((a, x) => a + x.amt, 0)), paid = v.pays.reduce((a, x) => a + x.amt, 0), direct = v.fund.filter(f => f.mode === 'direct').reduce((a, f) => a + f.amt, 0), pctT = v.fund.reduce((a, f) => a + f.pct, 0);
    const CK = chqRowsRead('ckB'), EN = PM.read('bpe') || { ids: [], total: 0, sel: [] }, ckT = CK.reduce((a, x) => a + x.amt, 0) + EN.total;
    if (CK.length) { const bad = chqRowsBad(CK, party, 'Issued'); if (bad) return alert(bad); }
    if (ckT && paid + direct + ckT > C + 0.005) return alert('Payments and cheques (' + m2(paid + direct + ckT) + ') are more than the cost (' + m2(C) + ').');
    if (paid + direct > C + 0.005) return alert('You entered more than the cost of the stones (paid ' + m2(paid + direct) + ' against cost ' + m2(C) + ').');
    if (pctT > 100.01) return alert('Investor profit shares add up to ' + pctT.toFixed(2) + '%. They cannot pass 100%.');
    if (new Set(v.fund.map(f => f.inv)).size !== v.fund.length) return alert('Each investor can appear once. Add their amounts together.');
    const inb = {}; v.fund.filter(f => f.mode === 'bank').forEach(f => inb[f.acct] = (inb[f.acct] || 0) + f.amt);
    for (const p of v.pays) { const bal = (bals()[p.acct] || 0) + (inb[p.acct] || 0); if (bal < p.amt && !confirm(p.acct + ' balance is only ' + rs(bal) + '. Continue and go negative?')) return; }
    const useLot = !single || v.fund.length > 0, lot = useLot ? { id: uid(), no: GemAcct.nextNo(D, single ? 'SGL' : 'LOT'), kind: single ? 'single' : 'lot', date, party, note: single ? '' : q('#bn').value.trim(), lines: [], cost: C, fund: [] } : null;
    const P = [];
    lines.forEach(l => {
      const s = { id: uid(), code: nextCode(), status: 'In stock', supplier: party, date, type: l.type, shape: l.shape, carats: l.carats, cost: l.amt, price: single ? num(q('#bsp')) : r2x((l.sp || 0) * l.carats), color: single ? q('#bcol').value : '', origin: single ? q('#bor').value : '', treatment: single ? q('#btr').value : TREAT[0], cert: single ? q('#bce').value : '' };
      if (lot) s.lotId = lot.id; D.stones.push(s);
      const p = { id: uid(), no: GemAcct.nextNo(D, 'PUR'), date, party, stone: s.id, cost: l.amt, paid: 0 }; if (lot) p.lotId = lot.id; D.purchases.push(p); P.push(p);
      if (lot) lot.lines.push({ id: uid(), type: l.type, shape: l.shape, carats: l.carats, rate: l.rate, amt: l.amt, stone: s.id, purchase: p.id });
    });
    const ref = lot ? lot.no : (S(P[0].stone).code), w = P.map(p => p.cost);
    /* investors who handed money to the company */
    v.fund.filter(f => f.mode === 'bank').forEach(f => cb('In', f.acct, 'Funding from ' + P0(f.inv) + ' for ' + ref, f.amt, date, f.inv, { lot: lot.id, fund: true }));
    /* company payments, spread over the categories */
    v.pays.forEach(p => { const parts = splitAmt(p.amt, w), vg = uid(), vno = GemAcct.stamp(D, 'Out', 'x').vno; parts.forEach((x, i) => { if (x > 0) { cb('Out', p.acct, 'Purchase ' + ref + (lines.length > 1 ? ' (' + lines[i].type + ')' : '') + (p.note ? ' [' + p.note + ']' : ''), x, date, P[i].id, { vgrp: vg, vno }); P[i].paid = r2x(P[i].paid + x); } }); });
    /* investors who paid the supplier directly */
    v.fund.forEach(f => { if (f.mode === 'direct') splitAmt(f.amt, w).forEach((x, i) => { P[i].paid = r2x(P[i].paid + x); }); });
    if (CK.length) { const ak = AC().find(a => !/^cash/i.test(a)) || (v.pays[0] && v.pays[0].acct) || AC()[0]; CK.forEach(x => chqCreate([x], party, 'Issued', ak, splitAmt(x.amt, w).map((y, i) => ({ kind: 'purchases', id: P[i].id, amt: y })).filter(l => l.amt > 0))); }
    if (EN.ids.length) PM.issue(EN, { party, payee: P0(party), amt: EN.total, date, links: splitAmt(EN.total, w).map((y, i) => ({ kind: 'purchases', id: P[i].id, amt: y })).filter(l => l.amt > 0), note: 'Purchase ' + ref });
    if (lot) { lot.fund = v.fund.map(f => ({ id: uid(), inv: f.inv, amt: f.amt, pct: f.pct, mode: f.mode, acct: f.mode === 'bank' ? f.acct : '', date })); D.lots.push(lot); }
    log('Bought ' + ref + ' from ' + P0(party) + ' for ' + rs(C) + (v.fund.length ? ' with ' + v.fund.length + ' investor(s)' : '')); save(); d.close(); go(); toast('Purchase ' + ref + ' saved.');
    if (lot) { LT.id = lot.id; if (v.fund.length || !single) location.hash = 'lot'; }
  };
  d.showModal();
}
const P0 = id => (D.parties.find(p => p.id === id) || {}).name || '-';
document.getElementById('dlg').addEventListener('close', () => { document.getElementById('dlg').style.width = ''; });

/* ---------------- lots list ---------------- */
function lotRows() {
  const R = GemAcct.lotReport(D), q = LT.q.toLowerCase();
  return R.filter(r => { const l = r.lot; return (!q || [l.no, l.note, P0(l.party), ...(l.lines || []).map(x => x.type)].join(' ').toLowerCase().includes(q)) && (!LT.from || l.date >= LT.from) && (!LT.to || l.date <= LT.to) && (!LT.sup || l.party === LT.sup) && (!LT.cat || (l.lines || []).some(x => x.type === LT.cat)) && (!LT.st || (LT.st === 'open' ? r.stock > 0 : r.stock <= 0)) && (!LT.inv || (l.fund || []).some(f => f.inv === LT.inv)); });
}
const lotDue = l => D.purchases.filter(p => p.lotId === l.id).reduce((a, p) => a + (p.cost - p.paid), 0);
pages.lots = function () {
  const R = lotRows(), T = k => R.reduce((a, r) => a + r[k], 0), sups = [...new Set((D.lots || []).map(l => l.party))].map(id => ({ v: id, t: P0(id) }));
  const cats = [...new Set((D.lots || []).flatMap(l => (l.lines || []).map(x => x.type)))];
  return `<h1>Lots</h1><div class="bar"><input type="search" id="lq" placeholder="Search lot, supplier, category…" value="${e(LT.q)}" oninput="LT.q=this.value;go();var i=document.getElementById('lq');i.focus();i.setSelectionRange(i.value.length,i.value.length)" style="min-width:200px"><label class="m">From <input type="date" value="${LT.from}" onchange="LT.from=this.value;go()"></label><label class="m">To <input type="date" value="${LT.to}" onchange="LT.to=this.value;go()"></label><select onchange="LT.sup=this.value;go()"><option value="">All suppliers</option>${sups.map(o => `<option value="${o.v}" ${LT.sup == o.v ? 'selected' : ''}>${e(o.t)}</option>`).join('')}</select><select onchange="LT.cat=this.value;go()"><option value="">All categories</option>${cats.map(c => `<option ${LT.cat == c ? 'selected' : ''}>${e(c)}</option>`).join('')}</select><select onchange="LT.st=this.value;go()"><option value="">Open and sold out</option><option value="open" ${LT.st == 'open' ? 'selected' : ''}>Still has stock</option><option value="done" ${LT.st == 'done' ? 'selected' : ''}>Sold out</option></select><select onchange="LT.inv=this.value;go()"><option value="">All investors</option>${pOpts('Investor').map(o => `<option value="${o.v}" ${LT.inv == o.v ? 'selected' : ''}>${e(o.t)}</option>`).join('')}</select><button class="b1" onclick="buyForm()">+ Buy lot / single</button><button onclick="lotsXls()">Excel</button></div>
  <div class="kp"><div class="k"><small>Lots shown</small><b>${R.length}</b></div><div class="k"><small>Total cost</small><b>${rs(T('cost'))}</b></div><div class="k"><small>Stock still held (cost)</small><b>${rs(T('stock'))}</b></div><div class="k"><small>Investor money</small><b>${rs(T('invFunded'))}</b></div><div class="k"><small>Profit on sold stones</small><b class="${T('profit') < 0 ? 'bad' : 'ok'}">${rs(T('profit'))}</b></div></div>
  <div class="card" style="overflow:auto">${tbl(['Lot', 'Date', 'Supplier', 'Categories', '#Carats', '#Cost', '#Owed to supplier', 'Stones', '#Stock (cost)', '#Sales', '#Profit', 'Funding', ''], R.sort((a, b) => a.lot.date < b.lot.date ? 1 : -1).map(r => { const l = r.lot, ct = (l.lines || []).reduce((a, x) => a + x.carats, 0), due = lotDue(l); return `<tr style="cursor:pointer" onclick="lotOpen('${l.id}')"><td><b>${e(l.no)}</b><div class="m">${l.kind == 'single' ? 'Single' : 'Lot'}</div></td><td>${l.date}</td><td>${e(P0(l.party))}</td><td class="m">${e([...new Set((l.lines || []).map(x => x.type))].join(', '))}</td><td class="r">${ct.toFixed(2)}</td><td class="r">${rs(r.cost)}</td><td class="r ${due > .5 ? 'bad' : ''}">${rs(due)}</td><td class="r">${r.sold}/${r.stones} sold</td><td class="r">${rs(r.stock)}</td><td class="r">${rs(r.revenue)}</td><td class="r ${r.profit < 0 ? 'bad' : 'ok'}">${rs(r.profit)}</td><td class="m">${r.inv.length ? 'Company ' + (100 - r.inv.reduce((a, x) => a + x.pct, 0)).toFixed(0) + '% · ' + r.inv.length + ' investor(s)' : 'Company only'}</td><td><button class="sm" onclick="event.stopPropagation();lotOpen('${l.id}')">Open</button></td></tr>`; }).concat(R.length ? [`<tr style="font-weight:700;background:var(--s2)"><td colspan="5">Total</td><td class="r">${rs(T('cost'))}</td><td class="r">${rs(R.reduce((a, r) => a + lotDue(r.lot), 0))}</td><td></td><td class="r">${rs(T('stock'))}</td><td class="r">${rs(T('revenue'))}</td><td class="r">${rs(T('profit'))}</td><td colspan="2"></td></tr>`] : []))}${R.length ? '' : '<p class="m">No lots yet. Press + Buy lot / single.</p>'}</div>`;
};
function lotsXls() { const rows = [['Lot', 'Type', 'Date', 'Supplier', 'Categories', 'Carats', 'Cost', 'Owed to supplier', 'Stones', 'Sold', 'Stock at cost', 'Sales', 'Profit', 'Company funded', 'Investors funded']]; lotRows().forEach(r => { const l = r.lot; rows.push([l.no, l.kind, l.date, P0(l.party), [...new Set((l.lines || []).map(x => x.type))].join(', '), (l.lines || []).reduce((a, x) => a + x.carats, 0), r.cost, lotDue(l), r.stones, r.sold, r.stock, r.revenue, r.profit, r.coFunded, r.invFunded]); }); Books.XLS('lots', rows); }
function lotOpen(id) { LT.id = id; if (location.hash === '#lot') go(); else location.hash = 'lot'; }

/* ---------------- one lot ---------------- */
pages.lot = function () {
  const R = GemAcct.lotReport(D).find(r => r.lot.id === LT.id);
  if (!R) return `<h1>Lot</h1><div class="card"><p>Choose a lot.</p><button onclick="location.hash='lots'">All lots</button></div>`;
  const l = R.lot, st = D.stones.filter(z => z.lotId === l.id), due = lotDue(l), own = ['In stock', 'Memo', 'Cutting'];
  const sold = {}; D.sales.forEach(s => { const tot = s.items.reduce((a, i) => a + i.price, 0) || 0; s.items.forEach(i => { sold[i.stone] = { s, net: i.price - (tot ? (s.disc || 0) * i.price / tot : 0) }; }); });
  const ct = (l.lines || []).reduce((a, x) => a + x.carats, 0);
  const Jx = GemAcct.build(D), pur = new Set(D.purchases.filter(p => p.lotId === l.id).map(p => p.id)), stIds = new Set(st.map(z => z.id)), saleIds = new Set(D.sales.filter(s => s.items.some(i => stIds.has(i.stone))).map(s => s.id));
  const cashIds = new Set(D.cash.filter(c => c.lot === l.id || pur.has(c.ref) || stIds.has(c.ref)).map(c => c.id));
  const V = Jx.vouchers.filter(v => (v.src && ((v.src.k === 'purchase' && pur.has(v.src.id)) || (v.src.k === 'lot' && v.src.id === l.id) || (v.src.k === 'sale' && saleIds.has(v.src.id)) || (v.src.k === 'cash' && cashIds.has(v.src.id)))) || (v.cash && cashIds.has(v.cash))).sort((a, b) => a.date < b.date ? -1 : 1);
  const invRows = R.inv.map(x => `<tr><td><b>${e(P0(x.party))}</b></td><td class="r">${rs(x.funded)}</td><td class="r">${x.pct.toFixed(2)}%</td><td class="r">${rs(x.released)}</td><td class="r ${x.profit < 0 ? 'bad' : 'ok'}">${rs(x.profit)}</td><td class="r">${rs(x.profitPaid)} / ${rs(x.capitalPaid)}</td><td class="r"><b>${rs(Math.max(0, x.profitDue))}</b></td><td class="r"><b>${rs(Math.max(0, x.capitalDue))}</b></td><td class="r">${rs(x.owed)}</td><td><button class="sm" onclick="invPay('${x.party}','${l.id}','profit')">Pay profit</button> <button class="sm" onclick="invPay('${x.party}','${l.id}')">Pay…</button> <button class="sm" onclick="Books.open('p:${x.party}')">Ledger</button></td></tr>`);
  const coRow = `<tr><td><b>Company</b></td><td class="r">${rs(R.coFunded)}</td><td class="r">${R.coPct.toFixed(2)}%</td><td></td><td class="r ${R.coProfit < 0 ? 'bad' : 'ok'}">${rs(R.coProfit)}</td><td></td><td></td><td></td><td></td><td></td></tr>`;
  return `<h1>${e(l.no)} <span class="tag">${l.kind == 'single' ? 'single stone' : 'lot'}</span></h1><p class="m">${l.date} · ${e(P0(l.party))}${l.note ? ' · ' + e(l.note) : ''}</p>
  <div class="bar noprint"><button onclick="location.hash='lots'">◀ All lots</button><button class="b1" onclick="lotPaySup('${l.id}')">Pay supplier</button><button onclick="lotFundForm('${l.id}')">+ Investor funding</button><button onclick="lotPctForm('${l.id}')">Change profit shares</button><button onclick="Books.open('p:${l.party}')">Supplier ledger</button><button onclick="window.print()">Print</button></div>
  <div class="kp"><div class="k"><small>Total cost</small><b>${rs(R.cost)}</b></div><div class="k"><small>Carats</small><b>${ct.toFixed(2)}</b></div><div class="k"><small>Owed to supplier</small><b class="${due > .5 ? 'bad' : ''}">${rs(due)}</b></div><div class="k"><small>Stock held (cost)</small><b>${rs(R.stock)}</b></div><div class="k"><small>Sales so far</small><b>${rs(R.revenue)}</b></div><div class="k"><small>Profit so far</small><b class="${R.profit < 0 ? 'bad' : 'ok'}">${rs(R.profit)}</b></div></div>
  <div class="card" style="overflow:auto"><h3>Categories bought</h3>${tbl(['Category', 'Shape', '#Carats', '#Rate per ct', '#Amount', 'Stone', 'Status'], (l.lines || []).map(x => { const z = S(x.stone); return `<tr><td>${e(x.type)}</td><td>${e(x.shape || '')}</td><td class="r">${x.carats.toFixed(2)}</td><td class="r">${rs(x.rate)}</td><td class="r">${rs(x.amt)}</td><td>${e(z.code || '')}</td><td>${stt(z.status || '')}</td></tr>`; }).concat([`<tr style="font-weight:700;background:var(--s2)"><td colspan="2">Total</td><td class="r">${ct.toFixed(2)}</td><td class="r">${ct ? rs(R.cost / ct) : ''}</td><td class="r">${rs(R.cost)}</td><td colspan="2"></td></tr>`]))}</div>
  <div class="card" style="overflow:auto"><h3>Who funded it, and what each is owed</h3><p class="m">Capital is released as cost is sold. “Due now” = capital released + profit share − already paid. “Total owed” includes capital still tied up in unsold stones.</p>${tbl(['Funder', '#Put in', '#Profit share', '#Capital released', '#Profit / (loss) share', '#Paid (profit / capital)', '#Profit due', '#Capital due', '#Total owed', ''], [coRow, ...invRows])}</div>
  <div class="card" style="overflow:auto"><h3>Stones in this lot (${st.length})</h3>${tbl(['Code', 'Type', 'Shape', '#Carats', '#Cost', '#Price', 'Status', '#Sold for', '#Profit', 'Invoice'], st.map(z => { const s = sold[z.id]; return `<tr><td><b>${e(z.code)}</b></td><td>${e(z.type)}</td><td>${e(z.shape)}</td><td class="r">${ct2(z.carats)}</td><td class="r">${rs(z.cost)}</td><td class="r">${rs(z.price)}</td><td>${stt(z.status)}</td><td class="r">${s ? rs(s.net) : ''}</td><td class="r ${s && s.net - z.cost < 0 ? 'bad' : ''}">${s ? rs(s.net - z.cost) : ''}</td><td>${s ? e(s.s.no) : ''}</td></tr>`; }))}</div>
  <div class="card" style="overflow:auto"><h3>Accounting entries for this lot</h3>${tbl(['Date', 'Voucher', 'No', 'Particulars', '#Amount'], V.map(v => `<tr style="cursor:pointer" onclick="Books.vch('${v.id}')"><td>${v.date}</td><td>${v.type}</td><td>${e(v.no || '')}</td><td>${e((v.narr || '').slice(0, 80))}</td><td class="r">${m2(v.lines.reduce((a, x) => a + x.dr, 0))}</td></tr>`))}</div>`;
};
const ct2 = n => (+n || 0).toFixed(2), stt = s => (typeof st == 'function' ? st(s) : s);

/* ---------------- paying, adding funding, changing profit shares ---------------- */
function lotPaySup(id) {
  const l = lotById(id), P = D.purchases.filter(p => p.lotId === id && p.cost - p.paid > .004), due = r2x(P.reduce((a, p) => a + p.cost - p.paid, 0)); if (!due) return alert('Nothing is owed to the supplier on this lot.');
  form('Pay supplier for ' + l.no + ' (owed ' + rs(due) + ')', [{ k: 'amt', l: 'Amount (Rs)', t: 'number' }, { k: 'acct', l: 'Paid from', o: AC() }, { k: 'date', l: 'Date', t: 'date' }, { k: 'note', l: 'Reference' }], { amt: due, date: today() }, r => {
    const a = Math.min(r.amt, due); if (!(a > 0) || !chk(r.acct, a)) return false; if (locked(r.date)) return alert('Books are locked up to ' + D.lock), false;
    const parts = splitAmt(a, P.map(p => p.cost - p.paid)), vg = uid(), vno = GemAcct.stamp(D, 'Out', 'x').vno; parts.forEach((x, i) => { const p = P[i], y = Math.min(x, p.cost - p.paid); if (y > 0) { p.paid = r2x(p.paid + y); cb('Out', r.acct, 'Payment ' + l.no + (r.note ? ' [' + r.note + ']' : ''), y, r.date, p.id, { vgrp: vg, vno }); } }); log('Paid ' + rs(a) + ' on ' + l.no);
  });
}
function lotPayInv(lotId, inv) { invPay(inv, lotId); }
/* Pay an investor exact amounts, lot by lot: profit share and returned capital are separate, so each lot shows what was paid and what is left */
function invPay(inv, lotId, mode) {
  if (window.__ro) return toast('View-only access.');
  const R = GemAcct.lotReport(D).filter(r => (!lotId || r.lot.id === lotId) && r.inv.some(x => x.party === inv)).map(r => ({ r, x: r.inv.find(y => y.party === inv) }));
  if (!R.length) return alert('This investor has no lots yet.');
  const d = $('#dlg'); d.className = ''; d.style.width = 'min(1000px,96vw)'; const mx = n => Math.max(0, r2x(n));
  d.innerHTML = `<h3>Pay ${e(P0(inv))}</h3><p class="m">Choose what to pay for each lot. Profit share is credited when stones sell; capital is released in proportion to the cost sold. Amounts are filled in for you and can be changed.</p><div class="bar"><button class="sm" data-m="profit">Profit only</button><button class="sm" data-m="capital">Capital released only</button><button class="sm" data-m="due">Everything due now</button><button class="sm" data-m="clear">Clear</button></div><div style="overflow:auto"><table id="ipt"><tr><th>Lot</th><th class="r">Profit share</th><th class="r">Profit paid</th><th class="r">Profit due</th><th class="r">Pay profit</th><th class="r">Capital released</th><th class="r">Capital paid</th><th class="r">Capital due</th><th class="r">Pay capital</th><th class="r">Lot total</th></tr>${R.map(({ r, x }) => `<tr data-lot="${r.lot.id}" data-pd="${mx(x.profitDue)}" data-cd="${mx(x.capitalDue)}"><td><b>${e(r.lot.no)}</b></td><td class="r ${x.profit < 0 ? 'bad' : ''}">${m2(x.profit)}</td><td class="r">${m2(x.profitPaid)}</td><td class="r"><b>${m2(mx(x.profitDue))}</b></td><td><input class="ip-p" type="number" step="any" style="width:120px"></td><td class="r">${m2(x.released)}</td><td class="r">${m2(x.capitalPaid)}</td><td class="r"><b>${m2(mx(x.capitalDue))}</b></td><td><input class="ip-c" type="number" step="any" style="width:120px"></td><td class="r ip-t">0.00</td></tr>`).join('')}</table></div><div class="g" style="margin-top:10px"><label>Date<input id="id" type="date" value="${today()}"></label><label>Reference / narration<input id="in"></label><label><span>Allow more than due (advance)</span><select id="io" class="nopick"><option value="">No</option><option value="1">Yes</option></select></label></div>${PM.html('ipm', { title: 'How you pay' })}<div class="card" id="ist" style="margin-top:8px"></div><div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button class="b1" id="ok">Pay</button></div>`;
  const rows = () => [...d.querySelectorAll('#ipt tr[data-lot]')], num = el => r2x(+el.value || 0);
  const fill = m => rows().forEach(r => { const pd = +r.dataset.pd, cd = +r.dataset.cd; r.querySelector('.ip-p').value = m === 'profit' || m === 'due' ? (pd || '') : ''; r.querySelector('.ip-c').value = m === 'capital' || m === 'due' ? (cd || '') : ''; }); 
  const sum = () => { let tp = 0, tc = 0; rows().forEach(r => { const p = num(r.querySelector('.ip-p')), c = num(r.querySelector('.ip-c')); tp += p; tc += c; r.querySelector('.ip-t').textContent = m2(p + c); }); d.querySelector('#ist').innerHTML = `Profit <b>Rs ${m2(tp)}</b> · Capital <b>Rs ${m2(tc)}</b> · <b>Total Rs ${m2(tp + tc)}</b>${invChqMsg(PM.read('ipm'), tp + tc)}`; if (window.PM) PM.refresh('ipm'); return [tp, tc]; };
  d.onclick = ev => { const b = ev.target.closest('button[data-m]'), m = b && b.dataset.m; if (m) { fill(m); sum(); } }; d.addEventListener('input', ev => { if (d.querySelector('#ipt')) sum(); });
  fill(mode || (lotId ? 'due' : 'due')); PM.bind('ipm', { amount: () => { let t = 0; rows().forEach(r => t += num(r.querySelector('.ip-p')) + num(r.querySelector('.ip-c'))); return t; }, drName: () => P0(inv) + ' (investor)', payee: P0(inv), onChange: () => { const s = PM.read('ipm'), b = d.querySelector('#ist .ipmsg'); let t = 0; rows().forEach(r => t += num(r.querySelector('.ip-p')) + num(r.querySelector('.ip-c'))); if (b) b.outerHTML = invChqMsg(s, t); else d.querySelector('#ist').insertAdjacentHTML('beforeend', invChqMsg(s, t)); } }); sum();
  d.querySelector('#ok').onclick = () => {
    const ps = PM.read('ipm'), date = d.querySelector('#id').value, ac = ps.acct, over = !!d.querySelector('#io').value, [tp, tc] = sum(), tot = r2x(tp + tc);
    if (!(tot > 0)) return alert('Enter an amount to pay.'); if (!date) return alert('Choose the date.'); if (locked(date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.');
    for (const r of rows()) { const p = num(r.querySelector('.ip-p')), c = num(r.querySelector('.ip-c')), no = lotNoById(r.dataset.lot); if (p < 0 || c < 0) return alert('Amounts cannot be negative.'); if (!over && p > +r.dataset.pd + .005) return alert(no + ': profit to pay (' + m2(p) + ') is more than the profit due (' + m2(+r.dataset.pd) + ').'); if (!over && c > +r.dataset.cd + .005) return alert(no + ': capital to pay (' + m2(c) + ') is more than the capital due (' + m2(+r.dataset.cd) + ').'); }
    if (ps.m !== 'acct') {
      const bad = PM.check(ps, tot); if (bad) return alert(bad);
      if (ps.m === 'endorse' && ps.total < tot - .005 && !confirm('Pay ' + rs(ps.total) + ' now with the ticked cheque(s)?\n\nIt is applied profit first, then capital, lot by lot. The other ' + rs(tot - ps.total) + ' stays due to ' + P0(inv) + ' and can be paid later.')) return;
      if (ps.m === 'endorse' && ps.total > tot + .005 && !confirm('The cheques total ' + rs(ps.total) + '. The extra ' + rs(ps.total - tot) + ' is paid to ' + P0(inv) + ' as an advance (not tied to a lot). Continue?')) return;
      /* profit first (every lot), then capital: a part payment settles profit before capital, the rest stays due */
      const alloc = []; rows().forEach(r => { const p = num(r.querySelector('.ip-p')); if (p > 0) alloc.push({ lot: r.dataset.lot, part: 'profit', amt: p }); }); rows().forEach(r => { const c = num(r.querySelector('.ip-c')); if (c > 0) alloc.push({ lot: r.dataset.lot, part: 'capital', amt: c }); });
      const note = d.querySelector('#in').value.trim(), cs = PM.issue(ps, { party: inv, payee: ps.payee || P0(inv), amt: ps.m === 'endorse' ? ps.total : tot, date, alloc, note: 'Investor payout' + (note ? ' [' + note + ']' : '') });
      log('Paid investor ' + P0(inv) + ' ' + rs(cs.reduce((a, c) => a + c.amt, 0)) + ' by ' + PM.label(ps, cs) + ' (profit ' + rs(tp) + ', capital ' + rs(tc) + ')'); save(); d.close(); go(); return toast(PM.label(ps, cs) + ' recorded for ' + P0(inv) + '.');
    }
    if (!chk(ac, tot)) return;
    const vg = uid(), vno = GemAcct.stamp(D, 'Out', 'x').vno, note = d.querySelector('#in').value.trim();
    rows().forEach(r => { const p = num(r.querySelector('.ip-p')), c = num(r.querySelector('.ip-c')), no = lotNoById(r.dataset.lot), lot = r.dataset.lot; if (p > 0) cb('Out', ac, 'Profit share – ' + no + ' – ' + P0(inv) + (note ? ' [' + note + ']' : ''), p, date, inv, { vgrp: vg, vno, lot, part: 'profit', manual: true }); if (c > 0) cb('Out', ac, 'Capital returned – ' + no + ' – ' + P0(inv) + (note ? ' [' + note + ']' : ''), c, date, inv, { vgrp: vg, vno, lot, part: 'capital', manual: true }); });
    log('Paid investor ' + P0(inv) + ' ' + rs(tot) + ' (profit ' + rs(tp) + ', capital ' + rs(tc) + ')'); save(); d.close(); go(); toast('Payment ' + vno + ' saved.');
  };
  d.showModal();
}
/* what the ticked customer cheques do against the amounts typed in the investor payout */
function invChqMsg(s, t) {
  if (!s || s.m !== 'endorse' || !s.ids.length) return '<div class="ipmsg"></div>';
  const d = r2x(s.total - t);
  return `<div class="ipmsg ${Math.abs(d) <= .005 ? 'ok' : ''}" style="margin-top:4px">Cheques ticked: <b>${rs(s.total)}</b>${Math.abs(d) <= .005 ? ' – matches the amounts above' : d > 0 ? ` – ${rs(d)} more than the amounts above; the extra is paid as an advance to the investor` : ` – a part payment: <b>${rs(s.total)}</b> is paid now (profit first, then capital) and <b>${rs(-d)}</b> stays due`}</div>`;
}
function lotFundForm(id) {
  const l = lotById(id), invs = pOpts('Investor'); if (!invs.length) return alert('Add an investor first (Investors → + Add investor).');
  const due = lotDue(l), used = (l.fund || []).reduce((a, f) => a + (f.pct || 0), 0);
  form('Add investor funding to ' + l.no, [{ k: 'inv', l: 'Investor', o: invs }, { k: 'amt', l: 'Amount (Rs)', t: 'number' }, { k: 'pct', l: 'Profit share % (0 = same as their share of cost)', t: 'number' }, { k: 'mode', l: 'How', o: [{ v: 'direct', t: 'Investor paid the supplier directly (reduces what we owe)' }, { v: 'bank', t: 'Investor gave me the money (received into an account)' }] }, { k: 'acct', l: 'Account (if received)', o: AC() }, { k: 'date', l: 'Date', t: 'date' }], { date: today(), mode: 'direct' }, r => {
    if (!(r.amt > 0)) return false; if ((l.fund || []).some(f => f.inv === r.inv)) return alert('This investor is already in the lot. Use Change profit shares, or add this as a payment to their ledger.'), false;
    if (locked(r.date)) return alert('Books are locked up to ' + D.lock), false;
    const pct = r.pct > 0 ? r.pct : r2x(r.amt / l.cost * 100); if (used + pct > 100.01) return alert('Profit shares would add up to ' + (used + pct).toFixed(2) + '%.'), false;
    if (r.mode === 'direct') { if (r.amt > due + .005) return alert('The supplier is owed only ' + rs(due) + ' on this lot, so a direct payment cannot be more.'), false; const P = D.purchases.filter(p => p.lotId === id && p.cost - p.paid > .004); splitAmt(r.amt, P.map(p => p.cost - p.paid)).forEach((x, i) => { P[i].paid = r2x(P[i].paid + Math.min(x, P[i].cost - P[i].paid)); }); }
    else cb('In', r.acct, 'Funding from ' + P0(r.inv) + ' for ' + l.no, r.amt, r.date, r.inv, { lot: id, fund: true });
    l.fund = (l.fund || []).concat({ id: uid(), inv: r.inv, amt: r.amt, pct, mode: r.mode, acct: r.mode === 'bank' ? r.acct : '', date: r.date }); log('Investor ' + P0(r.inv) + ' added to ' + l.no + ' with ' + rs(r.amt));
  });
}
function lotPctForm(id) {
  const l = lotById(id); if (!(l.fund || []).length) return alert('This lot has no investors.');
  const f = (l.fund || []).map((x, i) => ({ k: 'p' + i, l: P0(x.inv) + ' profit share % (put in ' + rs(x.amt) + ')', t: 'number' })), v = {}; (l.fund || []).forEach((x, i) => v['p' + i] = x.pct);
  form('Profit shares – ' + l.no, f, v, r => { const vals = (l.fund || []).map((x, i) => +r['p' + i] || 0), t = vals.reduce((a, x) => a + x, 0); if (t > 100.01 || vals.some(x => x < 0)) return alert('Profit shares must be 0 or more and add up to at most 100% (now ' + t.toFixed(2) + '%).'), false; l.fund.forEach((x, i) => x.pct = vals[i]); log('Profit shares changed on ' + l.no + '; the company keeps ' + (100 - t).toFixed(2) + '%'); });
}
/* investor statement: all their lots */
function invLots(id) {
  const R = GemAcct.lotReport(D).filter(r => r.inv.some(x => x.party === id)), d = $('#dlg'); d.className = ''; d.style.width = 'min(900px,96vw)';
  const rows = R.map(r => { const x = r.inv.find(y => y.party === id); return { r, x }; }), T = k => rows.reduce((a, o) => a + o.x[k], 0);
  d.innerHTML = `<h3>${e(P0(id))}: lots funded</h3>${tbl(['Lot', 'Date', 'Supplier', '#Put in', '#Share %', '#Capital released', '#Profit / (loss)', '#Paid', '#Due now', '#Total owed', 'Lot status'], rows.map(({ r, x }) => `<tr style="cursor:pointer" onclick="dlg.close();lotOpen('${r.lot.id}')"><td><b>${e(r.lot.no)}</b></td><td>${r.lot.date}</td><td>${e(P0(r.lot.party))}</td><td class="r">${rs(x.funded)}</td><td class="r">${x.pct.toFixed(2)}%</td><td class="r">${rs(x.released)}</td><td class="r ${x.profit < 0 ? 'bad' : 'ok'}">${rs(x.profit)}</td><td class="r">${rs(x.paid)}</td><td class="r"><b>${rs(x.due)}</b></td><td class="r">${rs(x.owed)}</td><td>${r.stock > 0 ? 'Stock left ' + rs(r.stock) : 'Sold out'}</td></tr>`).concat(rows.length ? [`<tr style="font-weight:700;background:var(--s2)"><td colspan="3">Total</td><td class="r">${rs(T('funded'))}</td><td></td><td class="r">${rs(T('released'))}</td><td class="r">${rs(T('profit'))}</td><td class="r">${rs(T('paid'))}</td><td class="r">${rs(T('due'))}</td><td class="r">${rs(T('owed'))}</td><td></td></tr>`] : []))}<div class="dlgbar noprint"><button onclick="dlg.close()">Close</button><button onclick="dlg.close();Books.open('p:${id}')">Full ledger</button><button class="b1" onclick="dlg.close();invPay('${id}')">Pay…</button><button class="b1" onclick="window.print()">Print</button></div>`;
  d.showModal();
}
NAV.push(['lots', 'Lots'], ['lot', 'Lot']);
