/* Gem ERP :: modules/paymethod.js
   One way to pay, everywhere money goes out: supplier payments, lot payments, Payment vouchers, company expenses,
   expenses linked to a purchase, investor payouts and partner payments. Three methods, the Tally Prime way:
   1. Cash / bank transfer  - Dr payee / Cr Cash or Bank at once.
   2. Our cheque            - written on one of OUR bank accounts, number taken from its cheque book (post-dated allowed).
                              Dr payee / Cr "Cheques issued (PDC)" now; Dr PDC / Cr Bank when the bank clears it.
   3. Customer cheque       - a customer's cheque in hand passed on (endorsed). Dr payee / Cr "Cheques in hand".
                              The bank never moves. If it bounces, the customer owes again and the payee is owed again.
   The payee can be a party (supplier, cutter, investor, partner) or a ledger (expense category, landed cost of a stone). */
const PM = (function () {
  const R2 = n => Math.round((+n || 0) * 100) / 100;
  const leafKey = n => String(n || '').replace(/\D/g, '');
  const banks = () => AC().filter(a => GemAcct.acctGroup(D, a) !== 'cash');
  const bankName = a => { const b = (D.banks || []).find(x => x.n === a); return b && b.bank ? b.bank + (b.branch ? ' – ' + b.branch : '') : a; };
  const inHand = () => (D.chq || []).filter(c => c.type === 'Received' && c.v2 && c.status === 'Pending' && !c.depositDate && !c.voidAll).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const leafUsed = (acct, no) => (D.chq || []).some(c => c.type === 'Issued' && !c.endorse && c.acct === acct && leafKey(c.no) !== '' && leafKey(c.no) === leafKey(no));
  const days = d => Math.round((Date.parse(d + 'T00:00:00') - Date.parse(today() + 'T00:00:00')) / 864e5);
  const dtxt = d => { const n = days(d); return n < 0 ? (-n) + 'd ago' : n === 0 ? 'today' : 'in ' + n + 'd'; };
  const ST = {};

  function html(id, o) {
    o = o || {}; const M = o.modes || ['acct', 'own', 'endorse'], H = inHand(), bk = banks(), acs = o.accounts || AC();
    const T = { acct: 'Cash / bank transfer', own: 'Our cheque', endorse: 'Customer cheque in hand' + (H.length ? ' (' + H.length + ')' : '') };
    const tabs = M.length > 1 ? `<div class="pm-tabs" role="tablist">${M.map((m, i) => `<button type="button" role="tab" class="pm-t${i ? '' : ' on'}" data-pm="${m}">${T[m]}</button>`).join('')}</div>` : '';
    return `<div class="pm" id="${id}" data-m="${M[0]}">${o.title ? `<h4 style="margin:12px 0 6px">${o.title}</h4>` : ''}${tabs}
      ${M.includes('acct') ? `<div class="pm-p g" data-p="acct"><label>${o.acctLabel || 'Paid from'}<select class="pm-acct">${acs.map(a => `<option ${a === o.acct ? 'selected' : ''}>${e(a)}</option>`).join('')}</select></label><label>Reference (slip, transfer no)<input class="pm-ref"></label></div>` : ''}
      ${M.includes('own') ? `<div class="pm-p" data-p="own">${bk.length ? `<div class="g"><label>Drawn on (our bank account)<select class="pm-bank nopick">${bk.map(a => `<option value="${e(a)}">${e(a)}${bankName(a) !== a ? ' · ' + e(bankName(a)) : ''}</option>`).join('')}</select></label><label>Cheque no <span class="pm-leaf m"></span><input class="pm-no" autocomplete="off"></label><label>Cheque date (post-dated allowed)<input class="pm-cd" type="date" value="${today()}"></label><label>Pay (name written on the cheque)<input class="pm-payee" value="${e(o.payee || '')}"></label></div>` : '<p class="bad">You have no bank account yet. Create one in Bank Accounts, then add its cheque book in Cheques → Cheque books.</p>'}</div>` : ''}
      ${M.includes('endorse') ? `<div class="pm-p" data-p="endorse">${H.length ? `<input type="search" class="pm-q" placeholder="Search cheque no, bank, customer, amount…"><div class="pick pm-list" style="max-height:230px">${H.map(c => `<div data-row="${c.id}" data-s="${e([c.no, c.bank, P(c.party), c.amt, c.date].join(' ').toLowerCase())}"><input type="checkbox" class="pm-ck" value="${c.id}"><span><b>${e(c.no)}</b> · ${e(c.bank || '')} · from ${e(P(c.party))}<br><small class="m">cheque date ${c.date} (${dtxt(c.date)})</small></span><b class="r">${rs(c.amt)}</b></div>`).join('')}</div><div class="pm-sel m">Tick the cheques to give. The payment amount becomes their total.</div>` : '<p class="m">No customer cheques in hand. Only received cheques that are not yet deposited can be passed on.</p>'}</div>` : ''}
      <div class="pm-entry m" style="margin-top:6px"></div></div>`;
  }
  const root = id => document.getElementById(id);
  function read(id) {
    const r = root(id); if (!r) return null; const q = s => r.querySelector(s), m = r.dataset.m;
    const ids = [...r.querySelectorAll('.pm-ck:checked')].map(x => x.value), sel = ids.map(i => D.chq.find(c => c.id === i)).filter(Boolean);
    return { m, acct: q('.pm-acct') ? q('.pm-acct').value : '', ref: q('.pm-ref') ? q('.pm-ref').value.trim() : '', bank: q('.pm-bank') ? q('.pm-bank').value : '', no: q('.pm-no') ? q('.pm-no').value.trim() : '', cdate: q('.pm-cd') ? q('.pm-cd').value : '', payee: q('.pm-payee') ? q('.pm-payee').value.trim() : '', ids, sel, total: R2(sel.reduce((a, c) => a + c.amt, 0)) };
  }
  function fillLeaf(id, force) {
    const r = root(id); if (!r || !r.querySelector('.pm-bank')) return; const no = r.querySelector('.pm-no'), lf = r.querySelector('.pm-leaf'), a = r.querySelector('.pm-bank').value, n = GemAcct.nextLeaf(D, a);
    if (force || !no.dataset.typed) { no.value = n ? n.no : ''; no.dataset.typed = ''; }
    lf.textContent = n ? '(next leaf from book ' + n.book.from + '–' + n.book.to + ', ' + n.left + ' left)' : '(no cheque book for this account – type the number)';
  }
  function bind(id, o) {
    o = o || {}; const r = root(id); if (!r) return; ST[id] = o;
    const q = s => r.querySelector(s);
    const upd = () => {
      const s = read(id), amt = s.m === 'endorse' ? s.total : (o.amount ? R2(o.amount()) : 0), dr = o.drName ? o.drName() : 'the payee';
      if (s.m === 'endorse') { const sel = q('.pm-sel'); if (sel) sel.innerHTML = s.ids.length ? `<b>${s.ids.length} cheque(s) · ${rs(s.total)}</b> will be given${o.due != null && s.total > o.due() + .005 ? ` · <b class="bad">${rs(s.total - o.due())} more than due – kept as an advance</b>` : ''}` : 'Tick the cheques to give. The payment amount becomes their total.'; if (o.setAmount) o.setAmount(s.total); }
      const E = q('.pm-entry'); if (!E) return;
      E.innerHTML = !(amt > 0) ? '' : s.m === 'acct' ? `Entry now: <b>Dr ${e(dr)}</b> · <b>Cr ${e(s.acct)}</b> ${rs(amt)}`
        : s.m === 'own' ? `Entry now: <b>Dr ${e(dr)}</b> · <b>Cr Cheques issued (PDC)</b> ${rs(amt)}. When ${e(s.bank)} pays it (Cheques → Clear): Dr Cheques issued · Cr ${e(s.bank)}.`
          : `Entry now: <b>Dr ${e(dr)}</b> · <b>Cr Cheques in hand</b> ${rs(amt)}. No bank entry. If a cheque bounces, its customer owes again and ${e(dr)} is owed again.`;
      if (s.m === 'acct' && amt > 0) { const b = bals()[s.acct] || 0; if (b < amt) E.innerHTML += ` <span class="bad">⚠ ${e(s.acct)} has only ${rs(b)}.</span>`; }
      if (o.onChange) o.onChange(s);
    };
    r.addEventListener('click', ev => { const row = ev.target.closest('[data-row]'); if (row && !ev.target.classList.contains('pm-ck')) { const k = row.querySelector('.pm-ck'); k.checked = !k.checked; k.dispatchEvent(new Event('input', { bubbles: true })); k.dispatchEvent(new Event('change', { bubbles: true })); return; } });
    r.addEventListener('click', ev => { const t = ev.target.closest('.pm-t'); if (!t) return; r.dataset.m = t.dataset.pm; r.querySelectorAll('.pm-t').forEach(b => b.classList.toggle('on', b === t)); show(); if (o.setAmount && t.dataset.pm !== 'endorse' && o.unlock) o.unlock(); upd(); });
    r.addEventListener('change', ev => { if (ev.target.classList.contains('pm-bank')) fillLeaf(id, true); upd(); });
    r.addEventListener('input', ev => { if (ev.target.classList.contains('pm-no')) ev.target.dataset.typed = '1'; if (ev.target.classList.contains('pm-q')) { const w = ev.target.value.toLowerCase().split(/\s+/).filter(Boolean); r.querySelectorAll('[data-row]').forEach(x => x.style.display = w.every(k => x.dataset.s.includes(k)) ? '' : 'none'); } upd(); });
    const show = () => r.querySelectorAll('.pm-p').forEach(p => p.style.display = p.dataset.p === r.dataset.m ? '' : 'none');
    show(); fillLeaf(id); upd(); ST[id].upd = upd;
  }
  const refresh = id => { if (ST[id] && ST[id].upd) ST[id].upd(); };
  /* '' when fine, else what is wrong */
  function check(s, amt, o) {
    o = o || {};
    if (s.m === 'acct') return s.acct ? '' : 'Choose the account the money is paid from.';
    if (s.m === 'own') {
      if (!s.bank) return 'Choose our bank account the cheque is written on.'; if (!s.no) return 'Enter the cheque number.'; if (!s.cdate) return 'Enter the cheque date.';
      if (leafUsed(s.bank, s.no)) return 'Cheque ' + s.no + ' on ' + s.bank + ' is already used. Each leaf can be written once (cancelled leaves stay used).';
      if (((D.chqbooks || []).find(b => b.acct === s.bank && (b.spoiled || []).some(x => leafKey(x.no) === leafKey(s.no))))) return 'Leaf ' + s.no + ' is marked spoiled in the cheque book.';
      return amt > 0 ? '' : 'Enter the amount.';
    }
    if (s.m === 'endorse') { if (!s.ids.length) return 'Tick at least one customer cheque to give.'; if (o.exact && Math.abs(s.total - amt) > .005) return 'The cheques you ticked total ' + rs(s.total) + ' but the payment is ' + rs(amt) + '. Tick cheques that add up, or change the amounts.'; return ''; }
    return 'Choose how you pay.';
  }
  /* take amounts off the front of a list: used to spread document links and investor allocations over several cheques */
  function carve(list, amt) { const out = []; let left = R2(amt); while (left > 0.004 && list.length) { const x = list[0], p = Math.min(x.amt, left); out.push(Object.assign({}, x, { amt: R2(p) })); x.amt = R2(x.amt - p); left = R2(left - p); if (x.amt <= 0.004) list.shift(); } return out; }
  /* write the cheque(s). x = {party | led, payee, amt, date, links, alloc, note, expId, pexpId, lot} */
  function issue(s, x) {
    const L = (x.links || []).map(l => Object.assign({}, l)), A = (x.alloc || []).map(l => Object.assign({}, l)), out = [];
    const base = { type: 'Issued', status: 'Pending', recvDate: x.date, party: x.party || undefined, led: x.party ? undefined : x.led, payee: x.payee || '', note: x.note || '', expId: x.expId, pexpId: x.pexpId };
    if (s.m === 'own') {
      const b = GemAcct.nextLeaf(D, s.bank), bk = (D.chqbooks || []).find(k => k.acct === s.bank && +leafKey(k.from) <= +leafKey(s.no) && +leafKey(s.no) <= +leafKey(k.to));
      const c = Object.assign({ id: uid() }, base, { no: s.no, bank: bankName(s.bank), acct: s.bank, own: true, book: bk ? bk.id : undefined, amt: R2(x.amt), date: s.cdate || x.date, payee: s.payee || x.payee || '', links: L, alloc: A, vno: GemAcct.stamp(D, 'Out', 'x').vno });
      D.chq.push(c); GemAcct.settleCheque(D, c); out.push(c); void b;
    } else if (s.m === 'endorse') {
      s.sel.forEach(rc => {
        const c = Object.assign({ id: uid() }, base, { no: rc.no, bank: rc.bank || '', drawer: rc.party, endorse: rc.id, amt: rc.amt, date: rc.date, acct: '', links: carve(L, rc.amt), alloc: carve(A, rc.amt), vno: GemAcct.stamp(D, 'Out', 'x').vno });
        D.chq.push(c); GemAcct.settleCheque(D, c); rc.status = 'Endorsed'; rc.endTo = c.id; rc.endDate = x.date; out.push(c);
      });
    }
    const who = x.party ? P(x.party) : x.payee || (x.led || '').replace(/^[a-z]:/, '');
    if (out.length) log((s.m === 'own' ? 'Our cheque ' + out[0].no + ' on ' + s.bank : out.length + ' customer cheque(s) ' + out.map(c => c.no).join(', ') + ' endorsed') + ' to ' + who + ' (' + rs(out.reduce((a, c) => a + c.amt, 0)) + ')');
    return out;
  }
  const label = (s, cs) => s.m === 'acct' ? s.acct : s.m === 'own' ? 'Cheque ' + cs.map(c => c.no).join(', ') + ' (' + s.bank + ')' : 'Customer cheque ' + cs.map(c => c.no).join(', ');

  /* a ready-made payment dialog. o = {title, sub, fields:[{k,l,o|t,v}], amt, due, party, led(r), payee, drName(r), lockAmt,
     onPay(r, {amt, date, s, ref}) for cash/bank, links(r, amt), alloc(r, amt), before(r, amt, date, s) -> extra fields for the cheque, after(r, cheques, s) } */
  function dialog(o) {
    if (window.__ro) return toast('View-only access.');
    const d = $('#dlg'); d.className = ''; d.style.width = 'min(820px,96vw)';
    const F = o.fields || [];
    d.innerHTML = `<h3>${o.title}</h3>${o.sub ? `<p class="m">${o.sub}</p>` : ''}<div class="g">${F.map(x => `<label>${x.l}${x.o ? `<select id="pf_${x.k}" ${x.nopick ? 'class="nopick"' : ''}>${x.o.map(v => `<option value="${e(v.v ?? v)}" ${(v.v ?? v) === x.v ? 'selected' : ''}>${e(v.t ?? v)}</option>`).join('')}</select>` : `<input id="pf_${x.k}" type="${x.t || 'text'}" step="any" value="${e(x.v ?? '')}">`}</label>`).join('')}<label>Amount (Rs)<input id="pf_amt" type="number" step="any" value="${o.amt ?? ''}"></label><label>Date<input id="pf_date" type="date" value="${today()}"></label><label>Narration<input id="pf_narr" value="${e(o.narr || '')}"></label></div>${html('pfm', { modes: o.modes, payee: o.payee })}<div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button class="b1" id="ok">${o.okText || 'Save payment'}</button></div>`;
    const g = k => document.getElementById('pf_' + k), vals = () => { const r = {}; F.forEach(x => { const z = g(x.k).value; r[x.k] = x.t === 'number' ? +z || 0 : z; }); return r; };
    bind('pfm', { amount: () => +g('amt').value || 0, due: o.due != null ? () => o.due : null, drName: () => o.drName ? o.drName(vals()) : o.payee || 'the payee', setAmount: v => { g('amt').value = v || ''; g('amt').readOnly = true; }, unlock: () => { g('amt').readOnly = false; } });
    d.addEventListener('input', ev => { if (ev.target.id === 'pf_amt' || /^pf_/.test(ev.target.id)) refresh('pfm'); });
    d.addEventListener('change', ev => { if (/^pf_/.test(ev.target.id)) { if (o.onField) o.onField(ev.target.id.slice(3), vals(), g); refresh('pfm'); } });
    if (o.onField) o.onField('', vals(), g);
    $('#ok').onclick = () => {
      const r = vals(), s = read('pfm'), date = g('date').value; let amt = R2(s.m === 'endorse' ? s.total : +g('amt').value || 0);
      if (!date) return alert('Choose the date.'); if (locked(date)) return alert('Books are locked up to ' + D.lock + '. Use a later date.');
      if (o.validate) { const m = o.validate(r, amt, s); if (m) return alert(m); }
      if (!(amt > 0) && s.m !== 'endorse') return alert('Enter the amount.');
      const bad = check(s, amt, o); if (bad) return alert(bad);
      if (o.max != null && s.m !== 'endorse' && amt > o.max + .005) return alert('That is more than what is due (' + rs(o.max) + ').');
      if (s.m === 'endorse' && o.due != null && amt > o.due + .005 && !confirm('The cheques total ' + rs(amt) + ', which is ' + rs(amt - o.due) + ' more than due. The extra stays as an advance. Continue?')) return;
      const narr = g('narr').value.trim(); let cs = [];
      if (s.m === 'acct') { if (!chk(s.acct, amt)) return; if (o.onPay(r, { amt, date, s, ref: s.ref, narr }) === false) return; }
      else {
        const ex = o.before ? o.before(r, amt, date, s) : {}; if (ex === false) return;
        cs = issue(s, Object.assign({ party: o.party, led: o.led ? o.led(r) : undefined, payee: o.payee, amt, date, links: o.links ? o.links(r, amt) : [], alloc: o.alloc ? o.alloc(r, amt) : [], note: narr }, ex || {}));
        if (o.after) o.after(r, cs, s, amt, date);
      }
      save(); d.close(); go(); toast(s.m === 'acct' ? 'Payment saved.' : label(s, cs) + ' recorded.');
    };
    d.showModal();
  }
  return { html, bind, read, check, issue, dialog, refresh, banks, bankName, inHand, leafUsed, carve, label, fillLeaf };
})();
window.PM = PM;

/* ---------------- payments on one purchase or cutting job ---------------- */
(function () {
  const _pay = pay;
  pay = function (c, id) {
    if (c === 'sales') return _pay(c, id);
    const x = D[c].find(y => y.id == id); if (!x) return; const due = docDue(x);
    PM.dialog({
      title: 'Make payment: ' + e(docName2(x)), sub: e(P(x.party)) + ' · due ' + rs(due), amt: due, due, max: due, party: x.party, payee: P(x.party), drName: () => P(x.party),
      links: (r, amt) => [{ kind: c, id: x.id, amt: Math.min(amt, due) }],
      onPay: (r, z) => { x.paid = r2(x.paid + z.amt); cb('Out', z.s.acct, 'Payment ' + (x.no || P(x.party)) + (z.ref ? ' [' + z.ref + ']' : ''), z.amt, z.date, x.id); log('Paid ' + rs(z.amt) + ' on ' + docName2(x)); }
    });
  };
})();

/* ---------------- lot: pay the supplier ---------------- */
lotPaySup = function (id) {
  const l = lotById(id), Ps = D.purchases.filter(p => p.lotId === id && p.cost - p.paid > .004), due = r2x(Ps.reduce((a, p) => a + p.cost - p.paid, 0)); if (!due) return alert('Nothing is owed to the supplier on this lot.');
  PM.dialog({
    title: 'Pay supplier for ' + e(l.no), sub: e(P0(l.party)) + ' · owed on this lot ' + rs(due), amt: due, due, max: due, party: l.party, payee: P0(l.party), drName: () => P0(l.party),
    links: (r, amt) => splitAmt(Math.min(amt, due), Ps.map(p => p.cost - p.paid)).map((y, i) => ({ kind: 'purchases', id: Ps[i].id, amt: y })).filter(k => k.amt > 0),
    onPay: (r, z) => { const parts = splitAmt(z.amt, Ps.map(p => p.cost - p.paid)), vg = uid(), vno = GemAcct.stamp(D, 'Out', 'x').vno; parts.forEach((y, i) => { const p = Ps[i], v = Math.min(y, p.cost - p.paid); if (v > 0) { p.paid = r2x(p.paid + v); cb('Out', z.s.acct, 'Payment ' + l.no + (z.ref ? ' [' + z.ref + ']' : ''), v, z.date, p.id, { vgrp: vg, vno }); } }); log('Paid ' + rs(z.amt) + ' on ' + l.no); }
  });
};

/* ---------------- company expense and expense on a purchase ---------------- */
expForm = function () {
  const cats = GemAcct.expCats(D).map(c => c.n);
  PM.dialog({
    title: 'Add company expense', fields: [{ k: 'cat', l: 'Category', o: cats }, { k: 'desc', l: 'Description' }],
    drName: r => r.cat + ' (expense)', led: r => 'x:' + r.cat, payee: '',
    validate: r => r.cat ? '' : 'Choose the category.',
    onPay: (r, z) => { const id = uid(); D.exp.push({ id, date: z.date, cat: r.cat, desc: r.desc, amt: z.amt, acct: z.s.acct }); cb('Out', z.s.acct, 'Expense: ' + r.cat + ' ' + r.desc + (z.ref ? ' [' + z.ref + ']' : ''), z.amt, z.date, id); log('Expense ' + r.cat + ' ' + rs(z.amt)); },
    before: (r, amt, date) => { const id = uid(); D.exp.push({ id, date, cat: r.cat, desc: r.desc, amt, acct: '' }); return { expId: id, payee: r.cat + (r.desc ? ' – ' + r.desc : '') }; },
    after: (r, cs, s) => { const x = D.exp.find(y => y.id === cs[0].expId); if (x) { x.acct = PM.label(s, cs); x.chq = cs.map(c => c.id); } }
  });
};
pexpForm = function () {
  const ps = D.purchases.filter(p => p.cost > 0 && owned(S(p.stone))).slice().reverse().map(p => ({ v: p.id, t: (p.no || 'Purchase') + ' · ' + (S(p.stone).code || '') + ' ' + (S(p.stone).type || '') + ' · ' + P(p.party) }));
  if (!ps.length) return alert('There is no purchase of a stone you still own. Buy a stone first, or use a company expense.');
  const addCost = (r, amt, date, acct, extra) => { const p = D.purchases.find(x => x.id == r.purchase), z = S(p.stone), id = uid(); D.pexp.push(Object.assign({ id, purchase: p.id, stone: z.id, date, cat: r.cat, desc: r.desc, amt, acct }, extra || {})); p.landed = (p.landed || 0) + amt; z.cost = r2(((z.cost || 0) + amt)); log('Purchase expense ' + rs(amt) + ' (' + r.cat + ') added to the cost of ' + z.code); return { id, z }; };
  PM.dialog({
    title: 'Expense on a purchase', sub: 'Added to the stone’s cost (Stock-in-hand), not to this month’s expenses.', fields: [{ k: 'purchase', l: 'Purchase this cost belongs to', o: ps }, { k: 'cat', l: 'Cost type', o: PCATS() }, { k: 'desc', l: 'Description' }],
    drName: r => 'Stock-in-hand (cost of ' + ((S((D.purchases.find(p => p.id === r.purchase) || {}).stone) || {}).code || 'stone') + ')', led: () => 'stock',
    onPay: (r, z) => { const k = addCost(r, z.amt, z.date, z.s.acct); cb('Out', z.s.acct, 'Purchase expense: ' + r.cat + ' ' + k.z.code + (z.ref ? ' [' + z.ref + ']' : ''), z.amt, z.date, k.id); },
    before: (r, amt, date) => { const k = addCost(r, amt, date, ''); return { pexpId: k.id, payee: r.cat + (r.desc ? ' – ' + r.desc : '') }; },
    after: (r, cs, s) => { const x = D.pexp.find(y => y.id === cs[0].pexpId); if (x) { x.acct = PM.label(s, cs); x.chq = cs.map(c => c.id); } }
  });
};

/* ---------------- partner (stone share) payment ---------------- */
partnerPay = function (id) {
  const bal = partnerRows().filter(r => r.party == id).reduce((a, r) => a + r.ent, 0) - partnerPaid(id);
  PM.dialog({
    title: 'Pay partner ' + e(P(id)), sub: 'Owed ' + rs(bal), amt: Math.max(0, r2(bal)), party: id, payee: P(id), drName: () => P(id),
    onPay: (r, z) => { cb('Out', z.s.acct, 'Partner payment: ' + P(id) + (z.ref ? ' [' + z.ref + ']' : ''), z.amt, z.date, id); log('Paid partner ' + P(id) + ' ' + rs(z.amt)); }
  });
};
