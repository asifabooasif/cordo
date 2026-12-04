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
const chqTag = c => c.status === 'Endorsed' ? '<span class="tag" style="background:#e8e1ff;color:#5b3fc4">Passed to ' + e(chqWho(D.chq.find(k => k.id === c.endTo) || {})) + (c.endDate ? ' ' + c.endDate : '') + '</span>' : c.endorse && c.status === 'Pending' ? '<span class="tag" style="background:#e8e1ff;color:#5b3fc4">Endorsed</span>' : c.voidAll ? '<span class="tag">Cancelled (removed)</span>' : c.status === 'Cleared' ? '<span class="tag s">Cleared ' + (c.clearedDate || '') + '</span>' : c.status === 'Returned' ? '<span class="tag" style="background:#fde2e2;color:#b42318">Returned</span>' : c.status === 'Cancelled' ? '<span class="tag">Cancelled</span>' : c.depositDate ? '<span class="tag o">Deposited ' + c.depositDate + '</span>' : '<span class="tag o">' + (c.type === 'Received' ? 'In hand' : 'Issued') + '</span>';
const chqDays = c => { if (!chqOpen(c)) return ''; const n = dayDiff(c.date); return n < 0 ? `<span class="bad">${-n}d overdue</span>` : n === 0 ? '<b>today</b>' : 'in ' + n + 'd'; };
const chqWho = c => c.party ? P(c.party) : c.payee || String(c.led || '').replace(/^[a-z]:/, '').replace(/^stock$/, 'Stone cost') || '-';
const chqKind = c => c.type === 'Received' ? 'Income' : c.endorse ? 'Outgoing · customer cheque' : 'Outgoing · our cheque' + (c.acct ? '<div class="m" style="font-size:11.5px">' + e(c.acct) + '</div>' : '');
const chqBank = c => !c.endorse && c.status !== 'Endorsed' && !c.voidAll; /* moves our bank when it clears */
/* what a cheque paid when it is not an invoice or purchase: an expense, a stone's cost, investor lots */
function chqFor2(c) {
  if (c.expId) { const x = D.exp.find(y => y.id === c.expId); return 'Expense: ' + (x ? x.cat + (x.desc ? ' – ' + x.desc : '') : '(removed)'); }
  if (c.pexpId) { const x = (D.pexp || []).find(y => y.id === c.pexpId); return 'Cost of ' + (x ? (S(x.stone).code || '') + ' (' + x.cat + ')' : 'stone'); }
  if ((c.alloc || []).length) return c.alloc.map(a => (a.lot ? lotNoById(a.lot) : 'advance') + (a.part ? ' ' + a.part : '')).join(', ');
  return '';
}
function chqActs(c) {
  const b = (f, t) => `<button class="sm" onclick="${f}('${c.id}')">${t}</button>`;
  if (c.type === 'Received' && c.status === 'Endorsed') return b('chqEndDone', 'Paid') + ' ' + b('chqEndBounce', 'Bounced') + ' ' + b('chqEndBack', 'Given back');
  if (c.endorse && chqOpen(c)) return b('chqEndDone', 'Paid') + ' ' + b('chqEndBounce', 'Bounced') + ' ' + b('chqEndBack', 'Given back');
  if (chqOpen(c)) return (c.type === 'Received' && !c.depositDate ? b('chqDeposit', 'Deposit') + ' ' : '') + b('chqClear', 'Clear') + ' ' + b('chqReturn', 'Return') + ' ' + (c.party && !c.endorse ? b('chqForm', 'Edit') + ' ' : '') + b('chqCancel', 'Cancel');
  let h = c.status === 'Returned' && !c.representedBy && c.type === 'Received' ? b('chqRepresent', 'Present again') + ` <button class="sm" onclick="chqForm('${c.id}','new')">Replace</button>` : '';
  if (c.status !== 'Cleared' && !c.endorse && c.status !== 'Endorsed') h += ' ' + b('chqDel', 'Delete');
  return h;
}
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
  return D.chq.filter(c => (CQ.tab === 'all' || c.type === CQ.tab) && (CQ.st === '' || (CQ.st === 'Endorsed' ? (c.status === 'Endorsed' || (c.endorse && chqOpen(c))) : CQ.st === 'open' ? chqOpen(c) : CQ.st === 'dep' ? chqOpen(c) && c.depositDate : CQ.st === 'hand' ? chqOpen(c) && !c.depositDate : c.status === CQ.st)) && (!q || [c.no, c.bank, chqWho(c), c.note, c.amt].join(' ').toLowerCase().includes(q)) && (!CQ.from || c.date >= CQ.from) && (!CQ.to || c.date <= CQ.to) && (!CQ.due || (chqOpen(c) && (CQ.due === 'over' ? c.date < t : CQ.due === 'today' ? c.date === t : CQ.due === 'week' ? c.date >= t && c.date <= addDays(t, 7) : CQ.due === 'month' ? c.date >= t && c.date <= addDays(t, 30) : c.date > addDays(t, 30)))));
}
pages.cheques = function () {
  if (CQ.tab === 'books') return chqBooksPage();
  const t = today(), all = D.chq, op = all.filter(c => chqOpen(c) && chqBank(c)), endo = all.filter(c => c.endorse && chqOpen(c)), sm = (a, ty) => a.filter(c => c.type === ty).reduce((s, c) => s + c.amt, 0), cnt = (a, ty) => a.filter(c => c.type === ty).length;
  const wk = op.filter(c => c.date >= t && c.date <= addDays(t, 7)), od = op.filter(c => c.date < t), ret = all.filter(c => c.status === 'Returned' && c.retDate >= addDays(t, -30));
  const L = chqFiltered().sort((a, b) => a.date < b.date ? -1 : 1);
  /* maturity calendar with the money it will move */
  const B = [['Overdue', c => c.date < t], ['Today', c => c.date === t], ['Next 7 days', c => c.date > t && c.date <= addDays(t, 7)], ['8 to 30 days', c => c.date > addDays(t, 7) && c.date <= addDays(t, 30)], ['31 to 60 days', c => c.date > addDays(t, 30) && c.date <= addDays(t, 60)], ['Over 60 days', c => c.date > addDays(t, 60)]];
  let run = Object.values(bals()).reduce((a, v) => a + v, 0);
  const cal = B.map(b => { const i = sm(op.filter(b[1]), 'Received'), o = sm(op.filter(b[1]), 'Issued'); run += i - o; return `<tr><td>${b[0]}</td><td class="r ok">${i ? rs(i) : ''}</td><td class="r bad">${o ? rs(o) : ''}</td><td class="r">${rs(i - o)}</td><td class="r ${run < 0 ? 'bad' : ''}"><b>${rs(run)}</b></td></tr>`; });
  const tabs = [['all', 'All'], ['Received', 'Income (received)'], ['Issued', 'Outgoing (issued)'], ['books', 'Cheque books']];
  return `<h1>Cheque Desk</h1>
  <div class="kp"><div class="k"><small>Received, not cleared (${cnt(op, 'Received')})</small><b class="ok">${rs(sm(op, 'Received'))}</b></div><div class="k"><small>Issued, not cleared (${cnt(op, 'Issued')})</small><b class="bad">${rs(sm(op, 'Issued'))}</b></div><div class="k"><small>Due in 7 days: in / out</small><b>${rs(sm(wk, 'Received'))} / ${rs(sm(wk, 'Issued'))}</b></div><div class="k"><small>Overdue to present</small><b class="${od.length ? 'bad' : ''}">${od.length} · ${rs(od.reduce((a, c) => a + c.amt, 0))}</b></div><div class="k"><small>Returned (30 days)</small><b class="${ret.length ? 'bad' : ''}">${ret.length}</b></div><div class="k"><small>Customer cheques passed on, not yet paid (${endo.length})</small><b>${rs(endo.reduce((a, c) => a + c.amt, 0))}</b></div></div>
  <div class="bar"><button class="b1" onclick="chqForm()">+ Add cheque</button>${tabs.map(x => `<button class="${CQ.tab == x[0] ? 'b1' : ''}" onclick="CQ.tab='${x[0]}';go()">${x[1]}</button>`).join('')}<button onclick="chqXls()">Excel</button></div>
  <div class="bar"><input type="search" id="cq" placeholder="Search cheque no, bank, party…" value="${e(CQ.q)}" oninput="CQ.q=this.value;go();var i=document.getElementById('cq');i.focus();i.setSelectionRange(i.value.length,i.value.length)" style="min-width:200px"><select class="nopick" onchange="CQ.st=this.value;go()">${[['open', 'Not yet cleared'], ['hand', 'In hand / issued, not deposited'], ['Endorsed', 'Customer cheques passed on'], ['dep', 'Deposited, awaiting bank'], ['Cleared', 'Cleared'], ['Returned', 'Returned'], ['Cancelled', 'Cancelled'], ['', 'All statuses']].map(o => `<option value="${o[0]}" ${CQ.st == o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select><select class="nopick" onchange="CQ.due=this.value;go()">${[['', 'Any due date'], ['over', 'Overdue'], ['today', 'Due today'], ['week', 'Next 7 days'], ['month', 'Next 30 days'], ['later', 'Later than 30 days']].map(o => `<option value="${o[0]}" ${CQ.due == o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select><label class="m">Cheque date from <input type="date" value="${CQ.from}" onchange="CQ.from=this.value;go()"></label><label class="m">to <input type="date" value="${CQ.to}" onchange="CQ.to=this.value;go()"></label></div>
  <div class="card" style="overflow:auto">${tbl(['Cheque date', 'Due', 'Type', 'Cheque no', 'Bank', 'Party', 'Pays', '#Amount', 'Status', ''], L.map(c => { const lk = chqLinks(c).map(l => docName2(D[l.kind].find(x => x.id === l.id))).join(', '); return `<tr><td class="${chqOpen(c) && c.date < t ? 'bad' : ''}">${c.date}</td><td>${chqDays(c)}</td><td>${chqKind(c)}</td><td>${e(c.no)}</td><td>${e(c.bank || '')}</td><td>${e(chqWho(c))}${c.endorse && c.drawer ? `<div class="m" style="font-size:11.5px">cheque of ${e(P(c.drawer))}</div>` : ''}</td><td class="m">${chqFor2(c) ? e(chqFor2(c)) : e((c.settled||[]).map(l=>{const d=(D[l.kind]||[]).find(x=>x.id===l.id);return d?docName2(d):''}).filter(Boolean).join(', ') || lk) || (chqOpen(c) ? 'on account' : '')}</td><td class="r">${rs(c.amt)}</td><td>${chqTag(c)}${c.retReason ? `<div class="m" style="font-size:11.5px">${e(c.retReason)}</div>` : ''}</td><td style="white-space:nowrap">${chqActs(c)}</td></tr>`; }).concat(L.length ? [`<tr style="font-weight:700;background:var(--s2)"><td colspan="7">${L.length} cheque(s)</td><td class="r">${rs(L.reduce((a, c) => a + c.amt, 0))}</td><td colspan="2"></td></tr>`] : []))}${L.length ? '' : '<p class="m">No cheques match. Press + Add cheque, or change the filters.</p>'}</div>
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
  if ((D.chq.find(x => x.id === id) || {}).endorse) return chqEndBounce(id);
  const c = D.chq.find(x => x.id === id), In = c.type === 'Received', bk = chqBanks(c);
  form('Cheque ' + c.no + ' returned by the bank', [{ k: 'reason', l: 'Reason', o: CRET }, { k: 'date', l: 'Return date', t: 'date' }, { k: 'fee', l: 'Bank charge for the returned cheque (Rs, 0 if none)', t: 'number' }, { k: 'acct', l: 'Charged to account', o: bk.l }, ...(In ? [{ k: 'recover', l: 'Charge it to the customer?', o: ['No', 'Yes – add to what they owe'] }] : [])], { date: today(), acct: bk.d, reason: CRET[0], recover: 'No' }, r => {
    if (r.fee > 0 && locked(r.date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.'), false;
    GemAcct.unsettleCheque(D, c); c.v2 = true; c.status = 'Returned'; c.retReason = r.reason; c.retDate = r.date; c.retFee = r.fee || 0;
    if (r.fee > 0) { Books.ensureCats(); if (!D.excat.some(x => x.n === 'Bank charges')) D.excat.push({ n: 'Bank charges', g: 'iexp' }); cb('Out', r.acct, 'Bank charge – returned cheque ' + c.no, r.fee, r.date, c.id, { led: 'x:Bank charges' }); if (In && /^Yes/.test(r.recover)) D.vch.push({ id: uid(), no: GemAcct.nextNo(D, 'JV'), date: r.date, narr: 'Returned cheque ' + c.no + ' charge recovered from ' + P(c.party), lines: [{ l: 'p:' + c.party, dr: r.fee, cr: 0 }, { l: 'x:Bank charges', dr: 0, cr: r.fee }] }); }
    log('Cheque ' + c.no + ' RETURNED (' + r.reason + ')' + (r.fee > 0 ? ', bank charge ' + rs(r.fee) : ''));
  });
}
function chqRepresent(id) { const o = D.chq.find(x => x.id === id); if (!confirm('Present cheque ' + o.no + ' again? It is received afresh today and settles the same documents.')) return; if (locked(today())) return lockMsg(); const n = { ...o, id: uid(), status: 'Pending', recvDate: today(), depositDate: '', retReason: '', retDate: '', retFee: 0, settled: [], v2: true, vno: GemAcct.stamp(D, o.type === 'Received' ? 'In' : 'Out', 'x').vno, replaces: o.id }; D.chq.push(n); GemAcct.settleCheque(D, n); o.representedBy = n.id; log('Cheque ' + o.no + ' presented again'); save(); go(); }
function chqCancel(id) { const c = D.chq.find(x => x.id === id); if (c.endorse) return chqEndBack(id); if (c.type === 'Issued' && (c.expId || c.pexpId)) return chqCancelExp(c); form('Cancel cheque ' + c.no, [{ k: 'why', l: 'Reason (stop payment, replaced, written wrongly…)' }], {}, r => { GemAcct.unsettleCheque(D, c); c.v2 = true; c.status = 'Cancelled'; c.retReason = r.why || 'Cancelled'; c.retDate = today(); log('Cheque ' + c.no + ' cancelled; the amount is due again'); }); }
function chqDel(id) { const c = D.chq.find(x => x.id === id); if (!c || c.status === 'Cleared' || chqOpen(c)) return; if (!confirm('Delete cheque ' + c.no + ' from the register?')) return; D.chq = D.chq.filter(x => x.id !== id); log('Cheque ' + c.no + ' deleted'); save(); go(); }
function chq(id, s) { if (s === 'Cleared') chqClear(id); else if (s === 'Returned') chqReturn(id); }

/* ---------------- adding cheques where the money is agreed: invoice, purchase, Receive/Pay ---------------- */
function chqRowsHtml(id, type) {
  const own = type === 'Issued';
  return `<h4 style="margin:12px 0 4px">${own ? 'Our cheques (post-dated allowed)' : 'Cheques (post-dated allowed)'}</h4><div style="overflow:auto"><table id="${id}" data-type="${own ? 'Issued' : 'Received'}"><tr>${own ? '<th>Drawn on (our bank)</th>' : ''}<th>Cheque no</th>${own ? '' : '<th>Bank</th>'}<th>Cheque date</th><th class="r">Amount (Rs)</th><th></th></tr></table></div><div class="bar"><button class="sm" type="button" data-addck="${id}">+ ${own ? 'Write a cheque' : 'Add cheque'}</button><span class="m">${own ? 'Dr supplier · Cr Cheques issued (PDC) now; the bank moves when it clears. The number comes from the cheque book of that account.' : 'The cheque is recorded in the Cheques in hand ledger now and the amount is treated as paid by cheque. If the bank returns it, it becomes due again.'}</span></div>`;
}
function chqRowAdd(tbl) {
  const T = document.getElementById(tbl), own = T.dataset.type === 'Issued';
  if (own) {
    const bk = PM.banks(); if (!bk.length) return alert('Create a bank account first (Bank Accounts → + Create bank account).');
    T.insertAdjacentHTML('beforeend', `<tr class="ckr"><td><select class="ck-ac nopick">${bk.map(a => `<option>${e(a)}</option>`).join('')}</select></td><td><input class="ck-n"></td><td><input class="ck-d" type="date" value="${today()}"></td><td><input class="ck-a" type="number" step="any"></td><td><button class="sm" type="button" data-rmck>✕</button></td></tr>`);
    chqRowLeaf(T.querySelector('tr.ckr:last-child'));
  } else T.insertAdjacentHTML('beforeend', `<tr class="ckr"><td><input class="ck-n"></td><td><input class="ck-b"></td><td><input class="ck-d" type="date" value="${today()}"></td><td><input class="ck-a" type="number" step="any"></td><td><button class="sm" type="button" data-rmck>✕</button></td></tr>`);
}
/* next free leaf of the chosen account, skipping numbers already typed in other rows */
function chqRowLeaf(tr) {
  const T = tr.closest('table'), a = tr.querySelector('.ck-ac').value, taken = new Set([...T.querySelectorAll('tr.ckr')].filter(r => r !== tr && r.querySelector('.ck-ac').value === a).map(r => r.querySelector('.ck-n').value.replace(/\D/g, '')));
  for (const b of (D.chqbooks || []).filter(x => x.acct === a && !x.closed)) { const f = GemAcct.leaves(D, b).list.find(x => !x.c && !x.spoiled && !taken.has(x.no.replace(/\D/g, ''))); if (f) { tr.querySelector('.ck-n').value = f.no; return; } }
  tr.querySelector('.ck-n').value = '';
}
document.addEventListener('change', ev => { if (ev.target.classList && ev.target.classList.contains('ck-ac')) chqRowLeaf(ev.target.closest('tr')); });
function chqRowsRead(tbl) { return [...document.querySelectorAll('#' + tbl + ' tr.ckr')].map(r => { const ac = r.querySelector('.ck-ac'); return { acct: ac ? ac.value : '', no: r.querySelector('.ck-n').value.trim(), bank: ac ? PM.bankName(ac.value) : r.querySelector('.ck-b').value.trim(), date: r.querySelector('.ck-d').value, amt: Math.round((+r.querySelector('.ck-a').value || 0) * 100) / 100 }; }).filter(x => x.amt > 0 || (x.no && !x.acct)); }
function chqRowsBad(L, party, type) { if (L.some(x => !x.no)) return 'Enter the number of every cheque.'; if (L.some(x => !(x.amt > 0))) return 'Enter the amount of every cheque.'; if (L.some(x => !x.date)) return 'Enter the date of every cheque.'; const n = L.map(x => (x.acct || '') + '|' + x.no); if (new Set(n).size !== n.length) return 'Two cheques have the same number.'; const own = L.find(x => x.acct && PM.leafUsed(x.acct, x.no)); if (own) return 'Cheque ' + own.no + ' on ' + own.acct + ' is already used.'; const dup = L.find(x => !x.acct && D.chq.some(c => c.no === x.no && c.party === party && c.type === type && chqOpen(c))); if (dup) return 'Cheque ' + dup.no + ' is already in the register for this party.'; return ''; }
document.addEventListener('click', ev => { const a = ev.target.closest('[data-addck]'); if (a) { chqRowAdd(a.dataset.addck); return; } if (ev.target.closest('[data-rmck]')) ev.target.closest('tr').remove(); });
function chqCreate(L, party, type, acct, links) { if (locked(today())) { lockMsg(); return; } L.forEach(x => { const own = type === 'Issued' && !!x.acct, bk = own ? (D.chqbooks || []).find(b => b.acct === x.acct && +String(b.from).replace(/\D/g, '') <= +x.no.replace(/\D/g, '') && +x.no.replace(/\D/g, '') <= +String(b.to).replace(/\D/g, '')) : null; const c = { id: uid(), status: 'Pending', type, no: x.no, bank: x.bank, party, amt: x.amt, date: x.date, recvDate: today(), acct: x.acct || acct, own: own || undefined, book: bk ? bk.id : undefined, links: links || [], note: '', vno: GemAcct.stamp(D, type === 'Received' ? 'In' : 'Out', 'x').vno }; D.chq.push(c); GemAcct.settleCheque(D, c); }); if (L.length) log(L.length + ' cheque(s) ' + (type === 'Received' ? 'received from ' : 'issued to ') + P(party) + ' (' + rs(L.reduce((a, x) => a + x.amt, 0)) + ') - recorded in ' + (type === 'Received' ? 'Cheques in hand' : 'Cheques issued')); }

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

/* ---------------- customer cheques passed on (endorsed) ---------------- */
const chqPair = id => { const c = D.chq.find(x => x.id === id); if (!c) return {}; return c.endorse ? { out: c, rc: D.chq.find(x => x.id === c.endorse) } : { rc: c, out: D.chq.find(x => x.id === c.endTo) }; };
function chqEndDone(id) {
  const { out, rc } = chqPair(id); if (!out) return;
  form('Customer cheque ' + e(out.no) + ' paid to ' + e(chqWho(out)), [{ k: 'date', l: 'Date it was paid (their bank collected it)', t: 'date' }], { date: out.date > today() ? today() : out.date }, r => { out.status = 'Cleared'; out.clearedDate = r.date; if (rc) rc.clearedDate = r.date; log('Endorsed cheque ' + out.no + ' confirmed paid to ' + chqWho(out)); });
}
function chqEndBounce(id) {
  const { out, rc } = chqPair(id); if (!out) return;
  form('Cheque ' + e(out.no) + ' bounced after it was passed to ' + e(chqWho(out)), [{ k: 'reason', l: 'Reason', o: CRET }, { k: 'date', l: 'Date returned', t: 'date' }], { date: today(), reason: CRET[0] }, r => {
    if (locked(r.date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.'), false;
    GemAcct.unsettleCheque(D, out); out.status = 'Returned'; out.retDate = r.date; out.retReason = r.reason;
    if (rc) { GemAcct.unsettleCheque(D, rc); rc.status = 'Returned'; rc.retDate = r.date; rc.retReason = r.reason + ' (bounced at ' + chqWho(out) + ')'; }
    log('Endorsed cheque ' + out.no + ' BOUNCED: ' + (rc ? P(rc.party) + ' owes again, ' : '') + chqWho(out) + ' is owed again');
  });
  const d = $('#dlg'), bar = d.querySelector('.dlgbar'); if (bar) bar.insertAdjacentHTML('beforebegin', `<div class="card" style="margin-top:8px"><b>This will post:</b><br>Dr Cheques in hand · Cr ${e(chqWho(out))} ${rs(out.amt)} (they are owed again)<br>Dr ${e(rc ? P(rc.party) : 'customer')} · Cr Cheques in hand ${rs(out.amt)} (the customer owes again; their invoice is due again)<br><span class="m">The bank was never involved, so there is no bank entry.</span></div>`);
}
function chqEndBack(id) {
  const { out, rc } = chqPair(id); if (!out) return;
  if (!confirm('Did ' + chqWho(out) + ' give cheque ' + out.no + ' back without presenting it?\n\nThe payment is undone (they are owed ' + rs(out.amt) + ' again) and the cheque goes back into Cheques in hand.')) return;
  if (locked(today())) return lockMsg();
  GemAcct.unsettleCheque(D, out); out.status = 'Cancelled'; out.retDate = today(); out.retReason = 'Given back unpresented';
  if (rc) { rc.status = 'Pending'; delete rc.endTo; delete rc.endDate; }
  log('Endorsed cheque ' + out.no + ' given back by ' + chqWho(out) + '; back in hand'); save(); go();
}
/* our cheque that paid an expense: keep the expense as still owed, or remove it with the cheque (written wrongly) */
function chqCancelExp(c) {
  const x = c.expId ? D.exp.find(y => y.id === c.expId) : (D.pexp || []).find(y => y.id === c.pexpId), z = c.pexpId && x ? S(x.stone) : null, canRemove = !c.pexpId || owned(z);
  form('Cancel cheque ' + e(c.no) + ' (' + rs(c.amt) + ')', [{ k: 'how', l: 'What about the expense?', o: [{ v: 'keep', t: 'Keep the expense – it is still owed (Outstanding expenses)' }, ...(canRemove ? [{ v: 'remove', t: 'Remove the expense too (cheque written by mistake)' }] : [])] }, { k: 'why', l: 'Reason (stop payment, written wrongly…)' }], { how: 'keep' }, r => {
    if (locked(today())) return lockMsg(), false;
    c.status = 'Cancelled'; c.retReason = r.why || 'Cancelled'; c.retDate = today();
    if (r.how === 'remove') { c.voidAll = true; if (c.expId) D.exp = D.exp.filter(y => y.id !== c.expId); else if (x) { const p = D.purchases.find(y => y.id === x.purchase) || {}; z.cost = r2((z.cost || 0) - x.amt); if (p.id) p.landed = Math.max(0, (p.landed || 0) - x.amt); D.pexp = D.pexp.filter(y => y.id !== x.id); } log('Cheque ' + c.no + ' cancelled and its expense removed'); }
    else log('Cheque ' + c.no + ' cancelled; ' + rs(c.amt) + ' is still owed under Outstanding expenses');
  });
}

/* ---------------- cheque books: our own leaves, per bank account ---------------- */
function chqBooksPage() {
  const B = (D.chqbooks || []), tabs = [['all', 'All'], ['Received', 'Income (received)'], ['Issued', 'Outgoing (issued)'], ['books', 'Cheque books']];
  const rows = B.map(b => { const L = GemAcct.leaves(D, b); return `<tr class="${b.closed ? 'm' : ''}"><td><b>${e(b.acct)}</b><div class="m">${e(PM.bankName(b.acct))}</div></td><td>${e(b.from)} – ${e(b.to)}</td><td>${b.date || ''}</td><td class="r">${L.list.length}</td><td class="r">${L.used}</td><td class="r">${L.spoiled}</td><td class="r"><b>${L.free}</b></td><td><b>${L.next || (b.closed ? '' : '<span class="bad">finished</span>')}</b></td><td>${b.closed ? 'Closed' : L.free <= 5 && L.free > 0 ? '<span class="bad">Order a new book</span>' : 'In use'}</td><td style="white-space:nowrap"><button class="sm" onclick="chqBookView('${b.id}')">Leaves</button> <button class="sm" onclick="chqLeafSpoil('${b.id}')">Spoil a leaf</button> <button class="sm" onclick="chqBookClose('${b.id}')">${b.closed ? 'Reopen' : 'Close'}</button></td></tr>`; });
  return `<h1>Cheque Desk</h1><div class="bar"><button class="b1" onclick="chqBookForm()">+ Add cheque book</button>${tabs.map(x => `<button class="${CQ.tab == x[0] ? 'b1' : ''}" onclick="CQ.tab='${x[0]}';go()">${x[1]}</button>`).join('')}</div>
  <p class="m">A cheque book holds our own cheque leaves for one bank account. When you pay by <b>Our cheque</b> the next free leaf is filled in for you. A leaf is used once a cheque is written on it, even if that cheque is later cancelled; a damaged leaf can be marked spoiled.</p>
  <div class="card" style="overflow:auto">${tbl(['Account', 'Leaves', 'Received', '#Leaves', '#Used', '#Spoiled', '#Free', 'Next leaf', 'Status', ''], rows)}${B.length ? '' : '<p class="m">No cheque books yet. Press + Add cheque book.</p>'}</div>`;
}
function chqBookForm() {
  const bk = PM.banks(); if (!bk.length) return alert('Create a bank account first (Bank Accounts → + Create bank account).');
  form('Add cheque book', [{ k: 'acct', l: 'Bank account', o: bk }, { k: 'from', l: 'First leaf number (as printed, e.g. 000101)' }, { k: 'to', l: 'Last leaf number (e.g. 000150)' }, { k: 'date', l: 'Date received', t: 'date' }, { k: 'note', l: 'Note' }], { date: today() }, r => {
    const a = +String(r.from).replace(/\D/g, ''), z = +String(r.to).replace(/\D/g, '');
    if (!String(r.from).trim() || !String(r.to).trim() || !(z >= a)) return alert('Enter the first and last leaf numbers (the last must not be smaller).'), false;
    if (z - a > 1000) return alert('A cheque book of more than 1000 leaves? Check the numbers.'), false;
    if ((D.chqbooks || []).some(b => b.acct === r.acct && !(z < +String(b.from).replace(/\D/g, '') || a > +String(b.to).replace(/\D/g, '')))) return alert('These leaves overlap another cheque book of ' + r.acct + '.'), false;
    let to = String(r.to).trim(); const fr = String(r.from).trim(); if (to.length < fr.length) to = to.padStart(fr.length, '0');
    D.chqbooks = (D.chqbooks || []).concat({ id: uid(), acct: r.acct, from: fr, to, date: r.date, note: r.note || '', spoiled: [] }); log('Cheque book ' + fr + '–' + to + ' added for ' + r.acct);
  });
}
function chqBookView(id) {
  const b = D.chqbooks.find(x => x.id === id), L = GemAcct.leaves(D, b), d = $('#dlg'); d.className = '';
  d.innerHTML = `<h3>Leaves ${e(b.from)}–${e(b.to)} · ${e(b.acct)}</h3><div style="max-height:60vh;overflow:auto">${tbl(['Leaf', 'Status', 'Paid to', 'Cheque date', '#Amount'], L.list.map(x => `<tr><td><b>${e(x.no)}</b></td><td>${x.c ? chqTag(x.c) : x.spoiled ? '<span class="tag">Spoiled</span>' + (x.spoiled.why ? ' <span class="m">' + e(x.spoiled.why) + '</span>' : '') : '<span class="m">free</span>'}</td><td>${x.c ? e(chqWho(x.c)) : ''}</td><td>${x.c ? x.c.date : ''}</td><td class="r">${x.c ? rs(x.c.amt) : ''}</td></tr>`))}</div><div class="dlgbar"><button onclick="dlg.close()">Close</button></div>`;
  d.showModal();
}
function chqLeafSpoil(id) {
  const b = D.chqbooks.find(x => x.id === id), free = GemAcct.leaves(D, b).list.filter(x => !x.c && !x.spoiled).map(x => x.no); if (!free.length) return alert('No free leaves in this book.');
  form('Mark a leaf spoiled · ' + e(b.acct), [{ k: 'no', l: 'Leaf', o: free }, { k: 'why', l: 'Why (torn, written wrongly…)' }], {}, r => { b.spoiled = (b.spoiled || []).concat({ no: r.no, why: r.why || '', date: today() }); log('Cheque leaf ' + r.no + ' of ' + b.acct + ' spoiled'); });
}
function chqBookClose(id) { const b = D.chqbooks.find(x => x.id === id); b.closed = !b.closed; log('Cheque book ' + b.from + '–' + b.to + (b.closed ? ' closed' : ' reopened')); save(); go(); }

/* the Add cheque form fills the next leaf of our bank account for an outgoing cheque */
(function () {
  const _f = chqForm;
  chqForm = function (id, mode) {
    const old = id ? D.chq.find(x => x.id === id) : null;
    if (old && mode !== 'new' && (old.endorse || !old.party)) return alert('This cheque was written from a payment (expense or customer cheque passed on). Cancel it and pay again instead of editing it.');
    _f(id, mode); const d = $('#dlg'), t = d.querySelector('#cx_t'), a = d.querySelector('#cx_c'), n = d.querySelector('#cx_n'), bk = d.querySelector('#cx_b'); if (!t || !a || !n) return;
    const lab = a.closest('label'); if (lab && lab.firstChild && lab.firstChild.nodeType === 3) lab.firstChild.textContent = 'Our bank account (drawn on, for outgoing)';
    const fill = () => { if (t.value !== 'Issued' || (n.value && n.dataset.auto !== '1')) return; const x = GemAcct.nextLeaf(D, a.value); n.value = x ? x.no : ''; n.dataset.auto = '1'; if (bk && (!bk.value || bk.dataset.auto === '1')) { bk.value = PM.bankName(a.value); bk.dataset.auto = '1'; } };
    n.addEventListener('input', () => n.dataset.auto = ''); t.addEventListener('change', fill); a.addEventListener('change', () => { if (n.dataset.auto === '1') n.value = ''; fill(); }); if (!old) fill();
    const ok = d.querySelector('#ok'), orig = ok.onclick; ok.onclick = function () { if (t.value === 'Issued' && !old && PM.leafUsed(a.value, n.value.trim())) return alert('Cheque ' + n.value + ' on ' + a.value + ' is already used.'); const before = D.chq.length; orig.call(this); const c = D.chq.length > before ? D.chq[D.chq.length - 1] : null; if (c && c.type === 'Issued') { c.own = true; const b = (D.chqbooks || []).find(k => k.acct === c.acct && GemAcct.leaves(D, k).list.some(l => l.no.replace(/\D/g, '') === String(c.no).replace(/\D/g, ''))); if (b) c.book = b.id; save(); } };
  };
})();
