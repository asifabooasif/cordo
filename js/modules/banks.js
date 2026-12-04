/* Gem ERP :: modules/banks.js
   Items 1, 2 and 6 of the business notes: Add supplier, Create bank account, Investors' details.
   - Bank accounts: bank, branch, account number, type (current, savings, overdraft, cash), opening balance, ledger link.
   - Add supplier / customer with an opening balance (what you owed or were owed when you started using the system).
   - Investors: capital put in, money taken back, profit share agreed, profit credited, and a full ledger statement. */
const KINDS = [{ v: 'current', t: 'Bank – current account' }, { v: 'savings', t: 'Bank – savings account' }, { v: 'od', t: 'Bank – overdraft / loan account (liability)' }, { v: 'cash', t: 'Cash in hand (till, safe)' }];
const bankOf = n => (D.banks || []).find(b => b.n === n) || null;
pages.banks = function () {
  const Jx = GemAcct.build(D), M = GemAcct.balances(Jx), pend = D.chq.filter(c => c.status == 'Pending' && !c.endorse && !c.voidAll);
  const rows = AC().map(a => {
    const b = bankOf(a) || {}, bal = (M['a:' + a] || { bal: 0 }).bal, pr = pend.filter(c => c.acct == a && c.type == 'Received').reduce((s, c) => s + c.amt, 0), pi = pend.filter(c => c.acct == a && c.type == 'Issued').reduce((s, c) => s + c.amt, 0);
    return `<tr><td><b>${e(a)}</b></td><td>${e(b.bank || '')}${b.branch ? '<div class="m">' + e(b.branch) + '</div>' : ''}</td><td>${e(b.no || '')}</td><td>${e((KINDS.find(k => k.v == b.kind) || { t: /^cash/i.test(a) ? 'Cash in hand' : 'Bank' }).t.replace('Bank – ', ''))}</td><td class="r"><b class="${bal < 0 ? 'bad' : ''}">${rs(bal)}</b></td><td class="r m">${pr ? '+' + rs(pr) : ''} ${pi ? '−' + rs(pi) : ''}</td><td><button class="sm" onclick="Books.open('a:${a}')">Ledger</button> <button class="sm" onclick="bankForm('${a}')">Edit</button></td></tr>`;
  });
  const tot = AC().reduce((s, a) => s + (M['a:' + a] || { bal: 0 }).bal, 0);
  return `<h1>Bank Accounts</h1><div class="bar"><button class="b1" onclick="bankForm()">+ Create bank account</button><button onclick="Vch.contra()">Transfer</button><button onclick="location.hash='bankrec'">Reconcile</button><button onclick="location.hash='cheques'">Cheques</button></div><div class="kp"><div class="k"><small>Accounts</small><b>${AC().length}</b></div><div class="k"><small>Total money</small><b>${rs(tot)}</b></div><div class="k"><small>Cheques waiting</small><b>${pend.length}</b></div></div><div class="card" style="overflow:auto">${tbl(['Account', 'Bank / branch', 'Account no', 'Type', '#Balance', '#Pending cheques', ''], rows)}</div><p class="m">Each account has its own ledger in the books. An overdraft account is shown under Loans (liability) in the balance sheet. “Pending cheques” shows received (+) and issued (−) cheques not yet cleared; they change the balance only when cleared.</p>`;
};
function bankForm(name) {
  const old = name ? bankOf(name) || { n: name, kind: /^cash/i.test(name) ? 'cash' : 'current' } : null;
  form(name ? 'Edit account ' + name : 'Create bank account', [{ k: 'n', l: 'Account name (short, e.g. HNB-Current)' }, { k: 'kind', l: 'Account type', o: KINDS }, { k: 'bank', l: 'Bank name' }, { k: 'branch', l: 'Branch' }, { k: 'no', l: 'Account number' }, { k: 'holder', l: 'Account holder' }, ...(name ? [] : [{ k: 'open', l: 'Opening balance (Rs; negative if overdrawn)', t: 'number' }])], old || { kind: 'current' }, r => {
    const n = (r.n || '').trim().replace(/\s+/g, '-'); if (!n) return alert('Enter an account name.'), false;
    if (!name && AC().includes(n)) return alert('An account with this name already exists.'), false;
    if (name && n !== name && AC().includes(n)) return alert('That name is already used.'), false;
    D.banks = D.banks || []; let m = D.banks.find(b => b.n === name);
    if (name && n !== name) { if (D.cash.length && !confirm('Rename the account in every Cash Book line too?')) return false; D.cash.forEach(c => { if (c.acct === name) c.acct = n; }); D.chq.forEach(c => { if (c.acct === name) c.acct = n; }); (D.chqbooks || []).forEach(c => { if (c.acct === name) c.acct = n; }); D.exp.forEach(c => { if (c.acct === name) c.acct = n; }); D.accts = AC().map(a => a === name ? n : a); if (D.open && name in D.open) { D.open[n] = D.open[name]; delete D.open[name]; } }
    const rec = { id: (m && m.id) || uid(), n, kind: r.kind, bank: r.bank || '', branch: r.branch || '', no: r.no || '', holder: r.holder || '' };
    if (m) Object.assign(m, rec); else D.banks.push(rec);
    if (!name) { D.accts = AC().includes(n) ? AC() : [...AC(), n]; if (r.open) { D.open = D.open || {}; D.open[n] = r.open; } }
    log((name ? 'Edited' : 'Created') + ' account ' + n);
  });
}

/* ---------- Add supplier / customer (dedicated forms with an opening balance) ---------- */
function partyAddForm(type) {
  const sup = type === 'Supplier';
  form(sup ? 'Add supplier' : type === 'Investor' ? 'Add investor' : 'Add customer', [{ k: 'name', l: sup ? 'Supplier / company name' : 'Name' }, { k: 'phone', l: 'Phone' }, { k: 'address', l: 'Address' }, { k: 'country', l: 'Country' }, ...(type === 'Customer' ? [{ k: 'limit', l: 'Credit limit Rs (0 = none)', t: 'number' }, { k: 'terms', l: 'Payment terms in days', t: 'number' }] : []), { k: 'nic', l: sup ? 'Business reg / NIC no (optional)' : 'NIC / passport no (optional)' }, { k: 'bankd', l: sup ? 'Their bank details for payments (optional)' : 'Bank details (optional)' }, { k: 'ob', l: sup ? 'Amount you already owe them when starting (Rs)' : type === 'Customer' ? 'Amount they already owe you when starting (Rs)' : 'Capital already put in when starting (Rs)', t: 'number' }], { type }, r => {
    r.name = (r.name || '').trim(); if (!r.name) return alert('Enter a name.'), false;
    if (D.parties.some(p => p.name.toLowerCase() === r.name.toLowerCase() && p.type === type)) return alert('A ' + type.toLowerCase() + ' with this name already exists.'), false;
    D.parties.push({ id: uid(), type, ...r, obt: type === 'Customer' ? 'Dr' : 'Cr', vip: 'No' }); log('Added ' + type.toLowerCase() + ' ' + r.name);
  });
}
const supForm = () => partyAddForm('Supplier'), custForm = () => partyAddForm('Customer'), invForm = () => partyAddForm('Investor');

/* ---------- Investors ---------- */
const invParties = () => D.parties.filter(p => p.type === 'Investor');
function invData(Jx, M, p) {
  const b = GemAcct.book(Jx, 'p:' + p.id), put = b.rows.filter(r => r.cr && /^(Receipt|Payment)$/.test(r.v.type) && !/Profit/i.test(r.v.narr)).reduce((a, r) => a + r.cr, 0) + (p.ob > 0 && (p.obt || 'Cr') === 'Cr' ? p.ob : 0);
  const back = b.rows.filter(r => r.dr).reduce((a, r) => a + r.dr, 0), prof = b.rows.filter(r => r.cr && r.v.type === 'Journal').reduce((a, r) => a + r.cr, 0);
  return { b, put, back, prof, bal: -(M['p:' + p.id] || { bal: 0 }).bal };
}
pages.investors = function () {
  const Jx = GemAcct.build(D), M = GemAcct.balances(Jx), L = invParties(), F = GemAcct.finals(Jx, '0000-01-01', '9999-12-31');
  const tot = L.reduce((a, p) => a + invData(Jx, M, p).bal, 0);
  return `<h1>Investors</h1><div class="bar"><button class="b1" onclick="invForm()">+ Add investor</button></div><div class="kp"><div class="k"><small>Investors</small><b>${L.length}</b></div><div class="k"><small>Owed to investors (capital + profit)</small><b>${rs(tot)}</b></div><div class="k"><small>Profit to date</small><b class="${F.profit < 0 ? 'bad' : 'ok'}">${rs(F.profit)}</b></div></div><p class="m">An investor’s money is a capital liability: when they put money in, the bank is debited and the investor’s ledger credited. Withdrawals debit the investor. “Allocate profit” credits their agreed share of the profit to their account with a journal.</p><div class="card" style="overflow:auto">${tbl(['Investor', 'Phone', '#Capital in', '#Taken out', '#Profit credited', '#Total owed', '#Due now (lots)', ''], L.map(p => { const d = invData(Jx, M, p); return `<tr><td><b>${e(p.name)}</b>${p.nic ? '<div class="m">' + e(p.nic) + '</div>' : ''}</td><td>${e(p.phone || '')}</td><td class="r">${rs(d.put)}</td><td class="r">${rs(d.back)}</td><td class="r">${rs(d.prof)}</td><td class="r"><b>${rs(d.bal)}</b></td><td class="r">${rs(lotDueNow(p.id))}</td><td><button class="sm" onclick="invLots('${p.id}')">Lots</button>${typeof partnerRows == 'function' && partnerRows().some(r => r.party == p.id && !r.inv) ? ` <button class="sm" onclick="partnerView('${p.id}')">Stone shares</button>` : ''} <button class="sm" onclick="invIn('${p.id}')">Capital in</button> <button class="sm" onclick="invOut('${p.id}')">Pay out</button> <button class="sm" onclick="invProfit('${p.id}')">Allocate profit</button> <button class="sm" onclick="Books.open('p:${p.id}')">Ledger</button> <button class="sm" onclick="invEdit('${p.id}')">Details</button></td></tr>`; }))}</div>`;
};
function invEdit(id) { const p = D.parties.find(x => x.id == id); form('Investor details – ' + p.name, [{ k: 'name', l: 'Name' }, { k: 'phone', l: 'Phone' }, { k: 'address', l: 'Address' }, { k: 'nic', l: 'NIC / passport no' }, { k: 'bankd', l: 'Bank details for payments' }, { k: 'share', l: 'Agreed profit share %', t: 'number' }, { k: 'since', l: 'Invested since', t: 'date' }, { k: 'note', l: 'Agreement notes' }], p, r => { if (!r.name) return false; Object.assign(p, r); }); }
function invIn(id) { Vch.cashVoucher('In', { led: 'p:' + id, narr: 'Capital from ' + P(id) }); }
function invOut(id) { invPay(id); }
function invProfit(id) {
  const p = D.parties.find(x => x.id == id); if (!(p.share > 0)) return alert('Set the agreed profit share % in Details first.');
  form('Allocate profit to ' + p.name, [{ k: 'from', l: 'Profit from', t: 'date' }, { k: 'to', l: 'to', t: 'date' }, { k: 'amt', l: 'Amount to credit (Rs) — leave 0 to calculate from the period', t: 'number' }], { from: today().slice(0, 7) + '-01', to: today() }, r => {
    let amt = r.amt; if (!amt) { const F = GemAcct.finals(GemAcct.build(D), r.from, r.to); if (F.profit <= 0) return alert('There is no profit in this period (' + rs(F.profit) + ').'), false; amt = Math.round(F.profit * p.share) / 100; if (!confirm('Profit for ' + r.from + ' to ' + r.to + ' is ' + rs(F.profit) + '. Credit ' + p.share + '% = ' + rs(amt) + ' to ' + p.name + '?')) return false; }
    if (locked(r.to)) return alert('Books are locked up to ' + D.lock + '.'), false;
    if (!D.leds.some(l => l.id === 'invdist')) { /* uses the built-in ledger */ }
    D.vch.push({ id: uid(), no: GemAcct.nextNo(D, 'JV'), date: r.to, narr: 'Profit share ' + p.share + '% to ' + p.name + ' for ' + r.from + ' to ' + r.to, lines: [{ l: 'invdist', dr: amt, cr: 0 }, { l: 'p:' + p.id, dr: 0, cr: amt }] }); log('Profit ' + rs(amt) + ' credited to investor ' + p.name);
  });
}

/* what an investor can be paid now across all lots: capital released by sales + profit share - already paid */
const lotDueNow = id => Math.round(GemAcct.lotReport(D).reduce((a, r) => a + r.inv.filter(x => x.party === id).reduce((b, x) => b + x.due, 0), 0) * 100) / 100;
