/* Gem ERP :: modules/expenses.js
   Expenses in two kinds, as on the business notes:
   1. Company expenses: rent, salaries, utilities... They reduce profit in the period (Indirect or Direct Expenses ledgers).
   2. Purchase expenses: freight, insurance, lab fees on a particular purchase. They are LINKED to that purchase and added
      to the stone's cost (inventory), so profit on the stone is true; they reach the profit and loss only when it is sold.
   Categories can be created by you (Chart of Accounts or the + Category button). */
let EXT = 'co', EXM = '';
const PCATS = () => (D.pcat && D.pcat.length ? D.pcat : ['Transport', 'Insurance', 'Lab certificate', 'Customs and duty', 'Brokerage', 'Other']);
const owned = z => z && ['In stock', 'Memo', 'Cutting'].includes(z.status);
pages.expenses = function () {
  const co = D.exp.slice().filter(x => !EXM || x.date.startsWith(EXM)).reverse(), pu = (D.pexp || []).slice().filter(x => !EXM || x.date.startsWith(EXM)).reverse();
  const tc = co.reduce((a, x) => a + x.amt, 0), tp = pu.reduce((a, x) => a + x.amt, 0);
  const tabs = `<div class="bar"><button class="${EXT == 'co' ? 'b1' : ''}" onclick="EXT='co';go()">Company expenses (${rs(D.exp.reduce((a, x) => a + x.amt, 0))})</button><button class="${EXT == 'pu' ? 'b1' : ''}" onclick="EXT='pu';go()">Linked to purchases (${rs((D.pexp || []).reduce((a, x) => a + x.amt, 0))})</button><input type="month" value="${EXM}" onchange="EXM=this.value;go()" title="Month (clear for all)"></div>`;
  if (EXT == 'pu') return `<h1>Expenses</h1>${tabs}<div class="bar"><button class="b1" onclick="pexpForm()">+ Expense on a purchase</button><button onclick="catPForm()">+ Cost type</button></div><p class="m">These costs belong to one purchase. They are added to the stone’s cost, so they are not in this month’s expenses; they come out through Cost of stones sold when the stone is sold.</p><div class="card">${tbl(['Date', 'Purchase', 'Stone', 'Cost type', 'Description', '#Amount', ''], pu.map(x => { const p = D.purchases.find(y => y.id == x.purchase) || {}, z = S(x.stone || p.stone); return `<tr><td>${x.date}</td><td>${e(p.no || '')} ${e(P(p.party))}</td><td>${e(z.code || '')} ${e(z.type || '')}</td><td>${e(x.cat)}</td><td>${e(x.desc || '')}</td><td class="r">${rs(x.amt)}</td><td><button class="sm" onclick="pexpDel('${x.id}')">Delete</button></td></tr>`; }).concat(pu.length ? [`<tr style="font-weight:700;background:var(--s2)"><td colspan="5">Total</td><td class="r">${rs(tp)}</td><td></td></tr>`] : []))}</div>`;
  return `<h1>Expenses</h1>${tabs}<div class="bar"><button class="b1" onclick="expForm()">+ Company expense</button><button onclick="Books.catForm('exp')">+ Category</button></div><p class="m">Company expenses reduce profit in the month they are paid. Each one is a voucher: debit the category ledger, credit the cash or bank account.</p><div class="card">${tbl(['Date', 'Category', 'Description', 'Paid from', '#Amount', ''], co.map(x => `<tr><td>${x.date}</td><td>${e(x.cat)}</td><td>${e(x.desc)}</td><td>${e(x.acct || '')}</td><td class="r">${rs(x.amt)}</td><td><button class="sm" onclick="expDel('${x.id}')">Delete</button></td></tr>`).concat(co.length ? [`<tr style="font-weight:700;background:var(--s2)"><td colspan="4">Total</td><td class="r">${rs(tc)}</td><td></td></tr>`] : []))}</div>`;
};
function expForm() {
  const cats = GemAcct.expCats(D).map(c => c.n);
  form('Add company expense', [{ k: 'date', l: 'Date', t: 'date' }, { k: 'cat', l: 'Category', o: cats }, { k: 'desc', l: 'Description' }, { k: 'amt', l: 'Amount (Rs)', t: 'number' }, { k: 'acct', l: 'Paid from', o: AC() }], { date: today() }, r => {
    if (!r.amt || !chk(r.acct, r.amt)) return false; const id = uid(); D.exp.push({ id, ...r }); cb('Out', r.acct, 'Expense: ' + r.cat + ' ' + r.desc, r.amt, r.date, id);
  });
}
function pexpForm() {
  const ps = D.purchases.filter(p => p.cost > 0 && owned(S(p.stone))).slice().reverse().map(p => ({ v: p.id, t: (p.no || 'Purchase') + ' · ' + (S(p.stone).code || '') + ' ' + (S(p.stone).type || '') + ' · ' + P(p.party) }));
  if (!ps.length) return alert('There is no purchase of a stone you still own. Buy a stone first, or use a company expense.');
  form('Expense on a purchase', [{ k: 'purchase', l: 'Purchase this cost belongs to', o: ps }, { k: 'date', l: 'Date', t: 'date' }, { k: 'cat', l: 'Cost type', o: PCATS() }, { k: 'desc', l: 'Description' }, { k: 'amt', l: 'Amount (Rs)', t: 'number' }, { k: 'acct', l: 'Paid from', o: AC() }], { date: today() }, r => {
    const p = D.purchases.find(x => x.id == r.purchase), z = S(p.stone); if (!r.amt || !chk(r.acct, r.amt)) return false;
    const id = uid(); D.pexp.push({ id, purchase: p.id, stone: z.id, date: r.date, cat: r.cat, desc: r.desc, amt: r.amt, acct: r.acct });
    p.landed = (p.landed || 0) + r.amt; z.cost = Math.round(((z.cost || 0) + r.amt) * 100) / 100; cb('Out', r.acct, 'Purchase expense: ' + r.cat + ' ' + z.code, r.amt, r.date, id); log('Purchase expense ' + rs(r.amt) + ' (' + r.cat + ') added to the cost of ' + z.code);
  });
}
/* cheques that paid an expense: a cleared one cannot be undone by deleting; one still pending is cancelled with it
   (our own cheque leaf stays used, a customer's cheque goes back into Cheques in hand) */
function expChqUndo(key, id) {
  const L = (D.chq || []).filter(c => c[key] === id && !c.voidAll && c.status !== 'Cancelled' && c.status !== 'Returned');
  if (L.some(c => c.status === 'Cleared')) { alert('Cheque ' + L.filter(c => c.status === 'Cleared').map(c => c.no).join(', ') + ' for this expense has already cleared, so the expense cannot simply be deleted. Record a refund (Receipt voucher) or a correcting journal instead.'); return false; }
  return () => L.forEach(c => { if (c.endorse) { const rc = D.chq.find(k => k.id === c.endorse); if (rc) { rc.status = 'Pending'; delete rc.endTo; delete rc.endDate; } D.chq = D.chq.filter(k => k.id !== c.id); } else { c.status = 'Cancelled'; c.voidAll = true; c.retReason = 'Expense deleted'; c.retDate = today(); } });
}
function expDel(id) {
  const x = D.exp.find(y => y.id == id); if (!x) return; if (locked(x.date)) return lockMsg();
  const undo = expChqUndo('expId', id); if (undo === false) return;
  if (!confirm('Delete this expense?' + (x.chq ? '\n\nIts cheque is cancelled too (a customer cheque goes back into Cheques in hand).' : ''))) return;
  undo(); D.sales.forEach(z => { if (x.sale && z.id == x.sale) z.comm = Math.max(0, (z.comm || 0) - x.amt); }); D.exp = D.exp.filter(y => y.id != id); D.cash = D.cash.filter(y => y.ref != id); log('Expense deleted: ' + x.cat + ' ' + rs(x.amt)); save(); go();
}
function pexpDel(id) {
  const x = D.pexp.find(y => y.id == id); if (!x) return; if (locked(x.date)) return lockMsg();
  const undo = expChqUndo('pexpId', id); if (undo === false) return;
  const p = D.purchases.find(y => y.id == x.purchase) || {}, z = S(x.stone || p.stone);
  if (!owned(z)) return alert('The stone is no longer in stock (sold, returned or cut), so this cost cannot be removed without changing past profit. Add a correcting entry instead.');
  if (!confirm('Delete this purchase expense? The stone’s cost goes down by ' + rs(x.amt) + ' and the payment is removed from the Cash Book.')) return;
  undo(); z.cost = Math.round(((z.cost || 0) - x.amt) * 100) / 100; if (p.id) p.landed = Math.max(0, (p.landed || 0) - x.amt); D.pexp = D.pexp.filter(y => y.id != id); D.cash = D.cash.filter(y => y.ref != id); save(); go();
}
function catPForm() { form('New cost type', [{ k: 'n', l: 'Name (e.g. Import duty)' }], {}, r => { r.n = (r.n || '').trim(); if (!r.n || PCATS().some(c => c.toLowerCase() == r.n.toLowerCase())) return false; D.pcat = PCATS().concat(r.n); }); }
