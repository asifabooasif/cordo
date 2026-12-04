/* Gem ERP :: core/acct.js
   The double-entry engine. Every business event (invoice, purchase, payment, receipt, transfer, expense, credit note,
   debit note, cutting fee, partner share, opening balance, journal) becomes a VOUCHER with lines that have a debit
   and a credit. A voucher whose debits and credits differ is never produced: build() checks every one and reports
   (and corrects into Suspense) anything that does not balance.

   The vouchers are rebuilt from your records every time, so the ledgers can never drift away from the documents
   (delete or edit an invoice and its ledger lines change with it). Journal vouchers typed by hand are stored in D.vch.
   Pure functions only, so tools/test.js can run this file. */
(function (g) {
  'use strict';
  const r2 = n => Math.round((+n || 0) * 100) / 100;
  const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
  const saleTotal = s => r2(s.items.reduce((a, i) => a + i.price, 0) - (s.disc || 0));

  /* ---------- groups: the Tally-style primary groups and their children ---------- */
  /* [id, name, parent, nature]  nature: A asset, L liability/capital, I income, E expense */
  const GROUPS = [
    ['cap', 'Capital Account', '', 'L'], ['invcap', 'Investors (capital)', 'cap', 'L'],
    ['loan', 'Loans (Liability)', '', 'L'], ['od', 'Bank OD Accounts', 'loan', 'L'],
    ['cl', 'Current Liabilities', '', 'L'], ['cred', 'Sundry Creditors', 'cl', 'L'], ['ptn', 'Partners (amounts due)', 'cl', 'L'], ['dut', 'Duties & Taxes', 'cl', 'L'], ['pdcl', 'Post-dated Cheques issued', 'cl', 'L'],
    ['fa', 'Fixed Assets', '', 'A'],
    ['ca', 'Current Assets', '', 'A'], ['pdc', 'Post-dated Cheques in hand', 'ca', 'A'], ['stk', 'Stock-in-hand', 'ca', 'A'], ['debt', 'Sundry Debtors', 'ca', 'A'], ['cash', 'Cash-in-hand', 'ca', 'A'], ['bank', 'Bank Accounts', 'ca', 'A'], ['adv', 'Loans & Advances (Asset)', 'ca', 'A'],
    ['sus', 'Suspense A/c', '', 'A'],
    ['sal', 'Sales Accounts', '', 'I'], ['dinc', 'Direct Incomes', '', 'I'], ['iinc', 'Indirect Incomes', '', 'I'],
    ['cogs', 'Cost of Goods Sold', '', 'E'], ['dexp', 'Direct Expenses', '', 'E'], ['iexp', 'Indirect Expenses', '', 'E']
  ];
  const DEF_EXP = ['Rent', 'Transport', 'Certification', 'Commission', 'Utilities', 'Other'];
  const DEF_INC = ['Other income', 'Interest received'];

  const acList = D => (D.accts && D.accts.length ? D.accts : ['Cash', 'Bank']);
  const expCats = D => (D.excat && D.excat.length ? D.excat : DEF_EXP.map(n => ({ n, g: 'iexp' })));
  const incCats = D => (D.incat && D.incat.length ? D.incat : DEF_INC.map(n => ({ n, g: 'iinc' })));
  const allGroups = D => GROUPS.map(x => ({ id: x[0], name: x[1], parent: x[2], nature: x[3], sys: true }))
    .concat((D.lgrp || []).map(x => ({ id: x.id, name: x.name, parent: x.parent, nature: x.nature || natureOf(x.parent), custom: true })));
  function natureOf(gid) { const f = GROUPS.find(x => x[0] === gid); return f ? f[3] : 'A'; }

  /* ---------- ledgers ---------- */
  const bankMeta = (D, name) => (D.banks || []).find(b => b.n === name) || null;
  function acctGroup(D, name) {
    const m = bankMeta(D, name);
    if (m && m.kind === 'od') return 'od';
    if (m && m.kind === 'cash') return 'cash';
    if (m) return 'bank';
    return /^cash\b/i.test(name) || /\bcash$/i.test(name) ? 'cash' : 'bank';
  }
  function partyGroup(p) {
    return p.type === 'Customer' ? 'debt' : (p.type === 'Partner' || p.type === 'Investor') ? 'invcap' : 'cred';
  }
  const SYS = [
    ['cap', "Owner's Capital Account", 'cap'], ['stock', 'Stock-in-hand (gems)', 'stk'], ['sales', 'Sales', 'sal'], ['salesret', 'Sales returns', 'sal'],
    ['cogs', 'Cost of stones sold', 'cogs'], ['discall', 'Discount allowed', 'iexp'], ['landedwo', 'Landed cost written off', 'iexp'],
    ['pshare', "Partners' profit share", 'iexp'], ['invprofit', "Investors' profit share (lots)", 'iexp'], ['pcap', "Partners' capital share settled", 'cap'], ['invdist', 'Profit distributed to investors', 'cap'],
    ['cashdiff', 'Cash short and excess', 'iexp'], ['pdcin', 'Cheques in hand (PDC received)', 'pdc'], ['pdcout', 'Cheques issued (PDC payable)', 'pdcl'], ['exppay', 'Outstanding expenses (returned cheques)', 'cl'], ['susp', 'Suspense Account', 'sus']
  ];

  function ledgers(D) {
    const L = [];
    SYS.forEach(s => L.push({ id: s[0], name: s[1], group: s[2], sys: true }));
    acList(D).forEach(a => L.push({ id: 'a:' + a, name: a, group: acctGroup(D, a), acct: true }));
    expCats(D).forEach(c => L.push({ id: 'x:' + c.n, name: c.n, group: c.g || 'iexp', cat: 'exp' }));
    incCats(D).forEach(c => L.push({ id: 'i:' + c.n, name: c.n, group: c.g || 'iinc', cat: 'inc' }));
    (D.parties || []).forEach(p => L.push({ id: 'p:' + p.id, name: p.name, group: partyGroup(p), party: p.id, ptype: p.type }));
    (D.leds || []).forEach(l => L.push({ id: 'c:' + l.id, name: l.name, group: l.group, custom: true, open: +l.open || 0, ob: l.ob || 'Dr', note: l.note || '' }));
    return L;
  }

  /* ---------- numbering ---------- */
  const PFX = { Receipt: 'RV', Payment: 'PV', Contra: 'CV', Journal: 'JV', Purchase: 'PUR' };
  function nextNo(D, key) {
    D.vseq = D.vseq || {};
    D.vseq[key] = (D.vseq[key] || 0) + 1;
    return key + '-' + String(D.vseq[key]).padStart(4, '0');
  }
  /* numbers for a new cash line (called by cb in data.js). A transfer's two lines share one Contra number. */
  function stamp(D, type, desc, ref) {
    const xfer = /^Transfer (to|from) /.test(desc || '');
    if (xfer && ref) {
      const o = (D.cash || []).find(c => c.ref === ref && c.vno && /^CV-/.test(c.vno));
      if (o) return { vno: o.vno };
      return { vno: nextNo(D, 'CV') };
    }
    return { vno: nextNo(D, type === 'In' ? 'RV' : 'PV') };
  }
  /* ---------- cheques: settling the documents a cheque pays ---------- */
  const docDue = d => r2((d.items ? saleTotal(d) : d.cost) - (d.paid || 0));
  const docKind = d => d.items ? 'sales' : (d.stone || d.lotId) ? 'purchases' : 'jobs';
  function settleCheque(D, c) {
    let left = r2(c.amt); const out = [];
    if (!c.party) { c.settled = []; c.onacct = 0; c.v2 = true; return out; }
    const take = (d, cap) => { const p = Math.min(docDue(d), cap == null ? left : Math.min(cap, left)); if (p > 0.004) { d.paid = r2((d.paid || 0) + p); left = r2(left - p); out.push({ kind: docKind(d), id: d.id, amt: p }); } };
    (c.links || []).forEach(l => { const d = (D[l.kind] || []).find(x => x.id === l.id); if (d && left > 0) take(d, l.amt); });
    const docs = (c.type === 'Received' ? (D.sales || []) : (D.purchases || []).concat(D.jobs || [])).filter(x => x.party === c.party && docDue(x) > 0.004).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    docs.forEach(d => { if (left > 0) take(d); });
    c.settled = out; c.onacct = left; c.v2 = true; return out;
  }
  function unsettleCheque(D, c) { (c.settled || []).forEach(s => { const d = (D[s.kind] || []).find(x => x.id === s.id); if (d) d.paid = r2(Math.max(0, (d.paid || 0) - s.amt)); }); c.settled = []; c.onacct = 0; }

  /* one-time numbering of records made before this version */
  function migrate(D) {
    let n = 0;
    const byDate = (a, b) => (a.date || '') < (b.date || '') ? -1 : (a.date || '') > (b.date || '') ? 1 : 0;
    (D.cash || []).map((c, i) => ({ c, i })).filter(x => !x.c.vno).sort((a, b) => byDate(a.c, b.c) || a.i - b.i).forEach(x => {
      const c = x.c, xfer = /^Transfer (to|from) /.test(c.desc || '');
      if (xfer && c.ref) {
        const o = D.cash.find(y => y !== c && y.ref === c.ref && y.vno && /^CV-/.test(y.vno));
        c.vno = o ? o.vno : nextNo(D, 'CV');
      } else c.vno = nextNo(D, c.type === 'In' ? 'RV' : 'PV');
      n++;
    });
    (D.purchases || []).map((p, i) => ({ p, i })).filter(x => !x.p.no).sort((a, b) => byDate(a.p, b.p) || a.i - b.i).forEach(x => { x.p.no = nextNo(D, 'PUR'); n++; });
    /* cheques made before the cheque-in-hand ledger: post them now, so every cheque follows the same rules */
    (D.chq || []).forEach(c => { if (c.status === 'Pending' && !c.v2) { const t = new Date().toISOString().slice(0, 10); if (!c.recvDate) c.recvDate = c.date < t ? c.date : t; settleCheque(D, c); n++; } if (c.v2 && !c.vno) { c.vno = nextNo(D, c.type === 'Received' ? 'RV' : 'PV'); n++; } });
    return n;
  }

  /* ---------- the voucher builder ---------- */
  function build(D) {
    const led = ledgers(D), LM = {};
    led.forEach(l => LM[l.id] = l);
    const V = [], issues = [];
    const S = id => (D.stones || []).find(x => x.id === id) || {};
    const stoneCost = id => S(id).cost || 0;
    const parties = {}; (D.parties || []).forEach(p => parties[p.id] = p);
    const sMap = {}, pMap = {}, jMap = {}, eMap = {}, xMap = {}, cMap = {};
    (D.sales || []).concat(D.void || []).forEach(s => sMap[s.id] = s);
    (D.purchases || []).forEach(p => { pMap[p.id] = p; if (p.stone) pMap[p.stone] = p; });
    (D.jobs || []).forEach(j => jMap[j.id] = j);
    (D.exp || []).forEach(x => eMap[x.id] = x);
    (D.pexp || []).forEach(x => xMap[x.id] = x);
    (D.chq || []).forEach(c => cMap[c.id] = c);
    const pl = id => { const k = 'p:' + id; if (!LM[k]) { const p = parties[id]; LM[k] = { id: k, name: p ? p.name : '(deleted party)', group: p ? partyGroup(p) : 'cred', party: id, gone: !p }; led.push(LM[k]); } return k; };
    const al = a => { const k = 'a:' + a; if (!LM[k]) { LM[k] = { id: k, name: a, group: acctGroup(D, a), acct: true, extra: true }; led.push(LM[k]); } return k; };
    const xl = cat => { const n = cat || 'Other', k = 'x:' + n; if (!LM[k]) { LM[k] = { id: k, name: n, group: 'iexp', cat: 'exp', extra: true }; led.push(LM[k]); } return k; };
    const il = cat => { const n = cat || 'Other income', k = 'i:' + n; if (!LM[k]) { LM[k] = { id: k, name: n, group: 'iinc', cat: 'inc', extra: true }; led.push(LM[k]); } return k; };

    let seq = 0;
    const add = (v) => {
      v.lines = v.lines.map(x => ({ l: x.l, dr: r2(x.dr || 0), cr: r2(x.cr || 0) })).filter(x => x.dr || x.cr);
      if (!v.lines.length) return;
      v.seq = seq++;
      const d = r2(sum(v.lines, x => x.dr) - sum(v.lines, x => x.cr));
      if (Math.abs(d) >= 0.005) {
        issues.push({ v, diff: d });
        v.lines.push(d > 0 ? { l: 'susp', dr: 0, cr: d } : { l: 'susp', dr: -d, cr: 0 });
        v.fixed = true;
      }
      V.push(v);
    };

    /* opening balances */
    acList(D).forEach(a => {
      const amt = +(D.open || {})[a] || 0;
      if (amt) add({ id: 'o:a:' + a, date: '', type: 'Opening', no: 'OP', narr: 'Opening balance of ' + a, lines: amt > 0 ? [{ l: al(a), dr: amt }, { l: 'cap', cr: amt }] : [{ l: al(a), cr: -amt }, { l: 'cap', dr: -amt }] });
    });
    (D.parties || []).forEach(p => {
      const amt = +p.ob || 0; if (!amt) return;
      const dr = (p.obt || (p.type === 'Customer' ? 'Dr' : 'Cr')) === 'Dr';
      add({ id: 'o:p:' + p.id, date: '', type: 'Opening', no: 'OP', narr: 'Opening balance of ' + p.name, party: p.id, lines: dr ? [{ l: pl(p.id), dr: amt }, { l: 'cap', cr: amt }] : [{ l: pl(p.id), cr: amt }, { l: 'cap', dr: amt }] });
    });
    (D.leds || []).forEach(l => {
      const amt = +l.open || 0; if (!amt) return;
      const dr = (l.ob || 'Dr') === 'Dr';
      add({ id: 'o:c:' + l.id, date: '', type: 'Opening', no: 'OP', narr: 'Opening balance of ' + l.name, lines: dr ? [{ l: 'c:' + l.id, dr: amt }, { l: 'cap', cr: amt }] : [{ l: 'c:' + l.id, cr: amt }, { l: 'cap', dr: amt }] });
    });

    /* sales (with cost of goods) and partner shares */
    (D.sales || []).forEach(s => {
      const ret = s.ret || [], cns = (D.cn || []).filter(c => c.sale === s.id);
      const gross = sum(s.items, i => i.price) + sum(ret, i => i.price);
      const disc = (s.disc || 0) + sum(cns, c => sum(c.items, i => i.price) - c.credit);
      const total = r2(gross - disc);
      const cost = sum(s.items, i => stoneCost(i.stone)) + sum(ret, i => stoneCost(i.stone));
      add({
        id: 's:' + s.id, date: s.date, type: 'Sales', no: s.no, narr: 'Sale to ' + ((parties[s.party] || {}).name || '?'), src: { k: 'sale', id: s.id }, party: s.party,
        lines: [{ l: pl(s.party), dr: total }, { l: 'discall', dr: disc }, { l: 'sales', cr: gross }, { l: 'cogs', dr: cost }, { l: 'stock', cr: cost }]
      });
      /* partner shares: the partner is owed their % of the net price (capital + profit share) */
      const tot = sum(s.items, i => i.price) || 0;
      const pp = {};
      s.items.forEach(i => {
        const z = S(i.stone); if (!z || !z.partner) return;
        const net = i.price - (tot ? (s.disc || 0) * i.price / tot : 0), k = z.partner.pct / 100;
        const o = pp[z.partner.party] = pp[z.partner.party] || { ent: 0, pf: 0, cap: 0 };
        o.ent += k * net; o.pf += k * (net - (z.cost || 0)); o.cap += k * (z.cost || 0);
      });
      Object.keys(pp).forEach(pid => add({
        id: 'ps:' + s.id + ':' + pid, date: s.date, type: 'Journal', no: 'PS-' + s.no, narr: 'Partner share on ' + s.no, src: { k: 'sale', id: s.id }, party: pid,
        lines: [{ l: 'pshare', dr: pp[pid].pf }, { l: 'pcap', dr: pp[pid].cap }, { l: pl(pid), cr: pp[pid].ent }]
      }));
    });

    /* lots: an investor who paid the supplier directly for part of a lot. The supplier is owed less, the investor is owed that capital. */
    const lotMap = {}; (D.lots || []).forEach(l => lotMap[l.id] = l);
    (D.lots || []).forEach(l => (l.fund || []).forEach(f => {
      if (f.mode !== 'direct' || !(f.amt > 0) || !parties[f.inv]) return;
      add({ id: 'lf:' + f.id, date: f.date || l.date, type: 'Journal', no: 'LF-' + l.no, narr: (parties[f.inv].name) + ' paid the supplier directly for ' + l.no, src: { k: 'lot', id: l.id }, party: f.inv, lines: [{ l: pl(l.party), dr: f.amt }, { l: pl(f.inv), cr: f.amt }] });
    }));
    /* investors in a lot share each sale's profit (or loss) by their agreed %, their capital stays owed until paid back */
    (D.sales || []).forEach(s => {
      const tot = sum(s.items, i => i.price) || 0, inv = {};
      s.items.forEach(i => {
        const z = S(i.stone), lot = z && z.lotId ? lotMap[z.lotId] : null; if (!lot) return;
        const net = i.price - (tot ? (s.disc || 0) * i.price / tot : 0), pf = net - (z.cost || 0);
        (lot.fund || []).forEach(f => { if (f.inv && f.inv !== 'co' && parties[f.inv]) inv[f.inv] = (inv[f.inv] || 0) + (f.pct || 0) / 100 * pf; });
      });
      Object.keys(inv).forEach(pid => { const v = r2(inv[pid]); if (!v) return; add({ id: 'li:' + s.id + ':' + pid, date: s.date, type: 'Journal', no: 'IP-' + s.no, narr: 'Investor profit share on ' + s.no, src: { k: 'sale', id: s.id }, party: pid, lines: v > 0 ? [{ l: 'invprofit', dr: v }, { l: pl(pid), cr: v }] : [{ l: pl(pid), dr: -v }, { l: 'invprofit', cr: -v }] }); });
    });

    /* credit notes */
    (D.cn || []).forEach(c => {
      const gross = sum(c.items, i => i.price), dsc = gross - c.credit, cost = sum(c.items, i => stoneCost(i.stone));
      add({ id: 'cn:' + c.id, date: c.date, type: 'Credit Note', no: c.no, narr: 'Return from ' + ((parties[c.party] || {}).name || '?') + ' against ' + c.saleNo, src: { k: 'cn', id: c.id }, party: c.party,
        lines: [{ l: 'salesret', dr: gross }, { l: 'discall', cr: dsc > 0 ? dsc : 0 }, { l: 'discall', dr: dsc < 0 ? -dsc : 0 }, { l: pl(c.party), cr: c.credit }, { l: 'stock', dr: cost }, { l: 'cogs', cr: cost }] });
    });

    /* purchases, landed costs, debit notes, cutting fees */
    (D.purchases || []).forEach(p => {
      const v = p.orig != null ? p.orig : p.cost;
      add({ id: 'pu:' + p.id, date: p.date, type: 'Purchase', no: p.no || '', narr: 'Purchase ' + ((S(p.stone) || {}).code || '') + ' from ' + ((parties[p.party] || {}).name || '?'), src: { k: 'purchase', id: p.id }, party: p.party,
        lines: [{ l: 'stock', dr: v }, { l: pl(p.party), cr: v }] });
    });
    (D.dn || []).forEach(n => {
      const p = pMap[n.purchase] || {}, lw = p.landed || 0;
      add({ id: 'dn:' + n.id, date: n.date, type: 'Debit Note', no: n.no, narr: 'Return to ' + ((parties[n.party] || {}).name || '?'), src: { k: 'dn', id: n.id }, party: n.party,
        lines: [{ l: pl(n.party), dr: n.value }, { l: 'stock', cr: n.value }, { l: 'landedwo', dr: lw }, { l: 'stock', cr: lw }] });
    });
    (D.jobs || []).forEach(j => {
      add({ id: 'j:' + j.id, date: j.date, type: 'Journal', no: j.no, narr: 'Cutting fee ' + j.no + ' (added to stone cost)', src: { k: 'job', id: j.id }, party: j.party, lines: [{ l: 'stock', dr: j.cost }, { l: pl(j.party), cr: j.cost }] });
    });

    /* stones with no purchase, no parent and no cutting job: opening stock introduced by the owner */
    const bought = new Set((D.purchases || []).map(p => p.stone)), cutRes = new Set((D.jobs || []).map(j => j.result).filter(Boolean));
    (D.stones || []).forEach(z => {
      if (bought.has(z.id) || z.from || z.lot || cutRes.has(z.id) || z.status === 'Memo In') return;
      if (!(z.cost > 0)) return;
      /* cost of a stone that was split or returned stays where it is; only stones the books cannot explain are introduced */
      add({ id: 'os:' + z.id, date: z.date || '', type: 'Journal', no: 'OS-' + (z.code || ''), narr: 'Stock introduced without a purchase record: ' + (z.code || ''), src: { k: 'stone', id: z.id }, lines: [{ l: 'stock', dr: z.cost }, { l: 'cap', cr: z.cost }] });
    });

    /* cheques (Tally-style post-dated cheque handling): the moment a cheque is received the customer's balance falls and
       'Cheques in hand' rises; the moment one is issued the supplier's balance falls and 'Cheques issued' rises. The bank
       moves only when the cheque clears (a cash-book line). A returned or cancelled cheque reverses the first entry.
       Our own cheque: drawn on one of our bank accounts (c.acct), from a cheque book. It may pay a party (c.party) or any
       other ledger such as an expense or landed cost (c.led).
       Endorsed cheque: a customer's cheque in hand passed on to pay someone. It is an Issued record with c.endorse = the
       received cheque. Entry: Dr payee / Cr Cheques in hand; the bank never moves. If it bounces both entries reverse:
       the customer owes again and the payee is owed again. If the payee gives it back, only the endorsement reverses and
       the cheque is in hand again. */
    const payee = c => c.party ? pl(c.party) : c.led ? (LM[c.led] ? c.led : /^x:/.test(c.led) ? xl(c.led.slice(2)) : /^i:/.test(c.led) ? il(c.led.slice(2)) : 'susp') : 'susp';
    const owed = c => c.party ? pl(c.party) : 'exppay';
    (D.chq || []).forEach(c => {
      if (!c.v2 || c.voidAll) return;
      const In = c.type === 'Received', pdc = In ? 'pdcin' : c.endorse ? 'pdcin' : 'pdcout', d0 = c.recvDate || c.date;
      const nm = c.party ? (parties[c.party] || {}).name || '?' : c.payee || (LM[payee(c)] || {}).name || '?';
      const src = c.endorse ? cMap[c.endorse] : null;
      const narr = In ? 'Cheque ' + c.no + ' received from ' + nm + ' (dated ' + c.date + ')'
        : c.endorse ? 'Customer cheque ' + c.no + (src && parties[src.party] ? ' of ' + parties[src.party].name : '') + ' endorsed to ' + nm + ' (dated ' + c.date + ')'
          : 'Cheque ' + c.no + ' issued to ' + nm + (c.acct ? ' on ' + c.acct : '') + ' (dated ' + c.date + ')';
      add({ id: 'ck:' + c.id, date: d0, type: In ? 'Receipt' : 'Payment', no: c.vno || '', narr, src: { k: 'chq', id: c.id }, party: c.party,
        lines: In ? [{ l: pdc, dr: c.amt }, { l: pl(c.party), cr: c.amt }] : [{ l: payee(c), dr: c.amt }, { l: pdc, cr: c.amt }] });
      if (c.status === 'Returned' || c.status === 'Cancelled') {
        const why = c.status === 'Returned' ? (c.endorse ? ' returned unpaid to ' + nm : ' returned by the bank') : c.endorse ? ' given back by ' + nm : ' cancelled';
        add({ id: 'ckr:' + c.id, date: c.retDate || c.cancelDate || d0, type: 'Journal', no: 'CR-' + c.no, narr: 'Cheque ' + c.no + why + ' - entry reversed', src: { k: 'chq', id: c.id }, party: c.party,
          lines: In ? [{ l: pl(c.party), dr: c.amt }, { l: pdc, cr: c.amt }] : [{ l: pdc, dr: c.amt }, { l: owed(c), cr: c.amt }] });
      }
    });

    /* cash book lines: every one is a Receipt, Payment or Contra with its other side found from the document it belongs to */
    const xfer = c => /^Transfer (to|from) /.test(c.desc || '');
    const pairs = {}, groups = {}, singles = [];
    (D.cash || []).forEach((c, i) => {
      c._i = i;
      if (xfer(c) && c.ref) (pairs[c.ref] = pairs[c.ref] || []).push(c);
      else if (c.vgrp) (groups[c.vgrp] = groups[c.vgrp] || []).push(c);
      else singles.push(c);
    });
    function counter(c) {
      if (c.led && LM[c.led]) return c.led;
      const r = c.ref;
      if (r && sMap[r]) return pl(sMap[r].party);
      if (r && pMap[r]) return pl(pMap[r].party);
      if (r && jMap[r]) return pl(jMap[r].party);
      if (r && eMap[r]) return xl(eMap[r].cat);
      if (r && xMap[r]) return 'stock';
      if (r && cMap[r]) return cMap[r].v2 ? (cMap[r].type === 'Received' ? 'pdcin' : 'pdcout') : pl(cMap[r].party);
      if (r && parties[r]) return pl(r);
      if (/^Balance adjustment|^Cash count|difference/i.test(c.desc || '') && !c.ref) return 'cashdiff';
      return 'susp';
    }
    singles.forEach(c => {
      const cl = al(c.acct), ot = counter(c), In = c.type === 'In';
      add({ id: 'c:' + c.id, date: c.date, type: In ? 'Receipt' : 'Payment', no: c.vno || '', narr: c.desc || '', src: { k: 'cash', id: c.id }, ref: c.ref, cash: c.id,
        lines: In ? [{ l: cl, dr: c.amt }, { l: ot, cr: c.amt }] : [{ l: ot, dr: c.amt }, { l: cl, cr: c.amt }] });
    });
    Object.keys(groups).forEach(k => {
      const G = groups[k], f = G[0], In = f.type === 'In', lines = [];
      G.forEach(c => { const cl = al(c.acct), ot = counter(c); if (In) { lines.push({ l: cl, dr: c.amt }, { l: ot, cr: c.amt }); } else { lines.push({ l: ot, dr: c.amt }, { l: cl, cr: c.amt }); } });
      add({ id: 'cg:' + k, date: f.date, type: In ? 'Receipt' : 'Payment', no: f.vno || '', narr: f.desc || '', src: { k: 'cash', id: f.id }, cash: f.id, lines });
    });
    Object.keys(pairs).forEach(k => {
      const P = pairs[k], o = P.find(c => c.type === 'Out'), i = P.find(c => c.type === 'In');
      if (o && i && P.length === 2) add({ id: 'cv:' + k, date: i.date, type: 'Contra', no: o.vno || i.vno || '', narr: o.desc + ' / ' + i.desc, src: { k: 'cash', id: o.id }, cash: o.id, lines: [{ l: al(i.acct), dr: i.amt }, { l: al(o.acct), cr: o.amt }] });
      else P.forEach(c => { const cl = al(c.acct), In = c.type === 'In'; add({ id: 'c:' + c.id, date: c.date, type: In ? 'Receipt' : 'Payment', no: c.vno || '', narr: (c.desc || '') + ' (unmatched transfer)', src: { k: 'cash', id: c.id }, cash: c.id, lines: In ? [{ l: cl, dr: c.amt }, { l: 'susp', cr: c.amt }] : [{ l: 'susp', dr: c.amt }, { l: cl, cr: c.amt }] }); });
    });

    /* hand-typed journal vouchers */
    (D.vch || []).forEach(v => {
      (v.lines || []).forEach(x => { if (x.l && !LM[x.l]) { const m = /^p:(.*)$/.exec(x.l); if (m) pl(m[1]); else LM[x.l] = { id: x.l, name: '(missing ledger)', group: 'sus', gone: true }, led.push(LM[x.l]); } });
      add({ id: 'v:' + v.id, date: v.date, type: 'Journal', no: v.no || '', narr: v.narr || '', src: { k: 'vch', id: v.id }, lines: v.lines.map(x => ({ l: x.l, dr: x.dr, cr: x.cr })) });
    });

    V.sort((a, b) => {
      const oa = a.type === 'Opening' ? 0 : 1, ob = b.type === 'Opening' ? 0 : 1;
      if (oa !== ob) return oa - ob;
      const da = a.date || '', db = b.date || '';
      return da < db ? -1 : da > db ? 1 : a.seq - b.seq;
    });
    V.forEach((v, i) => v.idx = i);
    return { ledgers: led, LM, vouchers: V, issues, groups: allGroups(D) };
  }

  /* ---------- reading the books ---------- */
  const isDebitNature = (J, id) => { const l = J.LM[id], g = J.groups.find(x => x.id === (l || {}).group); return !g || g.nature === 'A' || g.nature === 'E'; };

  /* all lines of one ledger with a running balance (Dr positive). Openings and everything before `from` fold into the opening balance. */
  function book(J, id, from, to) {
    let op = 0, bal = 0, td = 0, tc = 0; const rows = [];
    J.vouchers.forEach(v => {
      v.lines.forEach(x => {
        if (x.l !== id) return;
        const early = v.type === 'Opening' || (from && v.date < from);
        if (early) { op += x.dr - x.cr; return; }
        if (to && v.date > to) return;
        rows.push({ v, dr: x.dr, cr: x.cr });
      });
    });
    op = r2(op); bal = op;
    const other = (v, id) => { const o = v.lines.filter(x => x.l !== id); const names = [...new Set(o.map(x => (J.LM[x.l] || {}).name || x.l))]; return names.length > 3 ? names.slice(0, 2).join(', ') + ' +' + (names.length - 2) : names.join(', '); };
    rows.forEach(r => { bal = r2(bal + r.dr - r.cr); td += r.dr; tc += r.cr; r.bal = bal; r.vs = other(r.v, id); });
    return { id, opening: op, rows, totDr: r2(td), totCr: r2(tc), closing: bal };
  }

  /* closing balance of every ledger as at a date (and the movement inside a period when `from` is given) */
  function balances(J, to, from) {
    const m = {};
    J.ledgers.forEach(l => m[l.id] = { id: l.id, op: 0, dr: 0, cr: 0, bal: 0 });
    J.vouchers.forEach(v => {
      if (to && v.type !== 'Opening' && v.date > to) return;
      v.lines.forEach(x => {
        const o = m[x.l] || (m[x.l] = { id: x.l, op: 0, dr: 0, cr: 0, bal: 0 });
        if (v.type === 'Opening' || (from && v.date < from)) o.op += x.dr - x.cr; else { o.dr += x.dr; o.cr += x.cr; }
      });
    });
    Object.values(m).forEach(o => { o.op = r2(o.op); o.dr = r2(o.dr); o.cr = r2(o.cr); o.bal = r2(o.op + o.dr - o.cr); });
    return m;
  }
  const descendants = (J, gid) => { const out = [gid]; J.groups.forEach(x => { if (x.parent === gid) descendants(J, x.id).forEach(y => out.push(y)); }); return out; };
  const groupBal = (J, M, gid) => { const ids = new Set(descendants(J, gid)); return r2(sum(J.ledgers.filter(l => ids.has(l.group)), l => (M[l.id] || { bal: 0 }).bal)); };

  /* trial balance: closing debit and credit per ledger; the two totals are equal by construction */
  function trial(J, to) {
    const M = balances(J, to), rows = J.ledgers.map(l => ({ l, b: (M[l.id] || { bal: 0 }).bal })).filter(x => Math.abs(x.b) >= 0.005);
    const dr = r2(sum(rows.filter(x => x.b > 0), x => x.b)), cr = r2(sum(rows.filter(x => x.b < 0), x => -x.b));
    return { rows, dr, cr, diff: r2(dr - cr) };
  }

  /* profit and loss for a period, balance sheet at the end of it */
  function finals(J, from, to) {
    const P = balances(J, to, from), A = balances(J, to);
    const nat = n => J.ledgers.filter(l => (J.groups.find(g => g.id === l.group) || {}).nature === n);
    const mv = (l, M) => { const o = M[l.id] || { dr: 0, cr: 0 }; return r2(o.dr - o.cr); };
    const inc = nat('I').map(l => ({ l, v: -mv(l, P) })).filter(x => Math.abs(x.v) >= .005);
    const exp = nat('E').map(l => ({ l, v: mv(l, P) })).filter(x => Math.abs(x.v) >= .005);
    const totI = r2(sum(inc, x => x.v)), totE = r2(sum(exp, x => x.v));
    /* cumulative profit to date goes to the balance sheet, so it always balances */
    const cum = r2(-sum([...nat('I'), ...nat('E')], l => (A[l.id] || { bal: 0 }).bal));
    const assets = nat('A').map(l => ({ l, v: (A[l.id] || { bal: 0 }).bal })).filter(x => Math.abs(x.v) >= .005);
    const liab = nat('L').map(l => ({ l, v: -(A[l.id] || { bal: 0 }).bal })).filter(x => Math.abs(x.v) >= .005);
    const ta = r2(sum(assets, x => x.v)), tl = r2(sum(liab, x => x.v) + cum);
    return { inc, exp, totI, totE, profit: r2(totI - totE), cum, assets, liab, ta, tl, diff: r2(ta - tl), groupsA: A };
  }

  /* checks that the ledgers agree with the documents. Returns [{name, exp, act, d, st, items, hint}] */
  function check(D, J) {
    const R = [], tol = 0.5, M = balances(J);
    const add = (name, exp, act, o) => { o = o || {}; const d = r2(act - exp); R.push({ name, exp, act, d, st: Math.abs(d) > tol ? (o.warn ? 'warn' : 'bad') : 'ok', items: o.items || [], hint: o.hint || '', money: o.money !== false }); };
    const unb = J.issues.map(x => x.v.type + ' ' + (x.v.no || x.v.id) + ' differed by ' + x.diff + ' (moved to Suspense)');
    R.push({ name: 'Every voucher: total debits = total credits', exp: 0, act: unb.length, d: unb.length, st: unb.length ? 'bad' : 'ok', items: unb, hint: 'Each voucher is tested one by one. A voucher that does not balance is moved to Suspense and shown here.', money: false });
    const T = trial(J);
    add('Trial Balance: total debits = total credits', T.dr, T.cr, { hint: 'The sum of every ledger closing balance.' });
    const bk = {}; (function () { const A = acList(D); A.forEach(a => bk[a] = +(D.open || {})[a] || 0); (D.cash || []).forEach(c => bk[c.acct] = (bk[c.acct] || 0) + (c.type === 'In' ? c.amt : -c.amt)); })();
    Object.keys(bk).forEach(a => { const l = J.LM['a:' + a]; add('Ledger "' + a + '" = Cash Book balance', r2(bk[a]), l ? (M[l.id] || { bal: 0 }).bal : 0, { hint: 'The bank or cash ledger is rebuilt from vouchers; the Cash Book is rebuilt from its own lines.' }); });
    /* debtors and creditors against the documents */
    const due = {}, add2 = (p, v) => due[p] = (due[p] || 0) + v;
    (D.sales || []).forEach(s => add2(s.party, saleTotal(s) - (s.paid || 0)));
    (D.purchases || []).forEach(p => add2(p.party, -(p.cost - p.paid))); (D.jobs || []).forEach(j => add2(j.party, -(j.cost - j.paid)));
    const dItems = [], cItems = [];
    let ledDeb = 0, docDeb = 0, ledCr = 0, docCr = 0;
    (D.parties || []).forEach(p => {
      const l = J.LM['p:' + p.id]; if (!l) return;
      const b = (M[l.id] || { bal: 0 }).bal, dd = due[p.id] || 0;
      if (p.type === 'Customer') { ledDeb += b; docDeb += dd; if (Math.abs(b - dd) > tol) dItems.push(p.name + ': ledger ' + r2(b) + ', invoices ' + r2(dd) + ' (journals, opening balance or on-account amounts)'); }
      if (p.type === 'Supplier' || p.type === 'Cutter') { ledCr += -b; docCr += -dd; if (Math.abs(-b + dd) > tol) cItems.push(p.name + ': ledger owes ' + r2(-b) + ', purchases/jobs ' + r2(-dd) + ' (journals, opening balance or on-account amounts)'); }
    });
    add('Sundry Debtors ledgers = what invoices say customers owe', r2(docDeb), r2(ledDeb), { warn: true, items: dItems, hint: 'A difference means receipts, journals or opening balances on a customer that are not attached to an invoice.' });
    add('Sundry Creditors ledgers = what purchases and cutting jobs say you owe', r2(docCr), r2(ledCr), { warn: true, items: cItems, hint: 'A difference means payments, journals or opening balances on a supplier that are not attached to a purchase.' });
    const own = ['In stock', 'Memo', 'Cutting'], phys = r2(sum((D.stones || []).filter(z => own.includes(z.status)), z => z.cost || 0));
    add('Stock-in-hand ledger = cost of stones you own', phys, (M.stock || { bal: 0 }).bal, { warn: true, hint: 'If you edit a stone’s cost after it was bought or sold, the stock list and the ledger will differ by that amount.' });
    const sus = (M.susp || { bal: 0 }).bal;
    add('Suspense Account is clear', 0, sus, { warn: true, hint: 'Cash-book lines without a known other side go here. Open the Suspense ledger and give each line its proper ledger.', items: (J.vouchers.filter(v => v.lines.some(x => x.l === 'susp')).slice(0, 15).map(v => (v.date || '') + ' ' + v.type + ' ' + (v.no || '') + ' ' + (v.narr || '')) ) });
    const lotBad = [];
    (D.lots || []).forEach(l => { const pc = sum((D.purchases || []).filter(p => p.lotId === l.id), p => (p.orig != null ? p.orig : p.cost)); if (Math.abs(pc - (l.cost || 0)) > tol) lotBad.push(l.no + ': lot cost ' + r2(l.cost) + ', purchases ' + r2(pc)); const f = sum(l.fund || [], x => x.pct || 0); if (f > 100.01) lotBad.push(l.no + ': investor profit shares add to ' + f + '%'); });
    R.push({ name: 'Lots: lot cost = its purchases, investor profit shares within 100%', exp: 0, act: lotBad.length, d: lotBad.length, st: lotBad.length ? 'bad' : 'ok', items: lotBad, hint: '', money: false });
    const pend = t => r2(sum((D.chq || []).filter(c => c.v2 && !c.voidAll && c.status === 'Pending' && c.type === t && !c.endorse), c => c.amt));
    add('Cheques in hand ledger = received cheques not yet cleared', pend('Received'), (M.pdcin || { bal: 0 }).bal, { hint: 'Every received cheque is held here until the bank clears it. A returned cheque is taken out again.' });
    add('Cheques issued ledger = issued cheques not yet cleared', pend('Issued'), -(M.pdcout || { bal: 0 }).bal, { hint: 'Every issued cheque is owed to the bank here until it clears.' });
    const gone = J.ledgers.filter(l => l.gone && Math.abs((M[l.id] || { bal: 0 }).bal) >= .5).map(l => l.name + ' has a balance but the party was deleted');
    R.push({ name: 'No balances on deleted parties or missing ledgers', exp: 0, act: gone.length, d: gone.length, st: gone.length ? 'warn' : 'ok', items: gone, hint: '', money: false });
    return R;
  }


  /* lot by lot: cost, what is sold, profit, and what each investor funded, earned, was released and is owed now */
  function lotReport(D) {
    const S = id => (D.stones || []).find(x => x.id === id) || {};
    return (D.lots || []).map(l => {
      const st = (D.stones || []).filter(z => z.lotId === l.id), ids = new Set(st.map(z => z.id));
      const cost = l.cost != null ? l.cost : sum(l.lines || [], x => x.amt);
      let rev = 0, sc = 0, n = 0;
      (D.sales || []).forEach(s => { const tot = sum(s.items, i => i.price) || 0; s.items.forEach(i => { if (!ids.has(i.stone)) return; const z = S(i.stone), net = i.price - (tot ? (s.disc || 0) * i.price / tot : 0); rev += net; sc += z.cost || 0; n++; }); });
      const own = ['In stock', 'Memo', 'Cutting'], stock = sum(st.filter(z => own.includes(z.status)), z => z.cost || 0), profit = r2(rev - sc);
      const inv = (l.fund || []).filter(f => f.inv && f.inv !== 'co').map(f => {
        const rel = cost > 0 ? Math.min(f.amt, f.amt / cost * sc) : 0, pf = (f.pct || 0) / 100 * profit;
        /* what was paid to this investor for the lot, split into profit and capital. A payment with no label goes to profit first. */
        const L = (D.cash || []).filter(c => c.lot === l.id && c.ref === f.inv && !c.fund), sg = c => c.type === 'Out' ? c.amt : -c.amt;
        /* cheques to the investor (our own or a customer's endorsed) count as paid from the day they are given, until returned */
        const K = [].concat(...(D.chq || []).filter(c => c.type === 'Issued' && c.party === f.inv && !c.voidAll && c.status !== 'Returned' && c.status !== 'Cancelled').map(c => (c.alloc || []).filter(a => a.lot === l.id)));
        const pP = sum(L.filter(c => c.part === 'profit'), sg) + sum(K.filter(a => a.part === 'profit'), a => a.amt), pC = sum(L.filter(c => c.part === 'capital'), sg) + sum(K.filter(a => a.part === 'capital'), a => a.amt), pU = sum(L.filter(c => c.part !== 'profit' && c.part !== 'capital'), sg) + sum(K.filter(a => a.part !== 'profit' && a.part !== 'capital'), a => a.amt);
        const profitTarget = Math.max(0, pf), capTarget = rel + Math.min(0, pf), useP = Math.min(pU, Math.max(0, profitTarget - pP)), profitPaid = pP + useP, capitalPaid = pC + (pU - useP), paid = pP + pC + pU;
        return { f, party: f.inv, funded: f.amt, pct: f.pct || 0, released: r2(rel), profit: r2(pf), paid: r2(paid), profitPaid: r2(profitPaid), capitalPaid: r2(capitalPaid), profitDue: r2(profitTarget - profitPaid), capitalDue: r2(capTarget - capitalPaid), due: r2(rel + pf - paid), owed: r2(f.amt + pf - paid) };
      });
      const invAmt = sum(inv, x => x.funded), invPct = sum(inv, x => x.pct);
      return { lot: l, cost: r2(cost), stones: st.length, sold: n, revenue: r2(rev), soldCost: r2(sc), stock: r2(stock), profit, invFunded: r2(invAmt), coFunded: r2(cost - invAmt), coPct: r2(100 - invPct), coProfit: r2(profit * (100 - invPct) / 100), inv };
    });
  }

  /* cheque books: our own cheque leaves on one bank account. A leaf is used once a cheque with that number is written on
     the account (even if it is later cancelled), or when it is marked spoiled. */
  const leafKey = n => String(n || '').replace(/\D/g, '');
  function leaves(D, b) {
    const a = +leafKey(b.from), z = +leafKey(b.to), w = String(b.from || '').length, out = [];
    if (!(z >= a) || z - a > 2000) return { list: out, used: 0, spoiled: 0, free: 0, next: '' };
    const mine = (D.chq || []).filter(c => c.type === 'Issued' && !c.endorse && c.acct === b.acct), sp = new Set((b.spoiled || []).map(x => +leafKey(x.no)));
    for (let i = a; i <= z; i++) { const no = String(i).padStart(w, '0'), c = mine.find(x => +leafKey(x.no) === i && leafKey(x.no) !== ''); out.push({ no, c: c || null, spoiled: sp.has(i) ? (b.spoiled || []).find(x => +leafKey(x.no) === i) : null }); }
    const used = out.filter(x => x.c).length, spoiled = out.filter(x => !x.c && x.spoiled).length, fr = out.filter(x => !x.c && !x.spoiled);
    return { list: out, used, spoiled, free: fr.length, next: fr.length ? fr[0].no : '' };
  }
  function nextLeaf(D, acct) {
    for (const b of (D.chqbooks || []).filter(x => x.acct === acct && !x.closed)) { const L = leaves(D, b); if (L.next) return { book: b, no: L.next, left: L.free }; }
    return null;
  }

  /* validates a hand-typed journal. Returns '' when fine, otherwise the reason. */
  function validJournal(v, J) {
    if (!v.date) return 'Choose a date.';
    const L = (v.lines || []).filter(x => x.l && (x.dr > 0 || x.cr > 0));
    if (L.length < 2) return 'A journal needs at least two lines (one debit and one credit).';
    if (L.some(x => x.dr > 0 && x.cr > 0)) return 'A line can be a debit or a credit, not both.';
    if (L.some(x => x.dr < 0 || x.cr < 0)) return 'Amounts cannot be negative.';
    if (L.some(x => J.LM[x.l] && J.LM[x.l].acct)) return 'Cash and bank ledgers are not allowed in a journal. Use a Receipt, Payment or Contra voucher so the Cash Book stays right.';
    const d = r2(sum(L, x => x.dr) - sum(L, x => x.cr));
    if (Math.abs(d) >= 0.005) return 'Debits and credits differ by ' + Math.abs(d) + '. They must be equal.';
    return '';
  }

  g.GemAcct = { leaves, nextLeaf, settleCheque, unsettleCheque, docDue, lotReport, GROUPS, DEF_EXP, DEF_INC, build, book, balances, trial, finals, check, validJournal, stamp, migrate, nextNo, ledgers, allGroups, groupBal, descendants, acList, expCats, incCats, isDebitNature, r2, saleTotal, acctGroup, partyGroup };
  if (typeof module !== 'undefined') module.exports = g.GemAcct;
})(typeof window !== 'undefined' ? window : globalThis);
