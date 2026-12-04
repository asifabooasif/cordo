/* Gem ERP :: modules/coach.js
   Accounting Coach: a guided set-up checklist that reads your real data, step-by-step "how to record" recipes that
   show the debit and credit each action makes, golden rules, a glossary, and a short "How this page works" note
   at the top of the main pages. */
const COACH_TIPS = {
  vouchers: 'Pick the voucher that matches what happened. Money out = Payment (F5). Money in = Receipt (F6). Cash↔bank = Contra (F4). No money moved = Journal (F7). The entry shows before you save.',
  ledgers: 'A ledger is one account (a customer, a bank, rent…). Click one to see every transaction on it, with a running balance. Dr = debit, Cr = credit.',
  ledger: 'Every line is one side of a voucher. Click a line to open the voucher and see both sides. The closing balance carries to the Trial Balance.',
  daybook: 'The Day Book lists every voucher in date order. Use it to review a day, or search by narration or ledger.',
  coa: 'Groups organise ledgers (like folders). Create your own groups, ledgers and categories here. Customers, suppliers and banks get ledgers automatically.',
  tbal: 'Total debits must equal total credits. If they ever differ, Books Check shows why. Click any ledger to see its transactions.',
  finals: 'Profit & Loss shows the period; the Balance Sheet is as at the end date. Assets must equal liabilities plus capital.',
  acproof: 'Books Check compares the ledgers with your invoices, purchases, cash book and stock. Fix Errors first, then Review items.',
  banks: 'Create each bank account once. Opening balance is the amount in the bank on the day you start. Overdraft accounts count as a loan.',
  expenses: 'Company expenses (rent, wages) reduce profit now. Expenses linked to a purchase (freight, lab fee) are added to that stone’s cost.',
  cheques: 'Income = cheques you received (held in Cheques in hand). Outgoing = cheques you issued. The customer or supplier balance changes the day the cheque is received or issued; the bank moves when it clears; a return reverses it.',
  recpay: 'Receivables: customers owe you. Payables: you owe suppliers. Use Receive or Pay to settle the oldest items first.',
  investors: 'Capital in credits the investor. Pay out debits them. Allocate profit credits their agreed share. Their balance is what you owe them.',
  find: 'Type part of a name or phone number. Each result shows the balance from the ledger.',
  lots: 'A lot is one purchase of several categories. Open a lot to see its stones, who funded it, and what each investor is owed.',
  lot: 'Capital is released to investors as cost is sold. Profit share is credited when a stone sells. Use Pay to settle what is due now.'
};
const COACH_REC = [
  ['Buy a stone on credit', 'Buy stone → choose supplier, enter cost, Paid now = 0.', ['Dr Stock-in-hand', 'Cr Supplier (Sundry Creditors)']],
  ['Pay the supplier later', 'Vouchers → Payment (F5) → Paid to: the supplier → amount.', ['Dr Supplier', 'Cr Bank or Cash']],
  ['Sell a stone, part paid', 'Sales → New invoice → tick stones, Paid now = deposit.', ['Dr Customer (Sundry Debtors) · Cr Sales', 'Dr Cost of stones sold · Cr Stock-in-hand', 'Dr Bank/Cash · Cr Customer for the deposit']],
  ['Customer pays the balance', 'Vouchers → Receipt (F6) → Received from: the customer.', ['Dr Bank or Cash', 'Cr Customer']],
  ['Pay rent or another expense', 'Expenses → + Company expense.', ['Dr Expense category', 'Cr Bank or Cash']],
  ['Freight or lab fee on one purchase', 'Expenses → Linked to purchases → + Expense on a purchase.', ['Dr Stock-in-hand (added to the stone’s cost)', 'Cr Bank or Cash']],
  ['Buy a lot with investor money', 'Buy lot / single → Lot → add each category with carats and rate → Paid from your accounts → + Add investor with their amount and profit share %.', ['Dr Stock-in-hand (each category) · Cr Supplier', 'Dr Supplier · Cr Bank for your payment', 'Dr Supplier · Cr Investor for money they paid directly, or Dr Bank · Cr Investor for money they gave you']],
  ['A stone from that lot sells', 'Sell it as usual in Sales.', ['Normal sale entries, plus Dr Investors’ profit share · Cr Investor for their % of the profit (a loss reduces what you owe them)']],
  ['Pay an investor', 'Investors → Pay on the lot (due now = capital released + profit share − paid).', ['Dr Investor · Cr Bank or Cash']],
  ['Take a post-dated cheque', 'Sales → New invoice → Cheques section (or Cheques → + Add cheque and tick the invoice).', ['On receipt: Dr Cheques in hand · Cr Customer (the invoice is settled and shows paid by cheque)', 'When the bank clears it: Dr Bank · Cr Cheques in hand']],
  ['Give a supplier a post-dated cheque', 'Any payment → Our cheque → choose the bank account (the next leaf of its cheque book is filled in) and the cheque date.', ['On issue: Dr Supplier · Cr Cheques issued (PDC) – the supplier balance falls at once', 'When it clears: Dr Cheques issued (PDC) · Cr Bank']],
  ['Pass a customer’s cheque to a supplier', 'Any payment (supplier, lot, expense, investor, Payment voucher) → Customer cheque in hand → tick the cheques.', ['Dr Supplier (or expense / investor) · Cr Cheques in hand', 'No bank entry, ever. Cheques → Paid when their bank collects it']],
  ['A passed-on cheque bounces', 'Cheques → the cheque → Bounced.', ['Dr Cheques in hand · Cr Supplier (they are owed again)', 'Dr Customer · Cr Cheques in hand (the customer’s invoice is due again)']],
  ['Pay rent or an expense by cheque', 'Expenses → + Company expense → Our cheque or Customer cheque in hand.', ['Dr Expense · Cr Cheques issued (PDC) or Cheques in hand', 'If our cheque is returned: Dr Cheques issued · Cr Outstanding expenses (still owed)']],
  ['Pay an investor by cheque', 'Investors → Pay… → How you pay: Our cheque or Customer cheque in hand.', ['Dr Investor · Cr Cheques issued (PDC) or Cheques in hand – the lot shows it paid at once']],
  ['Add a cheque book', 'Cheques → Cheque books → + Add cheque book (bank account, first and last leaf).', ['No entry. Leaves are used in order; spoiled leaves can be marked']],
  ['A cheque is returned', 'Cheques → Return → pick the reason and any bank charge.', ['Reverses the receipt: Dr Customer · Cr Cheques in hand (the invoice is due again)', 'Bank charge: Dr Bank charges · Cr Bank; optionally Dr Customer · Cr Bank charges']],
  ['Move cash to the bank', 'Vouchers → Contra (F4).', ['Dr Bank', 'Cr Cash']],
  ['Investor puts in money', 'Investors → Capital in.', ['Dr Bank', 'Cr Investor (capital)']],
  ['Write off a bad debt', 'Vouchers → Journal (F7): Dr Bad debts (create the ledger), Cr the customer.', ['Dr Bad debts', 'Cr Customer']],
  ['Customer returns a stone', 'Sales → Return on the invoice → Issue credit note.', ['Dr Sales returns · Cr Customer', 'Dr Stock-in-hand · Cr Cost of stones sold']],
  ['Cheque received, then cleared', 'Cheques → Add cheque (Received). When the bank clears it press Clear.', ['At clearing: Dr Bank · Cr Customer']]
];
const COACH_GLOSS = [['Debit (Dr)', 'The left side of an entry. Increases assets and expenses; decreases liabilities, capital and income.'], ['Credit (Cr)', 'The right side. Increases liabilities, capital and income; decreases assets and expenses.'], ['Ledger', 'One account with all its entries, such as “HNB-Current” or “Rent”.'], ['Group', 'A folder of ledgers, such as Sundry Debtors.'], ['Voucher', 'One business event written as debits and credits that are equal.'], ['Sundry Debtors', 'Customers who owe you.'], ['Sundry Creditors', 'Suppliers you owe.'], ['Trial Balance', 'List of every ledger balance; debit total equals credit total.'], ['Suspense', 'A temporary ledger for money whose purpose you have not decided yet. Keep it at zero.'], ['Contra', 'A transfer between your own cash and bank accounts.'], ['Journal', 'An adjustment between ledgers with no cash.'], ['Narration', 'A short note on a voucher saying what it was for.']];
function coachSteps() {
  const Jx = GemAcct.build(D), C = GemAcct.check(D, Jx), bad = C.filter(x => x.st == 'bad').length, M = GemAcct.balances(Jx);
  return [
    ['Create your bank and cash accounts', (D.banks || []).length > 0 || AC().length > 2, 'You will record the bank name and opening balance for each.', 'Create bank account', "bankForm()"],
    ['Set opening balances', Object.values(D.open || {}).some(v => v), 'Enter what each account held on the day you start.', 'Opening balances', "openForm()"],
    ['Add your suppliers', D.parties.filter(p => p.type == 'Supplier').length > 1, 'Include any amount you already owe each one.', 'Add supplier', "supForm()"],
    ['Add your customers', D.parties.filter(p => p.type == 'Customer').length > 1, 'Include any amount they already owe you.', 'Add customer', "custForm()"],
    ['Add investors, if any', D.parties.some(p => p.type == 'Investor'), 'Skip this if you have none.', 'Add investor', "invForm()"],
    ['Record a purchase and a sale', D.purchases.length > 0 && D.sales.length > 0, 'These create stock, debtor and creditor entries by themselves.', 'Open Sales', "location.hash='sales'"],
    ['Check the books', bad == 0 && Math.abs((M.susp || { bal: 0 }).bal) < .5, 'Books Check must show no errors and Suspense should be zero.', 'Books Check', "location.hash='acproof'"]
  ];
}
pages.coach = function () {
  const S = coachSteps(), done = S.filter(x => x[1]).length;
  return `<h1>Accounting Coach</h1><div class="card"><h3>Set-up checklist <span class="tag ${done == S.length ? 's' : 'o'}">${done} of ${S.length}</span></h3>${S.map((x, i) => `<div style="display:flex;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--bd)"><span style="font-size:18px">${x[1] ? '✅' : '⬜'}</span><div style="flex:1"><b>${i + 1}. ${x[0]}</b><div class="m">${x[2]}</div></div><button class="sm" onclick="${x[4]}">${x[3]}</button></div>`).join('')}</div><div class="card"><h3>Golden rules</h3><ol style="padding-left:20px;line-height:1.7"><li>Every entry has a debit and a credit of the same amount. The app will not save one that does not.</li><li>Money in or out of cash or bank always goes through a Receipt, Payment or Contra voucher, never a Journal.</li><li>Do not edit past records to fix a mistake; enter a correcting voucher so the history stays clear.</li><li>Keep Suspense at zero: give every cash line its proper ledger.</li><li>Run Books Check at month end, then lock the month in Month-End.</li></ol></div><div class="card"><h3>How do I record…?</h3>${COACH_REC.map(r => `<details style="padding:6px 0;border-bottom:1px solid var(--bd)"><summary><b>${r[0]}</b></summary><p style="margin:6px 0"><b>Do:</b> ${r[1]}</p><p class="m"><b>The books record:</b></p><ul style="padding-left:20px">${r[2].map(l => `<li>${e(l)}</li>`).join('')}</ul></details>`).join('')}</div><div class="card"><h3>Glossary</h3>${COACH_GLOSS.map(g => `<p style="margin:6px 0"><b>${g[0]}</b> – ${g[1]}</p>`).join('')}</div>`;
};
(function () {
  const _go = window.go;
  window.go = function () { const r = _go.apply(this, arguments); try { const k = location.hash.slice(1) || 'favs', t = COACH_TIPS[k], pg = document.getElementById('pg'); if (t && pg && !pg.querySelector('.ctip')) { const h = pg.querySelector('h1'), x = document.createElement('details'); x.className = 'ctip noprint'; x.innerHTML = `<summary>ℹ️ How this page works</summary><p>${e(t)} <a href="#coach">Open the Accounting Coach</a></p>`; if (h) h.after(x); } } catch (x) { } return r; };
})();
