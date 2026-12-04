/* Gem ERP :: modules/tabs.js
   Owner chooses, person by person, which tabs they may open. Saved with the company data (D.tabs[email]).
   People with no custom list get the usual rules for their role. The Favourites tab, Coach and Guide are always open.
   (This controls what the app shows; the real lock on cloud data is firestore.rules.) */
function tabAccess(email) {
  if (typeof myRole == 'function' && myRole() !== 'owner') return deny();
  const G = Menu.groups(), lab = Object.fromEntries(NAV), cur = (D.tabs || {})[email], d = $('#dlg'); d.className = ''; d.style.width = 'min(720px,96vw)';
  const skip = new Set(['favs', 'ledger', 'lot', 'team', 'coach', 'guide']), isOn = k => cur ? cur.includes(k) : (typeof BLOCKED_FOR_ROLE == 'function' ? true : true);
  d.innerHTML = `<h3>Tabs for ${e(email)}</h3><p class="m">Tick what this person may open. Leave on “Role default” to use the normal rules for their role. Favourites, Coach and Guide are always available.</p><div class="bar"><button class="sm" id="tsa">Select all</button><button class="sm" id="tsn">Clear all</button><button class="sm" id="tsc">Only sales tabs</button></div><div id="tl" style="max-height:52vh;overflow:auto">${G.map(g => { const ps = g.p.filter(k => !skip.has(k) && lab[k]); return ps.length ? `<div style="margin:10px 0 4px"><label><input type="checkbox" class="tg"> <b>${e(g.n)}</b></label></div><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:2px 10px;padding-left:18px">${ps.map(k => `<label><input type="checkbox" value="${k}" ${cur && cur.includes(k) ? 'checked' : ''}> ${e(lab[k])}</label>`).join('')}</div>` : ''; }).join('')}</div><div class="dlgbar"><button onclick="dlg.close()">Cancel</button><button id="tdef">Use role default</button><button class="b1" id="ok">Save</button></div>`;
  const all = v => d.querySelectorAll('#tl input[value]').forEach(x => x.checked = v);
  d.querySelector('#tsa').onclick = () => all(true); d.querySelector('#tsn').onclick = () => all(false);
  d.querySelector('#tsc').onclick = () => { all(false); ['sales', 'salesapp', 'find', 'customers', 'stock', 'lots', 'memo', 'quotes', 'wants', 'reminders', 'tasks', 'alerts', 'dashboard', 'catalogue', 'pricing'].forEach(k => { const x = d.querySelector('#tl input[value="' + k + '"]'); if (x) x.checked = true; }); };
  d.querySelectorAll('.tg').forEach(g => g.onchange = () => g.closest('div').nextElementSibling.querySelectorAll('input').forEach(x => x.checked = g.checked));
  d.querySelector('#tdef').onclick = () => { if (D.tabs) delete D.tabs[email]; log('Tabs for ' + email + ': role default'); save(); d.close(); go(); if (typeof renderTeam == 'function') renderTeam(); };
  d.querySelector('#ok').onclick = () => { const on = [...d.querySelectorAll('#tl input[value]:checked')].map(x => x.value); D.tabs = D.tabs || {}; D.tabs[email] = on; log('Tabs for ' + email + ': ' + on.length + ' allowed'); save(); d.close(); go(); if (typeof renderTeam == 'function') renderTeam(); };
  d.showModal();
}
