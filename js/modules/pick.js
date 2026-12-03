/* Gem ERP :: modules/pick.js
   Search everywhere. Every drop-down with 6 or more choices becomes a type-to-search box (works with the keyboard:
   type, Up/Down, Enter, Esc). Every tick-list of stones (new invoice, memo, returns, quotations) gets a search box with
   category and lot filters. Nothing else in the app needs to change: the original <select> stays in the page, hidden. */
const Pick = (function () {
  const MIN = 6;
  const norm = s => String(s || '').toLowerCase();
  let panel = null, cur = null;
  const closePanel = () => { if (panel) { panel.remove(); panel = null; } if (cur) { cur.w.classList.remove('open'); cur = null; } };
  const items = sel => { const out = []; [...sel.children].forEach(c => { if (c.tagName === 'OPTGROUP') [...c.children].forEach(o => out.push({ o, g: c.label })); else out.push({ o: c, g: '' }); }); return out; };
  function enhance(sel) {
    if (sel.dataset.pk || sel.multiple || sel.options.length < MIN || sel.closest('.nopick') || sel.classList.contains('nopick')) return;
    sel.dataset.pk = '1';
    const w = document.createElement('div'); w.className = 'pk'; sel.parentNode.insertBefore(w, sel);
    const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'pk-in'; inp.autocomplete = 'off'; inp.setAttribute('aria-label', 'Type to search'); inp.placeholder = 'Type to search…';
    w.appendChild(inp); w.appendChild(sel); sel.classList.add('pk-native'); sel.tabIndex = -1;
    const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    const txt = () => { const o = sel.options[sel.selectedIndex]; return o && o.value !== '' ? o.textContent.trim() : (o ? '' : ''); };
    const sync = () => { if (document.activeElement !== inp) inp.value = txt(); inp.disabled = sel.disabled; };
    Object.defineProperty(sel, 'value', { get() { return desc.get.call(sel); }, set(v) { desc.set.call(sel, v); sync(); } });
    sel.addEventListener('change', sync); sync();
    let hi = 0, list = [];
    function show(filter) {
      closePanel(); cur = { w, sel, inp }; w.classList.add('open');
      const words = norm(filter).split(/\s+/).filter(Boolean);
      list = items(sel).filter(x => { const t = norm(x.o.textContent + ' ' + x.g); return words.every(q => t.includes(q)); });
      panel = document.createElement('div'); panel.className = 'pk-panel';
      let last = null, h = '';
      list.slice(0, 200).forEach((x, i) => { if (x.g !== last) { last = x.g; if (x.g) h += `<div class="pk-g">${e(x.g)}</div>`; } h += `<div class="pk-i${x.o.value === sel.value ? ' sel' : ''}${i === hi ? ' hi' : ''}" data-i="${i}">${e(x.o.textContent.trim() || '—')}</div>`; });
      panel.innerHTML = h || '<div class="pk-g">Nothing matches</div>' + '';
      if (list.length > 200) panel.insertAdjacentHTML('beforeend', '<div class="pk-g">Type more to narrow the list…</div>');
      const host = inp.closest('dialog[open]') || document.body; host.appendChild(panel);
      const r = inp.getBoundingClientRect(), ph = Math.min(panel.scrollHeight, 280), below = innerHeight - r.bottom;
      panel.style.left = r.left + 'px'; panel.style.width = Math.max(r.width, 220) + 'px'; panel.style.top = (below > ph + 12 || below > r.top ? r.bottom + 2 : r.top - ph - 2) + 'px'; panel.style.maxHeight = '280px';
      panel.onmousedown = ev => { const d = ev.target.closest('.pk-i'); if (!d) return; ev.preventDefault(); choose(list[+d.dataset.i]); };
      const sl = panel.querySelector('.hi, .sel'); if (sl) sl.scrollIntoView({ block: 'nearest' });
    }
    function choose(x) { if (!x) return; desc.set.call(sel, x.o.value); sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); closePanel(); inp.value = txt(); inp.blur(); }
    inp.addEventListener('focus', () => { hi = Math.max(0, items(sel).findIndex(x => x.o.value === sel.value)); inp.select(); show(''); });
    inp.addEventListener('input', () => { hi = 0; show(inp.value); });
    inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) { closePanel(); inp.value = txt(); } }, 120));
    inp.addEventListener('keydown', ev => {
      if (!panel) { if (ev.key === 'ArrowDown') show(inp.value); return; }
      const move = d => { hi = Math.max(0, Math.min(list.length - 1, hi + d)); panel.querySelectorAll('.pk-i').forEach(n => n.classList.toggle('hi', +n.dataset.i === hi)); const n = panel.querySelector('.hi'); if (n) n.scrollIntoView({ block: 'nearest' }); };
      if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); } else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
      else if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); choose(list[hi]); }
      else if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); closePanel(); inp.value = txt(); }
      else if (ev.key === 'Tab') { closePanel(); inp.value = txt(); }
    });
  }
  /* tick-lists of stones: search + category + lot */
  function enhancePick(box) {
    if (box.dataset.pk || box.children.length < 6) return; box.dataset.pk = '1';
    const rows = () => [...box.children].filter(c => c.tagName === 'DIV' && !c.classList.contains('pkbar')), txtOf = r => norm(r.textContent);
    const all = rows().map(txtOf).join(' '), cats = (typeof TYPES !== 'undefined' ? TYPES : []).filter(t => all.includes(norm(t))), lots = (D.lots || []).filter(l => all.includes(norm(l.no)));
    const bar = document.createElement('div'); bar.className = 'pkbar';
    bar.innerHTML = `<input type="search" class="pkq" placeholder="Search code, type, lot, carats…"><select class="pkc nopick"><option value="">All categories</option>${cats.map(c => `<option>${e(c)}</option>`).join('')}</select>${lots.length ? `<select class="pkl nopick"><option value="">All lots</option>${lots.map(l => `<option>${e(l.no)}</option>`).join('')}</select>` : ''}<span class="m pkn"></span>`;
    box.parentNode.insertBefore(bar, box);
    const run = () => { const q = norm(bar.querySelector('.pkq').value).split(/\s+/).filter(Boolean), c = norm(bar.querySelector('.pkc').value), l = bar.querySelector('.pkl') ? norm(bar.querySelector('.pkl').value) : ''; let n = 0, tot = 0; rows().forEach(r => { const t = txtOf(r), ok = q.every(w => t.includes(w)) && (!c || t.includes(c)) && (!l || t.includes(l)); r.style.display = ok ? '' : 'none'; tot++; if (ok) n++; }); bar.querySelector('.pkn').textContent = n + ' of ' + tot; };
    bar.addEventListener('input', run); bar.addEventListener('change', run); run();
    bar.querySelector('.pkq').addEventListener('keydown', ev => { if (ev.key === 'Enter') ev.preventDefault(); });
  }
  const scan = root => { if (!root || !root.querySelectorAll) return; root.querySelectorAll('select').forEach(enhance); root.querySelectorAll('.pick').forEach(enhancePick); };
  let t = 0;
  new MutationObserver(() => { cancelAnimationFrame(t); t = requestAnimationFrame(() => { scan(document.getElementById('dlg')); scan(document.getElementById('pg')); }); }).observe(document.body, { childList: true, subtree: true });
  addEventListener('scroll', closePanel, true); addEventListener('resize', closePanel);
  return { scan, enhance };
})();
