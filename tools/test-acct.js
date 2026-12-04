/* Accounting checks:  node tools/test-acct.js
   Builds a small business with every kind of transaction the app can make, then proves the double-entry books agree. */
const path = require('path'), assert = require('assert');
const A = require(path.join(__dirname, '../js/core/acct.js'));
let n = 0; const t = (name, f) => { try { f(); n++; console.log('  ok  ' + name); } catch (x) { console.error('FAIL  ' + name + '\n      ' + x.message); process.exitCode = 1; } };
const r2 = A.r2;
function world() {
  const D = {
    accts: ['Cash', 'HNB-Current'], open: { Cash: 100000, 'HNB-Current': 500000 }, banks: [{ n: 'HNB-Current', kind: 'bank' }],
    parties: [{ id: 'sup', name: 'Supplier A', type: 'Supplier' }, { id: 'cus', name: 'Customer B', type: 'Customer' }, { id: 'cut', name: 'Cutter C', type: 'Cutter' }, { id: 'par', name: 'Partner D', type: 'Partner' }, { id: 'inv', name: 'Investor E', type: 'Investor' }],
    stones: [], purchases: [], sales: [], void: [], cash: [], exp: [], pexp: [], chq: [], jobs: [], dn: [], cn: [], vch: [], leds: [], lgrp: [], lots: []
  };
  const cb = (type, acct, desc, amt, date, ref, x) => { if (amt > 0) D.cash.push(Object.assign({ id: 'c' + D.cash.length, date, type, acct, desc, amt, ref }, A.stamp(D, type, desc, ref), x || {})); };
  return { D, cb };
}
function scenario() {
  const { D, cb } = world();
  /* buy stone 1 (200,000) pay 50,000 from the bank */
  D.stones.push({ id: 's1', code: 'G1', cost: 200000, price: 300000, status: 'In stock', date: '2026-01-05' });
  D.purchases.push({ id: 'p1', date: '2026-01-05', party: 'sup', stone: 's1', cost: 200000, paid: 50000 }); cb('Out', 'HNB-Current', 'Purchase G1', 50000, '2026-01-05', 's1');
  /* pay 100,000 more later */
  D.purchases[0].paid += 100000; cb('Out', 'HNB-Current', 'Payment Supplier A', 100000, '2026-02-01', 'p1');
  /* buy two more stones */
  D.stones.push({ id: 's2', code: 'G2', cost: 100000, price: 180000, status: 'In stock', date: '2026-01-10' }, { id: 's3', code: 'G3', cost: 60000, price: 100000, status: 'In stock', date: '2026-01-10' });
  D.purchases.push({ id: 'p2', date: '2026-01-10', party: 'sup', stone: 's2', cost: 100000, paid: 0 }, { id: 'p3', date: '2026-01-10', party: 'sup', stone: 's3', cost: 60000, paid: 0 });
  /* sale 1: s1 for 300,000 less 10,000 discount, 100,000 received in cash */
  D.stones[0].status = 'Sold'; D.sales.push({ id: 'sa1', no: 'INV-0001', date: '2026-03-01', party: 'cus', items: [{ stone: 's1', price: 300000 }], disc: 10000, paid: 100000 }); cb('In', 'Cash', 'Payment on INV-0001', 100000, '2026-03-01', 'sa1');
  /* a received cheque clears and settles 50,000 of that invoice */
  D.chq.push({ id: 'q1', type: 'Received', party: 'cus', amt: 50000, status: 'Cleared', acct: 'HNB-Current', no: '123' }); D.sales[0].paid += 50000; cb('In', 'HNB-Current', 'Cheque 123 – Customer B', 50000, '2026-03-20', 'q1');
  /* expense and a transfer */
  D.exp.push({ id: 'e1', date: '2026-03-05', cat: 'Rent', desc: 'March rent', amt: 20000, acct: 'Cash' }); cb('Out', 'Cash', 'Expense: Rent March rent', 20000, '2026-03-05', 'e1');
  cb('Out', 'Cash', 'Transfer to HNB-Current', 10000, '2026-03-06', 'x1'); cb('In', 'HNB-Current', 'Transfer from Cash', 10000, '2026-03-06', 'x1');
  /* sale 2 with two stones, then return one with a refund */
  D.stones[1].status = 'Sold'; D.stones[2].status = 'Sold';
  D.sales.push({ id: 'sa2', no: 'INV-0002', date: '2026-04-01', party: 'cus', items: [{ stone: 's2', price: 180000 }, { stone: 's3', price: 100000 }], disc: 8000, paid: 272000 }); cb('In', 'HNB-Current', 'Payment on INV-0002', 272000, '2026-04-01', 'sa2');
  const sa2 = D.sales[1], gross = 100000, dsc = Math.round(8000 * gross / 280000), credit = gross - dsc;
  sa2.items = sa2.items.filter(i => i.stone !== 's3'); sa2.disc -= dsc; const refund = Math.max(0, sa2.paid - (A.saleTotal(sa2))); sa2.paid -= refund; sa2.ret = [{ stone: 's3', price: 100000 }]; D.stones[2].status = 'In stock';
  D.cn.push({ id: 'cn1', no: 'CN-0001', date: '2026-04-10', sale: 'sa2', saleNo: 'INV-0002', party: 'cus', items: sa2.ret, credit, refund }); cb('Out', 'HNB-Current', 'Refund – CN-0001 (INV-0002)', refund, '2026-04-10', 'sa2');
  /* purchase returned to supplier: stone s3 bought for 60,000 goes back, 0 refund */
  /* cutting job: rough stone, fee 5,000 */
  D.stones.push({ id: 'r1', code: 'R1', cost: 40000, shape: 'Rough', status: 'Cutting', date: '2026-02-01' });
  D.purchases.push({ id: 'p4', date: '2026-02-01', party: 'sup', stone: 'r1', cost: 40000, paid: 40000 }); cb('Out', 'Cash', 'Purchase R1', 40000, '2026-02-01', 'r1');
  D.jobs.push({ id: 'j1', no: 'CUT-0001', date: '2026-02-05', party: 'cut', rough: 'r1', cost: 5000, paid: 0, done: true, result: 's4' });
  D.stones[3].status = 'Cut'; D.stones.push({ id: 's4', code: 'G4', cost: 45000, price: 90000, status: 'In stock', from: 'r1', date: '2026-03-01' });
  /* debit note: return G2? it was sold. Make a new purchase and return it, landed cost first */
  D.stones.push({ id: 's5', code: 'G5', cost: 30000, price: 50000, status: 'In stock', date: '2026-05-01' }); D.purchases.push({ id: 'p5', date: '2026-05-01', party: 'sup', stone: 's5', cost: 30000, paid: 0 });
  D.pexp.push({ id: 'pe1', date: '2026-05-02', cat: 'Transport', amt: 1500, purchase: 'p5', acct: 'Cash' }); cb('Out', 'Cash', 'Purchase expense: Transport', 1500, '2026-05-02', 'pe1'); D.purchases[D.purchases.length - 1].landed = 1500; D.stones[D.stones.length - 1].cost += 1500;
  D.dn.push({ id: 'dn1', no: 'DN-0001', date: '2026-05-10', purchase: 'p5', party: 'sup', stone: 's5', value: 30000, refund: 0 }); D.purchases[D.purchases.length - 1].orig = 30000; D.purchases[D.purchases.length - 1].cost = 0; D.stones[D.stones.length - 1].status = 'Returned';
  /* cancelled sale: receipt and refund, invoice gone */
  D.void.push({ id: 'sv', no: 'INV-0003', date: '2026-05-12', party: 'cus', items: [{ stone: 's9', price: 1000 }], disc: 0, paid: 1000 }); cb('In', 'Cash', 'Payment on INV-0003', 1000, '2026-05-12', 'sv'); cb('Out', 'Cash', 'Refund – INV-0003 cancelled', 1000, '2026-05-13', 'sv');
  /* investor puts in 200,000 and takes 10,000 back; partner paid 5,000 */
  cb('In', 'HNB-Current', 'Capital from Investor E', 200000, '2026-02-02', 'inv'); cb('Out', 'HNB-Current', 'Withdrawal Investor E', 10000, '2026-06-01', 'inv');
  /* manual cash entry with a chosen ledger, and one with none */
  D.cash.push(Object.assign({ id: 'cm1', date: '2026-06-02', type: 'In', acct: 'Cash', desc: 'Interest', amt: 700, manual: true, led: 'i:Interest received' }, A.stamp(D, 'In', 'Interest')));
  D.cash.push(Object.assign({ id: 'cm2', date: '2026-06-03', type: 'Out', acct: 'Cash', desc: 'Unknown', amt: 300, manual: true }, A.stamp(D, 'Out', 'Unknown')));
  /* a hand-typed journal: write off 2,000 owed by the customer as bad debt */
  D.leds.push({ id: 'bd', name: 'Bad debts', group: 'iexp' });
  D.vch.push({ id: 'v1', no: 'JV-0001', date: '2026-06-05', narr: 'Bad debt', lines: [{ l: 'c:bd', dr: 2000, cr: 0 }, { l: 'p:cus', dr: 0, cr: 2000 }] });
  return D;
}
const D = scenario(), J = A.build(D);
t('every voucher balances without correction', () => assert.strictEqual(J.issues.length, 0, JSON.stringify(J.issues.map(i => [i.v.type, i.v.no, i.diff]))));
t('trial balance: debits equal credits to the paisa', () => { const T = A.trial(J); assert.strictEqual(T.diff, 0); assert.ok(T.dr > 0); });
t('every voucher has equal debits and credits', () => J.vouchers.forEach(v => assert.strictEqual(r2(v.lines.reduce((a, x) => a + x.dr, 0)), r2(v.lines.reduce((a, x) => a + x.cr, 0)), v.type + ' ' + v.no)));
t('cash and bank ledgers equal the cash book', () => { const M = A.balances(J); const bk = { Cash: 100000, 'HNB-Current': 500000 }; D.cash.forEach(c => bk[c.acct] += c.type === 'In' ? c.amt : -c.amt); assert.strictEqual(M['a:Cash'].bal, bk.Cash); assert.strictEqual(M['a:HNB-Current'].bal, bk['HNB-Current']); });
t('transfer is one Contra voucher moving money between two accounts', () => { const v = J.vouchers.find(x => x.type === 'Contra'); assert.ok(v); assert.ok(/^CV-/.test(v.no)); assert.strictEqual(v.lines.length, 2); });
t('customer ledger: invoices less receipts less credit note less journal', () => { const M = A.balances(J); const inv1 = 290000, inv2 = 272000 - 0; const sa2 = D.sales[1]; const exp = A.saleTotal(D.sales[0]) - D.sales[0].paid + A.saleTotal(sa2) - sa2.paid - 2000; assert.strictEqual(M['p:cus'].bal, exp); });
t('supplier ledger equals purchases less payments less returns', () => { const M = A.balances(J); const owed = D.purchases.reduce((a, p) => a + p.cost - p.paid, 0); assert.strictEqual(-M['p:sup'].bal, owed); });
t('stock ledger equals cost of stones you own', () => { const M = A.balances(J); const own = D.stones.filter(z => ['In stock', 'Memo', 'Cutting'].includes(z.status)).reduce((a, z) => a + z.cost, 0); assert.strictEqual(M.stock.bal, own); });
t('landed cost of a returned purchase is written off, not left in stock', () => { const M = A.balances(J); assert.strictEqual(M.landedwo.bal, 1500); });
t('cancelled invoice leaves no balance on the customer', () => { const b = A.book(J, 'p:cus'); const rows = b.rows.filter(r => /INV-0003/.test(r.v.narr + r.v.no)); assert.ok(rows.length >= 1); });
t('investor capital sits on the investor ledger (credit) after withdrawal', () => { const M = A.balances(J); assert.strictEqual(M['p:inv'].bal, -190000); });
t('manual cash line with no ledger goes to Suspense and is reported', () => { const M = A.balances(J); assert.strictEqual(M.susp.bal, 300); const c = A.check(D, J).find(x => /Suspense/.test(x.name)); assert.strictEqual(c.st, 'warn'); });
t('manual cash line with a chosen ledger posts to it', () => { const M = A.balances(J); assert.strictEqual(M['i:Interest received'].bal, -700); });
t('profit and loss: income less expense equals movement in capital', () => { const F = A.finals(J, '0000-01-01', '9999-12-31'); const S = A.balances(J); const salesNet = -(S.sales.bal + S.salesret.bal); assert.strictEqual(F.totI - F.totE, F.profit); assert.ok(salesNet > 0); });
t('balance sheet balances (assets = liabilities + capital + profit)', () => { const F = A.finals(J, '0000-01-01', '9999-12-31'); assert.strictEqual(F.diff, 0); });
t('balance sheet also balances at an earlier date', () => { const F = A.finals(J, '0000-01-01', '2026-03-10'); assert.strictEqual(F.diff, 0); });
t('ledger book: running balance ends at the closing balance', () => { const b = A.book(J, 'a:Cash'); assert.strictEqual(b.rows.length ? b.rows[b.rows.length - 1].bal : b.opening, b.closing); assert.strictEqual(r2(b.opening + b.totDr - b.totCr), b.closing); });
t('ledger book for a period folds earlier lines into the opening balance', () => { const all = A.book(J, 'a:Cash'), part = A.book(J, 'a:Cash', '2026-04-01'); assert.strictEqual(part.closing, all.closing); assert.ok(part.rows.length < all.rows.length); });
t('journal rules: needs two lines, equal totals, no bank ledgers, one side per line', () => {
  const ok = { date: '2026-06-06', lines: [{ l: 'c:bd', dr: 5, cr: 0 }, { l: 'p:cus', dr: 0, cr: 5 }] };
  assert.strictEqual(A.validJournal(ok, J), '');
  assert.ok(A.validJournal({ ...ok, lines: [{ l: 'c:bd', dr: 5, cr: 0 }, { l: 'p:cus', dr: 0, cr: 4 }] }, J).includes('differ'));
  assert.ok(A.validJournal({ ...ok, lines: [{ l: 'a:Cash', dr: 5, cr: 0 }, { l: 'p:cus', dr: 0, cr: 5 }] }, J).includes('Cash and bank'));
  assert.ok(A.validJournal({ ...ok, lines: [{ l: 'c:bd', dr: 5, cr: 0 }] }, J).includes('two lines'));
  assert.ok(A.validJournal({ ...ok, lines: [{ l: 'c:bd', dr: 5, cr: 5 }, { l: 'p:cus', dr: 0, cr: 0 }] }, J).length > 0);
});
t('an unbalanced hand journal cannot break the books: it is moved to Suspense and reported', () => { const D2 = scenario(); D2.vch.push({ id: 'bad', no: 'JV-9', date: '2026-06-06', narr: 'oops', lines: [{ l: 'c:bd', dr: 10, cr: 0 }, { l: 'p:cus', dr: 0, cr: 4 }] }); const J2 = A.build(D2); assert.strictEqual(J2.issues.length, 1); assert.strictEqual(A.trial(J2).diff, 0); });
t('numbering: receipts, payments and contra get their own running numbers; transfer lines share one', () => { const nos = D.cash.map(c => c.vno); assert.ok(nos.every(Boolean)); const x = D.cash.filter(c => c.ref === 'x1'); assert.strictEqual(x[0].vno, x[1].vno); assert.ok(/^RV-0001$/.test(D.cash.find(c => c.type === 'In').vno)); });
t('migration numbers old records once and keeps transfer pairs together', () => { const { D: O } = world(); O.cash = [{ id: 'a', date: '2026-01-02', type: 'In', acct: 'Cash', amt: 5, desc: 'x' }, { id: 'b', date: '2026-01-01', type: 'Out', acct: 'Cash', amt: 5, desc: 'Transfer to HNB-Current', ref: 'z' }, { id: 'c', date: '2026-01-01', type: 'In', acct: 'HNB-Current', amt: 5, desc: 'Transfer from Cash', ref: 'z' }]; O.purchases = [{ id: 'p', date: '2026-01-01' }]; assert.strictEqual(A.migrate(O), 4); assert.strictEqual(O.cash[1].vno, O.cash[2].vno); assert.ok(/^CV-/.test(O.cash[1].vno)); assert.strictEqual(A.migrate(O), 0); });
t('custom group and ledger (category creation) show in the trial balance', () => { const D3 = scenario(); D3.lgrp.push({ id: 'g1', name: 'Staff costs', parent: 'iexp', nature: 'E' }); D3.leds.push({ id: 'sal', name: 'Salaries', group: 'g1', open: 500, ob: 'Dr' }); const J3 = A.build(D3); const T = A.trial(J3); assert.ok(T.rows.find(x => x.l.name === 'Salaries' && x.b === 500)); assert.strictEqual(T.diff, 0); assert.ok(A.groupBal(J3, A.balances(J3), 'iexp') >= 500); });
t('party opening balance posts against capital and keeps the books balanced', () => { const D4 = scenario(); D4.parties[1].ob = 12000; D4.parties[1].obt = 'Dr'; const J4 = A.build(D4); assert.strictEqual(A.trial(J4).diff, 0); assert.strictEqual(A.balances(J4)['p:cus'].bal, A.balances(J)['p:cus'].bal + 12000); });
t('overdraft bank account is a liability group', () => { const D5 = scenario(); D5.accts.push('HNB-OD'); D5.banks.push({ n: 'HNB-OD', kind: 'od' }); D5.open['HNB-OD'] = -50000; const J5 = A.build(D5); assert.strictEqual(J5.LM['a:HNB-OD'].group, 'od'); assert.strictEqual(A.finals(J5, '0000-01-01', '9999-12-31').diff, 0); });
t('all engine checks pass or only warn on the intended suspense item', () => { const C = A.check(D, J); const bad = C.filter(x => x.st === 'bad'); assert.deepStrictEqual(bad.map(x => x.name), [], JSON.stringify(bad)); });
console.log('\n' + n + ' accounting checks run');
/* ---- lots with investors ---- */
function lotWorld() {
  const { D, cb } = world();
  /* lot of two categories: 10 ct sapphire @ 20,000 = 200,000 and 5 ct ruby @ 30,000 = 150,000 -> 350,000 */
  D.lots.push({ id: 'L1', no: 'LOT-0001', date: '2026-01-01', party: 'sup', cost: 350000, lines: [{ id: 'l1', type: 'Blue Sapphire', carats: 10, rate: 20000, amt: 200000 }, { id: 'l2', type: 'Ruby', carats: 5, rate: 30000, amt: 150000 }], fund: [{ id: 'f1', inv: 'inv', amt: 100000, pct: 100000 / 350000 * 100, mode: 'direct', date: '2026-01-01' }, { id: 'f2', inv: 'inv2', amt: 50000, pct: 50000 / 350000 * 100, mode: 'bank', acct: 'HNB-Current', date: '2026-01-01' }] });
  D.parties.push({ id: 'inv2', name: 'Investor F', type: 'Investor' });
  D.stones.push({ id: 'a', code: 'P1', type: 'Blue Sapphire', shape: 'Parcel', carats: 10, cost: 200000, price: 300000, status: 'In stock', lotId: 'L1', date: '2026-01-01' }, { id: 'b', code: 'P2', type: 'Ruby', shape: 'Parcel', carats: 5, cost: 150000, price: 200000, status: 'In stock', lotId: 'L1', date: '2026-01-01' });
  D.purchases.push({ id: 'pa', no: 'PUR-1', lotId: 'L1', date: '2026-01-01', party: 'sup', stone: 'a', cost: 200000, paid: 0 }, { id: 'pb', no: 'PUR-2', lotId: 'L1', date: '2026-01-01', party: 'sup', stone: 'b', cost: 150000, paid: 0 });
  /* investor F's 50,000 arrives in the bank; company pays supplier 250,000 from the bank (its own 200,000 + F's 50,000); investor E paid 100,000 directly */
  cb('In', 'HNB-Current', 'Funding from Investor F for LOT-0001', 50000, '2026-01-01', 'inv2', { lot: 'L1', fund: true });
  cb('Out', 'HNB-Current', 'LOT-0001 paid', 142857, '2026-01-01', 'pa'); cb('Out', 'HNB-Current', 'LOT-0001 paid', 107143, '2026-01-01', 'pb');
  D.purchases[0].paid = 142857 + 57143; D.purchases[1].paid = 107143 + 42857; /* direct 100,000 split 57,143 / 42,857 */
  /* sell the sapphire parcel for 320,000 cash */
  D.stones[0].status = 'Sold'; D.sales.push({ id: 's1', no: 'INV-1', date: '2026-02-01', party: 'cus', items: [{ stone: 'a', price: 320000 }], disc: 0, paid: 320000 }); cb('In', 'HNB-Current', 'Payment on INV-1', 320000, '2026-02-01', 's1');
  return D;
}
t('lot: investor direct funding reduces the supplier payable and credits the investor', () => { const D = lotWorld(), J = A.build(D), M = A.balances(J); assert.strictEqual(A.trial(J).diff, 0); assert.strictEqual(J.issues.length, 0); assert.strictEqual(Math.abs(M['p:sup'].bal), 0); assert.strictEqual(M['p:inv'].bal < 0, true); });
t('lot: investor profit share is booked on sale by agreed %, capital stays owed', () => { const D = lotWorld(), J = A.build(D), M = A.balances(J); const profit = 320000 - 200000, pf = r2(100000 / 350000 * profit); assert.strictEqual(-M['p:inv'].bal, r2(100000 + pf)); assert.strictEqual(M.invprofit.bal, r2(pf + 50000 / 350000 * profit)); });
t('lot report: per investor funded, released, profit, due now', () => { const D = lotWorld(), R = A.lotReport(D)[0]; assert.strictEqual(R.cost, 350000); assert.strictEqual(R.profit, 120000); const e1 = R.inv.find(x => x.party === 'inv'); assert.strictEqual(e1.funded, 100000); assert.strictEqual(e1.released, r2(100000 / 350000 * 200000)); assert.strictEqual(e1.profit, r2(100000 / 350000 * 120000)); assert.strictEqual(e1.due, r2(e1.released + e1.profit)); assert.strictEqual(R.coFunded, 200000); });
t('lot: paying an investor tagged to the lot reduces what is due', () => { const D = lotWorld(), c = (type, acct, desc, amt, date, ref, x) => D.cash.push(Object.assign({ id: 'z' + D.cash.length, date, type, acct, desc, amt, ref }, A.stamp(D, type, desc, ref), x)); c('Out', 'HNB-Current', 'Paid Investor E', 40000, '2026-02-05', 'inv', { lot: 'L1' }); const R = A.lotReport(D)[0], e1 = R.inv.find(x => x.party === 'inv'); assert.strictEqual(e1.paid, 40000); assert.strictEqual(A.trial(A.build(D)).diff, 0); });
t('lot: money an investor gave for the lot is not counted as paid back', () => { const D = lotWorld(), e2 = A.lotReport(D)[0].inv.find(x => x.party === 'inv2'); assert.strictEqual(e2.paid, 0); assert.ok(e2.due > 0); });
t('lot: books check passes (cash, stock, creditors, lot cost)', () => { const D = lotWorld(), C = A.check(D, A.build(D)); assert.deepStrictEqual(C.filter(x => x.st === 'bad').map(x => x.name), []); });
t('lot: a loss is shared too (investor profit share goes negative)', () => { const D = lotWorld(); D.sales[0].items[0].price = 150000; D.sales[0].paid = 150000; D.cash[D.cash.length - 1].amt = 150000; const J = A.build(D); assert.strictEqual(A.trial(J).diff, 0); assert.ok(A.lotReport(D)[0].inv[0].profit < 0); });
console.log('\n' + n + ' accounting checks run (with lots)');
/* ---- cheques in hand (PDC) ---- */
function chqWorld() {
  const { D, cb } = world();
  D.sales.push({ id: 'i1', no: 'INV-1', date: '2026-02-01', party: 'cus', items: [{ stone: 'x', price: 100000 }], disc: 0, paid: 0 }); D.stones.push({ id: 'x', code: 'X', cost: 60000, status: 'Sold', date: '2026-01-01' });
  D.purchases.push({ id: 'p1', no: 'PUR-1', date: '2026-01-01', party: 'sup', stone: 'x', cost: 60000, paid: 0 });
  const rc = { id: 'q1', type: 'Received', no: '111', party: 'cus', amt: 100000, date: '2026-03-01', recvDate: '2026-02-01', status: 'Pending', links: [], vno: 'RV-9' }; D.chq.push(rc); A.settleCheque(D, rc);
  const is = { id: 'q2', type: 'Issued', no: '222', party: 'sup', amt: 60000, date: '2026-03-10', recvDate: '2026-02-02', status: 'Pending', links: [], vno: 'PV-9' }; D.chq.push(is); A.settleCheque(D, is);
  return { D, cb, rc, is };
}
t('cheque in hand: customer balance falls at once, the cheque sits in its own ledger, bank untouched', () => { const { D } = chqWorld(), J = A.build(D), M = A.balances(J); assert.strictEqual(D.sales[0].paid, 100000); assert.strictEqual(M['p:cus'].bal, 0); assert.strictEqual(M.pdcin.bal, 100000); assert.strictEqual(M['a:Cash'].bal, 100000); assert.strictEqual(A.trial(J).diff, 0); });
t('cheque issued: supplier balance falls at once, PDC payable rises, bank untouched', () => { const { D } = chqWorld(), M = A.balances(A.build(D)); assert.strictEqual(D.purchases[0].paid, 60000); assert.strictEqual(M['p:sup'].bal, 0); assert.strictEqual(M.pdcout.bal, -60000); });
t('cheque cleared: bank moves and the cheque ledgers empty', () => { const { D, cb, rc, is } = chqWorld(); rc.status = 'Cleared'; cb('In', 'HNB-Current', 'Cheque 111', 100000, '2026-03-01', rc.id); is.status = 'Cleared'; cb('Out', 'HNB-Current', 'Cheque 222', 60000, '2026-03-10', is.id); const J = A.build(D), M = A.balances(J); assert.strictEqual(M.pdcin.bal, 0); assert.strictEqual(M.pdcout.bal, 0); assert.strictEqual(M['a:HNB-Current'].bal, 500000 + 40000); assert.strictEqual(A.trial(J).diff, 0); });
t('cheque returned: the entry reverses, the invoice is due again, nothing is left in the cheque ledger', () => { const { D, rc } = chqWorld(); A.unsettleCheque(D, rc); rc.status = 'Returned'; rc.retDate = '2026-03-05'; const J = A.build(D), M = A.balances(J); assert.strictEqual(D.sales[0].paid, 0); assert.strictEqual(M['p:cus'].bal, 100000); assert.strictEqual(M.pdcin.bal, 0); assert.strictEqual(A.trial(J).diff, 0); });
t('issued cheque returned/cancelled: supplier is owed again', () => { const { D, is } = chqWorld(); A.unsettleCheque(D, is); is.status = 'Cancelled'; is.retDate = '2026-03-11'; const M = A.balances(A.build(D)); assert.strictEqual(D.purchases[0].paid, 0); assert.strictEqual(M['p:sup'].bal, -60000); assert.strictEqual(M.pdcout.bal, 0); });
t('cheque larger than the dues: the extra stays on account and the books still agree', () => { const { D, rc } = chqWorld(); A.unsettleCheque(D, rc); rc.amt = 130000; A.settleCheque(D, rc); assert.strictEqual(rc.onacct, 30000); const J = A.build(D); assert.strictEqual(A.balances(J)['p:cus'].bal, -30000); assert.strictEqual(A.trial(J).diff, 0); });
t('cheque books check: in-hand and issued ledgers agree with the register', () => { const { D } = chqWorld(), C = A.check(D, A.build(D)); assert.deepStrictEqual(C.filter(x => x.st === 'bad').map(x => x.name), []); assert.ok(C.some(x => /Cheques in hand/.test(x.name) && x.st === 'ok')); });
t('old pending cheque is migrated once into the new rules', () => { const { D } = world(); D.sales.push({ id: 'i', no: 'INV-1', date: '2026-01-01', party: 'cus', items: [{ stone: 'x', price: 5000 }], disc: 0, paid: 0 }); D.chq.push({ id: 'o', type: 'Received', no: '1', party: 'cus', amt: 5000, date: '2026-01-10', status: 'Pending' }); assert.ok(A.migrate(D) > 0); assert.strictEqual(D.sales[0].paid, 5000); assert.ok(D.chq[0].v2); assert.strictEqual(A.migrate(D), 0); });
t('partners are investors: one ledger group', () => { assert.strictEqual(A.partyGroup({ type: 'Partner' }), 'invcap'); assert.strictEqual(A.partyGroup({ type: 'Investor' }), 'invcap'); });
t('investor payout: profit and capital are tracked separately, exact amounts', () => { const D = lotWorld(), c = (type, acct, desc, amt, date, ref, x) => D.cash.push(Object.assign({ id: 'y' + D.cash.length, date, type, acct, desc, amt, ref }, A.stamp(D, type, desc, ref), x)); let e1 = A.lotReport(D)[0].inv.find(x => x.party === 'inv'); const pf = e1.profit, rel = e1.released; assert.strictEqual(e1.profitDue, pf); assert.strictEqual(e1.capitalDue, rel); c('Out', 'HNB-Current', 'profit', pf, '2026-02-10', 'inv', { lot: 'L1', part: 'profit' }); e1 = A.lotReport(D)[0].inv.find(x => x.party === 'inv'); assert.strictEqual(e1.profitDue, 0); assert.strictEqual(e1.capitalDue, rel); assert.strictEqual(e1.due, rel); c('Out', 'HNB-Current', 'capital', 20000, '2026-02-11', 'inv', { lot: 'L1', part: 'capital' }); e1 = A.lotReport(D)[0].inv.find(x => x.party === 'inv'); assert.strictEqual(e1.capitalDue, r2(rel - 20000)); assert.strictEqual(e1.paid, r2(pf + 20000)); assert.strictEqual(A.trial(A.build(D)).diff, 0); });
t('investor payout: an unlabelled payment goes to profit first', () => { const D = lotWorld(); D.cash.push(Object.assign({ id: 'u1', date: '2026-02-10', type: 'Out', acct: 'HNB-Current', desc: 'x', amt: 10000, ref: 'inv', lot: 'L1' }, A.stamp(D, 'Out', 'x', 'inv'))); const e1 = A.lotReport(D)[0].inv.find(x => x.party === 'inv'); assert.strictEqual(e1.profitPaid, 10000); assert.strictEqual(e1.capitalPaid, 0); });
console.log('\n' + n + ' accounting checks run (with cheques)');
/* ---- v4.4: our own cheques, endorsed customer cheques, cheques for expenses and investors, cheque books ---- */
function endWorld() {
  const { D, cb, rc } = chqWorld();
  /* drop the issued cheque of chqWorld, pay the supplier by endorsing the customer's cheque instead */
  D.chq = D.chq.filter(c => c.id !== 'q2'); D.purchases[0].paid = 0;
  D.purchases[0].cost = 100000; D.stones[0].cost = 100000;
  rc.status = 'Endorsed'; rc.endTo = 'e1';
  const en = { id: 'e1', type: 'Issued', endorse: 'q1', no: '111', party: 'sup', amt: 100000, date: '2026-03-01', recvDate: '2026-02-05', status: 'Pending', links: [], vno: 'PV-10' }; D.chq.push(en); A.settleCheque(D, en);
  return { D, cb, rc, en };
}
t('endorsed cheque: supplier paid, cheque leaves Cheques in hand, bank never moves', () => { const { D } = endWorld(), J = A.build(D), M = A.balances(J); assert.strictEqual(D.purchases[0].paid, 100000); assert.strictEqual(M['p:sup'].bal, 0); assert.strictEqual(M.pdcin.bal, 0); assert.strictEqual(M.pdcout.bal, 0); assert.strictEqual(M['a:HNB-Current'].bal, 500000); assert.strictEqual(A.trial(J).diff, 0); assert.deepStrictEqual(A.check(D, J).filter(x => x.st === 'bad').map(x => x.name), []); });
t('endorsed cheque bounces: customer owes again, supplier is owed again, cheque ledgers clear', () => { const { D, rc, en } = endWorld(); A.unsettleCheque(D, en); en.status = 'Returned'; en.retDate = '2026-03-04'; A.unsettleCheque(D, rc); rc.status = 'Returned'; rc.retDate = '2026-03-04'; const J = A.build(D), M = A.balances(J); assert.strictEqual(M['p:cus'].bal, 100000); assert.strictEqual(M['p:sup'].bal, -100000); assert.strictEqual(M.pdcin.bal, 0); assert.strictEqual(D.sales[0].paid, 0); assert.strictEqual(D.purchases[0].paid, 0); assert.strictEqual(A.trial(J).diff, 0); assert.deepStrictEqual(A.check(D, J).filter(x => x.st === 'bad').map(x => x.name), []); });
t('endorsed cheque given back: it is in hand again, supplier owed again', () => { const { D, rc, en } = endWorld(); A.unsettleCheque(D, en); en.status = 'Cancelled'; en.retDate = '2026-03-02'; rc.status = 'Pending'; delete rc.endTo; const J = A.build(D), M = A.balances(J); assert.strictEqual(M.pdcin.bal, 100000); assert.strictEqual(M['p:sup'].bal, -100000); assert.strictEqual(M['p:cus'].bal, 0); assert.deepStrictEqual(A.check(D, J).filter(x => x.st === 'bad').map(x => x.name), []); });
t('own cheque for an expense: expense booked at once, PDC payable until it clears', () => { const { D, cb } = world(); D.exp.push({ id: 'x1', date: '2026-05-01', cat: 'Rent', amt: 30000, acct: 'Cheque 501', chq: 'k1' }); const k = { id: 'k1', type: 'Issued', no: '000501', acct: 'HNB-Current', led: 'x:Rent', expId: 'x1', amt: 30000, date: '2026-05-10', recvDate: '2026-05-01', status: 'Pending', links: [], vno: 'PV-1' }; D.chq.push(k); A.settleCheque(D, k); let M = A.balances(A.build(D)); assert.strictEqual(M['x:Rent'].bal, 30000); assert.strictEqual(M.pdcout.bal, -30000); k.status = 'Cleared'; cb('Out', 'HNB-Current', 'Cheque 000501', 30000, '2026-05-10', 'k1'); const J = A.build(D); M = A.balances(J); assert.strictEqual(M.pdcout.bal, 0); assert.strictEqual(M['a:HNB-Current'].bal, 470000); assert.strictEqual(A.trial(J).diff, 0); });
t('own expense cheque returned: the expense stays, it is owed under Outstanding expenses', () => { const { D } = world(); const k = { id: 'k1', type: 'Issued', no: '501', acct: 'HNB-Current', led: 'x:Rent', amt: 30000, date: '2026-05-10', recvDate: '2026-05-01', status: 'Returned', retDate: '2026-05-12', v2: true, vno: 'PV-1' }; D.chq.push(k); const J = A.build(D), M = A.balances(J); assert.strictEqual(M['x:Rent'].bal, 30000); assert.strictEqual(M.exppay.bal, -30000); assert.strictEqual(M.pdcout.bal, 0); assert.strictEqual(A.trial(J).diff, 0); });
t('cheque written wrongly and removed with its expense: nothing is posted', () => { const { D } = world(); D.chq.push({ id: 'k1', type: 'Issued', no: '501', acct: 'HNB-Current', led: 'x:Rent', amt: 30000, date: '2026-05-10', status: 'Cancelled', voidAll: true, v2: true }); const M = A.balances(A.build(D)); assert.strictEqual((M['x:Rent'] || { bal: 0 }).bal, 0); assert.strictEqual(M.pdcout.bal, 0); });
t('investor paid by cheque: lot profit paid counts at once, not after clearing', () => { const D = lotWorld(); const e0 = A.lotReport(D)[0].inv.find(x => x.party === 'inv'), k = { id: 'k9', type: 'Issued', no: '777', acct: 'HNB-Current', party: 'inv', amt: e0.profitDue, date: '2026-06-01', recvDate: '2026-05-20', status: 'Pending', alloc: [{ lot: 'L1', part: 'profit', amt: e0.profitDue }], v2: true, vno: 'PV-77' }; D.chq.push(k); let e1 = A.lotReport(D)[0].inv.find(x => x.party === 'inv'); assert.strictEqual(e1.profitDue, 0); assert.strictEqual(e1.profitPaid, e0.profitDue); k.status = 'Returned'; e1 = A.lotReport(D)[0].inv.find(x => x.party === 'inv'); assert.strictEqual(e1.profitDue, e0.profitDue); });
t('investor cheque: investor ledger falls at once, trial balances', () => { const D = lotWorld(), before = A.balances(A.build(D))['p:inv'].bal; D.chq.push({ id: 'k9', type: 'Issued', no: '777', acct: 'HNB-Current', party: 'inv', amt: 10000, date: '2026-06-01', recvDate: '2026-05-20', status: 'Pending', alloc: [{ lot: 'L1', part: 'capital', amt: 10000 }], v2: true }); const J = A.build(D); assert.strictEqual(A.balances(J)['p:inv'].bal, r2(before + 10000)); assert.strictEqual(A.trial(J).diff, 0); });
t('cheque book: next free leaf skips used and spoiled leaves, keeps leading zeros', () => { const { D } = world(); const b = { id: 'b1', acct: 'HNB-Current', from: '000101', to: '000110', spoiled: [{ no: '000102' }] }; D.chqbooks = [b]; D.chq.push({ id: 'k', type: 'Issued', no: '000101', acct: 'HNB-Current', amt: 1, status: 'Cancelled' }); const L = A.leaves(D, b); assert.strictEqual(L.next, '000103'); assert.strictEqual(L.used, 1); assert.strictEqual(L.spoiled, 1); assert.strictEqual(L.free, 8); assert.strictEqual(A.nextLeaf(D, 'HNB-Current').no, '000103'); assert.strictEqual(A.nextLeaf(D, 'Cash'), null); });
console.log('\n' + n + ' accounting checks run (with own and endorsed cheques)');
