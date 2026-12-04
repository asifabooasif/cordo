/* Gem ERP :: modules/favs.js
   The Favourites tab: always the first tab and the page the app opens on. You choose which pages live in it
   (Add tabs), reorder them and remove them. It shares the list with the pin button on every page.
   Also the combined Sales and On Approval page from the business notes. */
NAV.unshift(['favs', 'Favourites']);
NAV.push(['vouchers', 'Vouchers'], ['daybook', 'Day Book'], ['ledgers', 'All Ledgers'], ['ledger', 'Ledger'], ['coa', 'Chart of Accounts'], ['tbal', 'Trial Balance'], ['finals', 'Final Accounts'], ['acproof', 'Books Check'], ['banks', 'Bank Accounts'], ['investors', 'Investors'], ['find', 'Find Customer'], ['recpay', 'Receivables & Payables'], ['salesapp', 'Sales & On Approval'], ['coach', 'Accounting Coach']);
const FAV_DEFAULT = ['vouchers', 'ledgers', 'daybook', 'find', 'recpay', 'banks', 'cheques', 'expenses'];
const favList = () => { let l = null; try { l = JSON.parse(localStorage.getItem('gem_fav')); } catch (x) { } if (!Array.isArray(l) || !l.length) { l = FAV_DEFAULT.slice(); try { localStorage.setItem('gem_fav', JSON.stringify(l)); } catch (x) { } } return l; };
const favSave = l => { try { localStorage.setItem('gem_fav', JSON.stringify(l)); } catch (x) { } if (typeof Menu !== 'undefined' && Menu.favSet) Menu.favSet(l); };
const favDesc = { vouchers: 'Payment, Receipt, Contra, Journal', ledgers: 'Every ledger and its transactions', daybook: 'All vouchers by date', find: 'Search customers and suppliers', recpay: 'Who owes you, who you owe', banks: 'Create and manage bank accounts', cheques: 'Income and outgoing cheques', expenses: 'Company and purchase expenses', investors: 'Capital, withdrawals, profit share', coa: 'Groups, ledgers, categories', tbal: 'Debits equal credits', finals: 'Profit & loss and balance sheet', acproof: 'Proof that the books agree', salesapp: 'Invoices and stones on approval', coach: 'Step by step guidance' };
pages.favs = function () {
  const L = NAV.filter(n => n[0] !== 'favs'), lab = Object.fromEntries(L), ok = k => typeof pages[k] == 'function' && (typeof pageOK != 'function' || pageOK(k)), fav = favList().filter(k => lab[k] && ok(k));
  const tile = (k, i) => `<div class="card favt" style="cursor:pointer;margin:0" onclick="location.hash='${k}'"><div style="display:flex;gap:10px;align-items:center">${typeof ic == 'function' ? ic(k, 22) : ''}<b>${e(lab[k])}</b></div><div class="m" style="margin-top:6px;font-size:12.5px">${e(favDesc[k] || (typeof Menu !== 'undefined' && Menu.pd ? Menu.pd(k) : '') || '')}</div><div class="noprint" style="display:flex;gap:4px;margin-top:10px" onclick="event.stopPropagation()"><button class="sm" title="Move earlier" ${i == 0 ? 'disabled' : ''} onclick="favMove(${i},-1)">◀</button><button class="sm" title="Move later" ${i == fav.length - 1 ? 'disabled' : ''} onclick="favMove(${i},1)">▶</button><button class="sm" title="Remove from favourites" onclick="favRemove('${k}')">✕ Remove</button></div></div>`;
  return `<h1>★ Favourites</h1><div class="bar"><button class="b1" onclick="favAdd()">+ Add tabs</button><button onclick="favReset()">Reset to suggested</button><button onclick="location.hash='coach'">Accounting Coach</button><button onclick="Menu.pref('gem_density',document.documentElement.getAttribute('data-density')==='compact'?'comfortable':'compact')">Layout: ${document.documentElement.getAttribute('data-density')==='compact'?'compact':'comfortable'} (switch)</button></div><p class="m">Your own quick list. Add the pages you use every day; they also show at the top of the menu. This tab opens first every time.</p><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;margin-top:10px">${fav.map(tile).join('') || '<p class="m">No tabs yet. Press + Add tabs.</p>'}</div>`;
};
function favMove(i, d) { const l = favList(), j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; favSave(l); go(); }
function favRemove(k) { favSave(favList().filter(x => x !== k)); go(); }
function favReset() { favSave(FAV_DEFAULT.slice()); go(); }
function favAdd() {
  const lab = Object.fromEntries(NAV), cur = new Set(favList()), ok = k => typeof pages[k] == 'function' && (typeof pageOK != 'function' || pageOK(k)) && k !== 'favs' && k !== 'ledger';
  const G = (typeof Menu !== 'undefined' && Menu.groups) ? Menu.groups() : [{ n: 'All pages', p: NAV.map(n => n[0]) }], d = $('#dlg'); d.className = '';
  d.innerHTML = `<h3>Add tabs to Favourites</h3><p class="m">Tick the pages you want. They appear in the order you tick them.</p><input type="search" id="fas" placeholder="Filter…" style="width:100%;margin:8px 0" oninput="document.querySelectorAll('#fal label').forEach(l=>l.style.display=l.textContent.toLowerCase().includes(this.value.toLowerCase())?'':'none')"><div id="fal" style="max-height:52vh;overflow:auto">${G.map(g => { const ps = g.p.filter(ok); return ps.length ? `<div class="m" style="margin:10px 0 4px"><b>${e(g.n)}</b></div>` + ps.map(k => `<label style="display:flex;gap:8px;padding:4px 0"><input type="checkbox" value="${k}" ${cur.has(k) ? 'checked' : ''}> ${e(lab[k] || k)}</label>`).join('') : ''; }).join('')}</div><div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button class="b1" id="ok">Save</button></div>`;
  $('#ok').onclick = () => { const on = [...d.querySelectorAll('#fal input:checked')].map(x => x.value), keep = favList().filter(k => on.includes(k)), add = on.filter(k => !keep.includes(k)); favSave(keep.concat(add)); d.close(); go(); };
  d.showModal();
}

/* ---- Sales and On Approval, side by side (note item 7) ---- */
let SAT = 'sales';
pages.salesapp = function () {
  const tabs = `<div class="bar"><button class="${SAT == 'sales' ? 'b1' : ''}" onclick="SAT='sales';go()">Sales</button><button class="${SAT == 'appr' ? 'b1' : ''}" onclick="SAT='appr';go()">On approval (memo)</button></div>`;
  const body = SAT == 'sales' ? pages.sales() : pages.memo();
  return `<h1>Sales &amp; On Approval</h1>${tabs}${body.replace(/<h1>.*?<\/h1>/, '')}`;
};
