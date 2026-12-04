/* Gem ERP :: modules/cheques.js
   Cheque desk with post-dated cheques (PDC), handled the way Tally Prime accountants do it:
   - RECEIVED cheque: at once Dr "Cheques in hand" / Cr customer. The invoice is settled (shown as paid by cheque), the customer's
     balance falls, and the cheque waits in the Cheques in hand ledger. When the bank clears it: Dr Bank / Cr Cheques in hand.
   - ISSUED cheque: at once Dr supplier / Cr "Cheques issued (PDC)". The supplier's balance falls. When it clears: Dr PDC / Cr Bank.
   - RETURNED or CANCELLED: the first entry is reversed, so the invoice or purchase is due again and the cheque ledger is clear.
     Bank charges for a returned cheque can be posted and recovered from the customer.
   Life: In hand (Pending) → Deposited → Cleared / Returned / Cancelled. Cheques can be added from the invoice form, the lot purchase
   form, Receive/Pay, Receipt/Payment vouchers or here. */
const CQ = { tab: 'all', st: 'open', q: '', from: '', to: '', due: '' };
const CRET = ['Insufficient funds', 'Signature differs', 'Account closed', 'Cheque stale or post-dated too early', 'Payment stopped by drawer', 'Other'];
const docKind = d => d.items ? 'sales' : d.stone || d.lotId ? 'purchases' : 'jobs';
const docDue = d => Math.round(((d.items ? saleTotal(d) : d.cost) - (d.paid || 0)) * 100) / 100;
const docName2 = d => d.no || ('Purchase ' + ((S(d.stone) || {}).code || ''));
const chqOpen = c => c.status === 'Pending';
const chqLinks = c => (c.links || []).filter(l => D[l.kind] && D[l.kind].some(x => x.id === l.id));
/* cheques still to clear that are linked to a document */
const chqPend = id => D.chq.filter(c => chqOpen(c) && c.v2).reduce((a, c) => a + (c.settled || []).filter(l => l.id === id).reduce((x, l) => x + l.amt, 0), 0);
const chqFor = id => D.chq.filter(c => (c.links || []).some(l => l.id === id));
const chqDocsOf = (party, type) => (type === 'Received' ? D.sales.filter(x => x.party === party) : [...D.purchases, ...D.jobs].filter(x => x.party === party)).filter(x => docDue(x) > 0.004).sort((a, b) => a.date < b.date ? -1 : 1);
const dayDiff = d => Math.round((Date.parse(d + 'T00:00:00') - Date.parse(today() + 'T00:00:00')) / 864e5);
const chqTag = c => c.status === 'Cleared' ? '<span class="tag s">Cleared ' + (c.clearedDate || '') + '</span>' : c.status === 'Returned' ? '<span class="tag" style="background:#fde2e2;color:#b42318">Returned</span>' : c.status === 'Cancelled' ? '<span class="tag">Cancelled</span>' : c.depositDate ? '<span class="tag o">Deposited ' + c.depositDate + '</span>' : '<span class="tag o">' + (c.type === 'Received' ? 'In hand' : 'Issued') + '</span>';
const chqDays = c => { if (!chqOpen(c)) return ''; const n = dayDiff(c.date); return n < 0 ? `<span class="bad">${-n}d overdue</span>` : n === 0 ? '<b>today</b>' : 'in ' + n + 'd'; };
function alloc(l, a) { for (const x of l) { if (a <= 0) break; const d = (x.items ? saleTotal(x) : x.cost) - x.paid, p = Math.min(d, a); if (p > 0) { x.paid += p; a -= p } } }
function chqPreview(c) {
  let left = c.amt; const lines = [];
  const seen = {}; (c.links || []).forEach(l => { const d = (D[l.kind] || []).find(x => x.id === l.id); if (!d || left <= 0) return; const p = Math.min(docDue(d), l.amt, left); if (p > 0) { lines.push(docName2(d) + ' ' + rs(p)); seen[d.id] = p; left -= p; } });
  chqDocsOf(c.party, c.type).forEach(d => { if (left <= 0) return; const due = docDue(d) - (seen[d.id] || 0), p = Math.min(due, left); if (p > 0) { lines.push(docName2(d) + ' ' + rs(p)); left -= p; } });
  return lines.join('; ') + (left > 0.004 ? (lines.length ? '; ' : '') + rs(left) + ' stays on account (' + (c.type === 'Received' ? 'customer advance' : 'advance paid') + ')' : '');
}

/* ---------------- the cheque desk ---------------- */
function chqFiltered() {
  const q = CQ.q.toLowerCase(), t = today();
  return D.chq.filter(c => (CQ.tab === 'all' || c.type === CQ.tab) && (CQ.st === '' || (CQ.st === 'open' ? chqOpen(c) : CQ.st === 'dep' ? chqOpen(c) && c.depositDate : CQ.st === 'hand' ? chqOpen(c) && !c.depositDate : c.status === CQ.st)) && (!q || [c.no, c.bank, P(c.party), c.note].join(' ').toLowerCase().includes(q)) && (!CQ.from || c.date >= CQ.from) && (!CQ.to || c.date <= CQ.to) && (!CQ.due || (chqOpen(c) && (CQ.due === 'over' ? c.date < t : CQ.due === 'today' ? c.date === t : CQ.due === 'week' ? c.date >= t && c.date <= addDays(t, 7) : CQ.due === 'month' ? c.date >= t && c.date <= addDays(t, 30) : c.date > addDays(t, 30)))));
}
pages.cheques = function () {
  const t = today(), all = D.chq, op = all.filter(chqOpen), sm = (a, ty) => a.filter(c => c.type === ty).reduce((s, c) => s + c.amt, 0), cnt = (a, ty) => a.filter(c => c.type === ty).length;
  const wk = op.filter(c => c.date >= t && c.date <= addDays(t, 7)), od = op.filter(c => c.date < t), ret = all.filter(c => c.status === 'Returned' && c.retDate >= addDays(t, -30));
  const L = chqFiltered().sort((a, b) => a.date < b.date ? -1 : 1);
  /* maturity calendar with the money it will move */
  const B = [['Overdue', c => c.date < t], ['Today', c => c.date === t], ['Next 7 days', c => c.date > t && c.date <= addDays(t, 7)], ['8 to 30 days', c => c.date > addDays(t, 7) && c.date <= addDays(t, 30)], ['31 to 60 days', c => c.date > addDays(t, 30) && c.date <= addDays(t, 60)], ['Over 60 days', c => c.date > addDays(t, 60)]];
  let run = Object.values(bals()).reduce((a, v) => a + v, 0);
  const cal = B.map(b => { const i = sm(op.filter(b[1]), 'Received'), o = sm(op.filter(b[1]), 'Issued'); run += i - o; return `<tr><td>${b[0]}</td><td class="r ok">${i ? rs(i) : ''}</td><td class="r bad">${o ? rs(o) : ''}</td><td class="r">${rs(i - o)}</td><td class="r ${run < 0 ? 'bad' : ''}"><b>${rs(run)}</b></td></tr>`; });
  const tabs = [['all', 'All'], ['Received', 'Income (received)'], ['Issued', 'Outgoing (issued)']];
  return `<h1>Cheque Desk</h1>
  <div class="kp"><div class="k"><small>Received, not cleared (${cnt(op, 'Received')})</small><b class="ok">${rs(sm(op, 'Received'))}</b></div><div class="k"><small>Issued, not cleared (${cnt(op, 'Issued')})</small><b class="bad">${rs(sm(op, 'Issued'))}</b></div><div class="k"><small>Due in 7 days: in / out</small><b>${rs(sm(wk, 'Received'))} / ${rs(sm(wk, 'Issued'))}</b></div><div class="k"><small>Overdue to present</small><b class="${od.length ? 'bad' : ''}">${od.length} · ${rs(od.reduce((a, c) => a + c.amt, 0))}</b></div><div class="k"><small>Returned (30 days)</small><b class="${ret.length ? 'bad' : ''}">${ret.length}</b></div></div>
  <div class="bar"><button class="b1" onclick="chqForm()">+ Add cheque</button>${tabs.map(x => `<button class="${CQ.tab == x[0] ? 'b1' : ''}" onclick="CQ.tab='${x[0]}';go()">${x[1]}</button>`).join('')}<button onclick="chqXls()">Excel</button></div>
  <div class="bar"><input type="search" id="cq" placeholder="Search cheque no, bank, party…" value="${e(CQ.q)}" oninput="CQ.q=this.value;go();var i=document.getElementById('cq');i.focus();i.setSelectionRange(i.value.length,i.value.length)" style="min-width:200px"><select onchange="CQ.st=this.value;go()">${[['open', 'Not yet cleared'], ['hand', 'In hand / issued, not deposited'], ['dep', 'Deposited, awaiting bank'], ['Cleared', 'Cleared'], ['Returned', 'Returned'], ['Cancelled', 'Cancelled'], ['', 'All statuses']].map(o => `<option value="${o[0]}" ${CQ.st == o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select><select onchange="CQ.due=this.value;go()">${[['', 'Any due date'], ['over', 'Overdue'], ['today', 'Due today'], ['week', 'Next 7 days'], ['month', 'Next 30 days'], ['later', 'Later than 30 days']].map(o => `<option value="${o[0]}" ${CQ.due == o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select><label class="m">Cheque date from <input type="date" value="${CQ.from}" onchange="CQ.from=this.value;go()"></label><label class="m">to <input type="date" value="${CQ.to}" onchange="CQ.to=this.value;go()"></label></div>
  <div class="card" style="overflow:auto">${tbl(['Cheque date', 'Due', 'Type', 'Cheque no', 'Bank', 'Party', 'Pays', '#Amount', 'Status', ''], L.map(c => { const lk = chqLinks(c).map(l => docName2(D[l.kind].find(x => x.id === l.id))).join(', '); return `<tr><td class="${chqOpen(c) && c.date < t ? 'bad' : ''}">${c.date}</td><td>${chqDays(c)}</td><td>${c.type === 'Received' ? 'Income' : 'Outgoing'}</td><td>${e(c.no)}</td><td>${e(c.bank || '')}</td><td>${e(P(c.party))}</td><td class="m">${e((c.settled||[]).map(l=>{const d=(D[l.kind]||[]).find(x=>x.id===l.id);return d?docName2(d):''}).filter(Boolean).join(', ') || lk) || (chqOpen(c) ? 'on account' : '')}</td><td class="r">${rs(c.amt)}</td><td>${chqTag(c)}${c.retReason ? `<div class="m" style="font-size:11.5px">${e(c.retReason)}</div>` : ''}</td><td style="white-space:nowrap">${chqOpen(c) ? `${c.type === 'Received' && !c.depositDate ? `<button class="sm" onclick="chqDeposit('${c.id}')">Deposit</button> ` : ''}<button class="sm" onclick="chqClear('${c.id}')">Clear</button> <button class="sm" onclick="chqReturn('${c.id}')">Return</button> <button class="sm" onclick="chqForm('${c.id}')">Edit</button> <button class="sm" onclick="chqCancel('${c.id}')">Cancel</button>` : c.status === 'Returned' && !c.representedBy ? `<button class="sm" onclick="chqRepresent('${c.id}')">Present again</button> <button class="sm" onclick="chqForm('${c.id}','new')">Replace</button>` : ''}${c.status !== 'Cleared' && !chqOpen(c) ? ` <button class="sm" onclick="chqDel('${c.id}')">Delete</button>` : ''}</td></tr>`; }).concat(L.length ? [`<tr style="font-weight:700;background:var(--s2)"><td colspan="7">${L.length} cheque(s)</td><td class="r">${rs(L.reduce((a, c) => a + c.amt, 0))}</td><td colspan="2"></td></tr>`] : []))}${L.length ? '' : '<p class="m">No cheques match. Press + Add cheque, or change the filters.</p>'}</div>
  <div class="card"><h3>Cheque calendar and expected bank balance</h3><p class="m">Uncleared cheques by cheque date, and what the total money (all accounts) would be as each group clears.</p>${tbl(['When', '#Coming in', '#Going out', '#Net', '#Money after these'], [`<tr style="background:var(--s2)"><td>Money now (all accounts)</td><td></td><td></td><td></td><td class="r"><b>${rs(Object.values(bals()).reduce((a, v) => a + v, 0))}</b></td></tr>`, ...cal])}</div>
  <p class="m">A cheque is booked the day it is received or issued (Cheques in hand / Cheques issued ledgers). Clear it on the day the money moves in the bank. If it is returned, the entry reverses and the amount is due again.</p>`;
};
function chqXls() { const r = [['Cheque date', 'Type', 'Cheque no', 'Bank', 'Party', 'Amount', 'Status', 'Deposited', 'Cleared', 'Returned reason', 'Pays']]; chqFiltered().sort((a, b) => a.date < b.date ? -1 : 1).forEach(c => r.push([c.date, c.type, c.no, c.bank || '', P(c.party), c.amt, c.status, c.depositDate || '', c.clearedDate || '', c.retReason || '', chqLinks(c).map(l => docName2(D[l.kind].find(x => x.id === l.id))).join(', ')])); Books.XLS('cheques', r); }

/* ---------------- add / edit ---------------- */
function chqForm(id, mode) {
  if (window.__ro) return toast('View-only access.');
  const old = id ? D.chq.find(x => x.id === id) : null, rep = mode === 'new', d = $('#dlg'); d.className = ''; d.style.width = 'min(760px,96vw)';
  if (old && !chqOpen(old) && !rep) return alert('Only cheques not yet cleared can be edited.');
  const c0 = old ? { ...old } : { type: 'Received', date: today(), recvDate: today() };
  if (rep) { c0.no = ''; c0.date = today(); c0.recvDate = today(); c0.status = undefined; }
  const banks = AC().filter(a => !/^cash/i.test(a));
  d.innerHTML = `<h3>${old && !rep ? 'Edit cheque' : rep ? 'Replacement cheque' : 'Add cheque'}</h3><div class="g"><label>Type<select id="cx_t" class="nopick"><option value="Received" ${c0.type == 'Received' ? 'selected' : ''}>Income – received from a customer / party</option><option value="Issued" ${c0.type == 'Issued' ? 'selected' : ''}>Outgoing – issued to a supplier / party</option></select></label><label>Party<select id="cx_p">${pOpts().map(o => `<option value="${o.v}" ${c0.party == o.v ? 'selected' : ''}>${e(o.t)}</option>`).join('')}</select></label><label>Cheque no.<input id="cx_n" value="${e(c0.no || '')}"></label><label>Bank / branch<input id="cx_b" value="${e(c0.bank || '')}"></label><label>Amount (Rs)<input id="cx_a" type="number" step="any" value="${c0.amt || ''}"></label><label>Cheque date (post-dated allowed)<input id="cx_d" type="date" value="${c0.date}"></label><label>${'Date received / issued'}<input id="cx_r" type="date" value="${c0.recvDate || today()}"></label><label>Our bank account<select id="cx_c" class="nopick">${banks.map(a => `<option ${c0.acct == a ? 'selected' : ''}>${e(a)}</option>`).join('')}</select></label><label>Note<input id="cx_o" value="${e(c0.note || '')}"></label></div><h4 style="margin:12px 0 4px">What does this cheque pay? <span class="m">(tick; leave empty for the oldest dues)</span></h4><div id="cx_l" class="pick" style="max-height:200px"></div><p class="m" id="cx_i"></p><div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button class="b1" id="ok">Save cheque</button></div>`;
  const g = k => $('#' + k), linked = {}; ((old && !rep ? old.links : c0.links) || []).forEach(l => linked[l.id] = l.amt);
  function docs() {
    const ty = g('cx_t').value, pa = g('cx_p').value, L = chqDocsOf(pa, ty).concat(old && !rep ? (old.links || []).map(l => (D[l.kind] || []).find(x => x.id === l.id)).filter(x => x && docDue(x) <= 0.004) : []);
    g('cx_l').innerHTML = L.length ? L.map(x => `<div><input type="checkbox" data-d="${x.id}" data-k="${docKind(x)}" ${linked[x.id] ? 'checked' : ''}><span>${e(docName2(x))} · ${x.date} · due ${rs(docDue(x))}</span><input type="number" step="any" class="la" data-a="${x.id}" value="${linked[x.id] || ''}" placeholder="amount"></div>`).join('') : '<div class="m">Nothing outstanding for this party.</div>'; info();
  }
  function info() { if (!g('cx_a')) return; const a = +g('cx_a').value || 0, t = [...d.querySelectorAll('#cx_l [data-d]:checked')].reduce((s, x) => s + (+d.querySelector('[data-a="' + x.dataset.d + '"]').value || 0), 0); g('cx_i').innerHTML = t ? `Linked ${rs(t)} of ${rs(a)}${t > a + .005 ? ' <b class="bad">— more than the cheque</b>' : ''}` : ''; }
  d.addEventListener('change', ev => { if (!g('cx_t')) return; if (ev.target.id === 'cx_t' || ev.target.id === 'cx_p') { Object.keys(linked).forEach(k => delete linked[k]); docs(); } else if (ev.target.dataset && ev.target.dataset.d) { const a = d.querySelector('[data-a="' + ev.target.dataset.d + '"]'); if (ev.target.checked && !+a.value) { const x = [...D.sales, ...D.purchases, ...D.jobs].find(y => y.id === ev.target.dataset.d), used = [...d.querySelectorAll('#cx_l [data-d]:checked')].reduce((s, y) => s + (y === ev.target ? 0 : (+d.querySelector('[data-a="' + y.dataset.d + '"]').value || 0)), 0); a.value = Math.max(0, Math.min(docDue(x), (+g('cx_a').value || 0) - used)); } info(); } });
  d.addEventListener('input', info); docs();
  g('ok').onclick = () => {
    const r = { type: g('cx_t').value, party: g('cx_p').value, no: g('cx_n').value.trim(), bank: g('cx_b').value.trim(), amt: Math.round((+g('cx_a').value || 0) * 100) / 100, date: g('cx_d').value, recvDate: g('cx_r').value, acct: g('cx_c').value, note: g('cx_o').value.trim() };
    if (!r.party) return alert('Choose the party.'); if (!r.no) return alert('Enter the cheque number.'); if (!(r.amt > 0)) return alert('Enter the amount.'); if (!r.date) return alert('Enter the cheque date.');
    if (D.chq.some(x => x.no === r.no && x.party === r.party && x.type === r.type && x.status !== 'Cancelled' && x.status !== 'Returned' && (!old || rep || x.id !== old.id))) return alert('This party already has a cheque with number ' + r.no + '.');
    const links = [...d.querySelectorAll('#cx_l [data-d]:checked')].map(x => ({ kind: x.dataset.k, id: x.dataset.d, amt: Math.round((+d.querySelector('[data-a="' + x.dataset.d + '"]').value || 0) * 100) / 100 })).filter(l => l.amt > 0);
    if (links.reduce((s, l) => s + l.amt, 0) > r.amt + .005) return alert('The documents add up to more than the cheque.');
    r.links = links;
    if (old && !rep) { GemAcct.unsettleCheque(D, old); Object.assign(old, r); GemAcct.settleCheque(D, old); } else { const nc = { id: uid(), status: 'Pending', ...r, recvDate: r.recvDate || today(), replaces: rep ? old.id : undefined, vno: GemAcct.stamp(D, r.type === 'Received' ? 'In' : 'Out', 'x').vno }; D.chq.push(nc); GemAcct.settleCheque(D, nc); if (rep) old.representedBy = nc.id; }
    log((old && !rep ? 'Edited cheque ' : 'Added cheque ') + r.no + ' (' + r.type + ', ' + rs(r.amt) + ', dated ' + r.date + ')'); save(); d.close(); go();
  };
  d.showModal();
}

/* ---------------- deposit, clear, return, cancel ---------------- */
const chqBanks = c => { const b = AC().filter(a => !/^cash/i.test(a)), l = b.length ? b : AC(); return { l, d: l.includes(c.acct) ? c.acct : l[0] }; };
function chqDeposit(id) { const c = D.chq.find(x => x.id === id), bk = chqBanks(c); form('Deposit cheque ' + c.no, [{ k: 'date', l: 'Deposit date', t: 'date' }, { k: 'acct', l: 'Deposited into', o: bk.l }], { date: today(), acct: bk.d }, r => { c.depositDate = r.date; c.acct = r.acct; log('Cheque ' + c.no + ' deposited into ' + r.acct); }); }
function chqClear(id) {
  const c = D.chq.find(x => x.id === id), In = c.type === 'Received', d = $('#dlg'); d.className = '';
  d.innerHTML = `<h3>Clear cheque ${e(c.no)}</h3><p class="m">${In ? 'From' : 'To'} ${e(P(c.party))} · ${rs(c.amt)} · cheque date ${c.date}</p><div class="g"><label>Date the bank cleared it<input id="cd" type="date" value="${today()}"></label><label>${In ? 'Money went into' : 'Money came from'}<select id="ca">${AC().map(a => `<option ${a === (c.acct || 'Bank') ? 'selected' : ''}>${e(a)}</option>`).join('')}</select></label></div><div class="card" style="margin-top:10px"><b>This will post:</b><br>${In ? 'Dr Bank, Cr Cheques in hand' : 'Dr Cheques issued (PDC), Cr Bank'} ${rs(c.amt)}.<br><span class="m">${e(P(c.party))}'s balance was already reduced when the cheque was ${In ? 'received' : 'issued'}.</span></div><div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button class="b1" id="ok">Clear cheque</button></div>`;
  $('#ok').onclick = () => { const date = $('#cd').value, a = $('#ca').value; if (!date) return alert('Choose the date.'); if (locked(date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.'); if (!In && !chk(a, c.amt)) return; cb(In ? 'In' : 'Out', a, 'Cheque ' + c.no + ' – ' + P(c.party), c.amt, date, c.id); c.status = 'Cleared'; c.clearedDate = date; c.acct = a; log('Cheque ' + c.no + ' (' + c.type + ', ' + rs(c.amt) + ') cleared'); save(); d.close(); go(); toast('Cheque ' + c.no + ' cleared.'); };
  d.showModal();
}
function chqReturn(id) {
  const c = D.chq.find(x => x.id === id), In = c.type === 'Received', bk = chqBanks(c);
  form('Cheque ' + c.no + ' returned by the bank', [{ k: 'reason', l: 'Reason', o: CRET }, { k: 'date', l: 'Return date', t: 'date' }, { k: 'fee', l: 'Bank charge for the returned cheque (Rs, 0 if none)', t: 'number' }, { k: 'acct', l: 'Charged to account', o: bk.l }, ...(In ? [{ k: 'recover', l: 'Charge it to the customer?', o: ['No', 'Yes – add to what they owe'] }] : [])], { date: today(), acct: bk.d, reason: CRET[0], recover: 'No' }, r => {
    if (r.fee > 0 && locked(r.date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.'), false;
    GemAcct.unsettleCheque(D, c); c.v2 = true; c.status = 'Returned'; c.retReason = r.reason; c.retDate = r.date; c.retFee = r.fee || 0;
    if (r.fee > 0) { Books.ensureCats(); if (!D.excat.some(x => x.n === 'Bank charges')) D.excat.push({ n: 'Bank charges', g: 'iexp' }); cb('Out', r.acct, 'Bank charge – returned cheque ' + c.no, r.fee, r.date, c.id, { led: 'x:Bank charges' }); if (In && /^Yes/.test(r.recover)) D.vch.push({ id: uid(), no: GemAcct.nextNo(D, 'JV'), date: r.date, narr: 'Returned cheque ' + c.no + ' charge recovered from ' + P(c.party), lines: [{ l: 'p:' + c.party, dr: r.fee, cr: 0 }, { l: 'x:Bank charges', dr: 0, cr: r.fee }] }); }
    log('Cheque ' + c.no + ' RETURNED (' + r.reason + ')' + (r.fee > 0 ? ', bank charge ' + rs(r.fee) : ''));
  });
}
function chqRepresent(id) { const o = D.chq.find(x => x.id === id); if (!confirm('Present cheque ' + o.no + ' again? It is received afresh today and settles the same documents.')) return; if (locked(today())) return lockMsg(); const n = { ...o, id: uid(), status: 'Pending', recvDate: today(), depositDate: '', retReason: '', retDate: '', retFee: 0, settled: [], v2: true, vno: GemAcct.stamp(D, o.type === 'Received' ? 'In' : 'Out', 'x').vno, replaces: o.id }; D.chq.push(n); GemAcct.settleCheque(D, n); o.representedBy = n.id; log('Cheque ' + o.no + ' presented again'); save(); go(); }
function chqCancel(id) { const c = D.chq.find(x => x.id === id); form('Cancel cheque ' + c.no, [{ k: 'why', l: 'Reason (stop payment, replaced, written wrongly…)' }], {}, r => { GemAcct.unsettleCheque(D, c); c.v2 = true; c.status = 'Cancelled'; c.retReason = r.why || 'Cancelled'; c.retDate = today(); log('Cheque ' + c.no + ' cancelled; the amount is due again'); }); }
function chqDel(id) { const c = D.chq.find(x => x.id === id); if (!c || c.status === 'Cleared' || chqOpen(c)) return; if (!confirm('Delete cheque ' + c.no + ' from the register?')) return; D.chq = D.chq.filter(x => x.id !== id); log('Cheque ' + c.no + ' deleted'); save(); go(); }
function chq(id, s) { if (s === 'Cleared') chqClear(id); else if (s === 'Returned') chqReturn(id); }

/* ---------------- adding cheques where the money is agreed: invoice, purchase, Receive/Pay ---------------- */
function chqRowsHtml(id) { return `<h4 style="margin:12px 0 4px">Cheques (post-dated allowed)</h4><div style="overflow:auto"><table id="${id}"><tr><th>Cheque no</th><th>Bank</th><th>Cheque date</th><th class="r">Amount (Rs)</th><th></th></tr></table></div><div class="bar"><button class="sm" type="button" data-addck="${id}">+ Add cheque</button><span class="m">The cheque is recorded in the Cheques in hand ledger now and the amount is treated as paid by cheque. If the bank returns it, it becomes due again.</span></div>`; }
function chqRowAdd(tbl) { document.getElementById(tbl).insertAdjacentHTML('beforeend', `<tr class="ckr"><td><input class="ck-n"></td><td><input class="ck-b"></td><td><input class="ck-d" type="date" value="${today()}"></td><td><input class="ck-a" type="number" step="any"></td><td><button class="sm" type="button" data-rmck>✕</button></td></tr>`); }
function chqRowsRead(tbl) { return [...document.querySelectorAll('#' + tbl + ' tr.ckr')].map(r => ({ no: r.querySelector('.ck-n').value.trim(), bank: r.querySelector('.ck-b').value.trim(), date: r.querySelector('.ck-d').value, amt: Math.round((+r.querySelector('.ck-a').value || 0) * 100) / 100 })).filter(x => x.amt > 0 || x.no); }
function chqRowsBad(L, party, type) { if (L.some(x => !x.no)) return 'Enter the number of every cheque.'; if (L.some(x => !(x.amt > 0))) return 'Enter the amount of every cheque.'; if (L.some(x => !x.date)) return 'Enter the date of every cheque.'; const n = L.map(x => x.no); if (new Set(n).size !== n.length) return 'Two cheques have the same number.'; const dup = L.find(x => D.chq.some(c => c.no === x.no && c.party === party && c.type === type && chqOpen(c))); if (dup) return 'Cheque ' + dup.no + ' is already in the register for this party.'; return ''; }
document.addEventListener('click', ev => { const a = ev.target.closest('[data-addck]'); if (a) { chqRowAdd(a.dataset.addck); return; } if (ev.target.closest('[data-rmck]')) ev.target.closest('tr').remove(); });
function chqCreate(L, party, type, acct, links) { if (locked(today())) { lockMsg(); return; } L.forEach(x => { const c = { id: uid(), status: 'Pending', type, no: x.no, bank: x.bank, party, amt: x.amt, date: x.date, recvDate: today(), acct, links: links || [], note: '', vno: GemAcct.stamp(D, type === 'Received' ? 'In' : 'Out', 'x').vno }; D.chq.push(c); GemAcct.settleCheque(D, c); }); if (L.length) log(L.length + ' cheque(s) ' + (type === 'Received' ? 'received from ' : 'issued to ') + P(party) + ' (' + rs(L.reduce((a, x) => a + x.amt, 0)) + ') - recorded in ' + (type === 'Received' ? 'Cheques in hand' : 'Cheques issued')); }

/* New invoice: add a cheques section; after the invoice is created the cheques are linked to it */
const _saleForm = saleForm;
saleForm = function () {
  _saleForm(); const d = $('#dlg'), bar = d.querySelector('.dlgbar'), ok = $('#ok'); if (!bar || !ok || !ok.onclick) return;
  bar.insertAdjacentHTML('beforebegin', chqRowsHtml('ckS')); const orig = ok.onclick;
  ok.onclick = function () {
    const L = chqRowsRead('ckS'), party = $('#sp').value;
    if (L.length) {
      const bad = chqRowsBad(L, party, 'Received'); if (bad) return alert(bad);
      const gross = [...d.querySelectorAll('[data-id]:checked')].reduce((a, c) => a + (+$('#pr_' + c.dataset.id).value || 0), 0), due = gross - (+$('#sx').value || 0) - (+$('#sg').value || 0);
      if (L.reduce((a, x) => a + x.amt, 0) > due + .005) return alert('Cheques (' + rs(L.reduce((a, x) => a + x.amt, 0)) + ') are more than what is still due on this invoice (' + rs(due) + ').');
    }
    const n = D.sales.length; orig.call(this);
    if (L.length && D.sales.length > n) { const s = D.sales[D.sales.length - 1], acct = AC().find(a => !/^cash/i.test(a)) || AC()[0]; chqCreate(L, s.party, 'Received', acct, L.map(x => ({ kind: 'sales', id: s.id, amt: x.amt }))); save(); go(); inv(s.id); }
  };
};
/* the invoice view lists its cheques */
const _inv = inv;
inv = function (id) { _inv(id); const L = chqFor(id), bar = document.querySelector('#dlg .dlgbar'); if (L.length && bar) bar.insertAdjacentHTML('beforebegin', `<div class="card" style="margin-bottom:8px"><b>Cheques for this invoice</b>${L.map(c => `<div class="m">${e(c.no)} · ${e(c.bank || '')} · dated ${c.date} · ${rs((c.links || []).filter(l => l.id === id).reduce((a, l) => a + l.amt, 0) || c.amt)} · ${c.status === 'Cleared' ? 'cleared ' + c.clearedDate : c.status === 'Returned' ? 'RETURNED' : c.status === 'Cancelled' ? 'cancelled' : (c.depositDate ? 'deposited' : 'in hand') + ' (' + (dayDiff(c.date) < 0 ? -dayDiff(c.date) + 'd overdue' : 'due in ' + dayDiff(c.date) + 'd') + ')'}</div>`).join('')}</div>`); };
/* Receive / Pay on one document: choose the method and only the fields for that method are shown */
pay = function (c, id) {
  const x = D[c].find(y => y.id == id), due = docDue(x), In = c == 'sales', d = $('#dlg'); d.className = '';
  const hand = D.chq.filter(k => k.party === x.party && k.type === (In ? 'Received' : 'Issued') && chqOpen(k));
  d.innerHTML = `<h3>${In ? 'Receive payment' : 'Make payment'}: ${e(docName2(x))}</h3><p class="m">${e(P(x.party))} · due ${rs(due)}</p><div class="g"><label>Amount (Rs)<input id="pa" type="number" step="any" value="${due}"></label><label>Payment date<input id="pd" type="date" value="${today()}"></label><label>Method<select id="pm" class="nopick"><option value="cash">Cash / bank transfer</option><option value="chq">Cheque (post-dated allowed)</option></select></label><label class="pcash">${In ? 'Received into' : 'Paid from'}<select id="pc">${AC().map(a => `<option>${e(a)}</option>`).join('')}</select></label><label class="pcash">Reference<input id="pr"></label><label class="pchq" style="display:none">Cheque no.<input id="pn"></label><label class="pchq" style="display:none">Bank<input id="pb"></label><label class="pchq" style="display:none">Cheque date<input id="pk" type="date" value="${today()}"></label></div><div class="pchq m" style="display:none;margin-top:8px">${In ? 'Recorded in Cheques in hand now; the invoice is treated as paid by cheque. If it is returned the amount is due again.' : 'Recorded as a cheque issued now; the supplier balance falls at once. If it is returned or cancelled the amount is owed again.'}${hand.length ? '<br>Cheques already ' + (In ? 'in hand' : 'issued') + ' for this party: ' + hand.map(k => e(k.no) + ' ' + rs(k.amt) + ' (' + k.date + ')').join(', ') : ''}</div><div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button class="b1" id="ok">Save</button></div>`;
  const g = k => $('#' + k); g('pm').onchange = () => { const q = g('pm').value === 'chq'; d.querySelectorAll('.pcash').forEach(n => n.style.display = q ? 'none' : ''); d.querySelectorAll('.pchq').forEach(n => n.style.display = q ? '' : 'none'); };
  g('ok').onclick = () => {
    const a = Math.min(Math.round((+g('pa').value || 0) * 100) / 100, due), date = g('pd').value; if (!(a > 0)) return alert('Enter an amount.'); if (locked(date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.');
    if (g('pm').value === 'chq') { const L = [{ no: g('pn').value.trim(), bank: g('pb').value.trim(), amt: a, date: g('pk').value || date }]; const bad = chqRowsBad(L, x.party, In ? 'Received' : 'Issued'); if (bad) return alert(bad); chqCreate(L, x.party, In ? 'Received' : 'Issued', AC().find(b => !/^cash/i.test(b)) || AC()[0], [{ kind: c, id: x.id, amt: a }]); save(); d.close(); go(); return toast('Cheque ' + L[0].no + ' recorded.'); }
    const ac = g('pc').value; if (!In && !chk(ac, a)) return; x.paid += a; cb(In ? 'In' : 'Out', ac, (In ? 'Receipt ' : 'Payment ') + (x.no || P(x.party)), a, date, x.id); log((In ? 'Received ' : 'Paid ') + rs(a) + ' on ' + docName2(x)); save(); d.close(); go();
  };
  d.showModal();
};
