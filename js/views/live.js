import { esc, money, withUnit } from '../util.js';
import { liveSnapshot, buildMoves, productById } from '../logic.js';
import { setTopbar, badge } from '../ui.js';

export function render(root, ctx) {
  const { store, go } = ctx;
  const s = liveSnapshot(store);
  const moves = buildMoves(store).slice(-12).reverse();

  setTopbar({ title: 'الجرد اللحظي', sub: 'الحال دلوقتي', back: true, onBack: () => go('#/reports') });

  root.innerHTML = `
    <div class="kpis">
      <div class="kpi accent"><div class="lab">قيمة المخزون</div><div class="val">${money(s.stockValue)}</div></div>
      <div class="kpi ${s.cash.expected < 0 ? 'red' : 'green'}"><div class="lab">الخزنة</div><div class="val">${money(s.cash.expected)}</div></div>
      <div class="kpi green"><div class="lab">مستحق ليّ</div><div class="val">${money(s.rec.total)}</div></div>
      <div class="kpi red"><div class="lab">مستحق عليّا</div><div class="val">${money(s.pay.total)}</div></div>
      <div class="kpi"><div class="lab">التالف/المنتهي</div><div class="val">${money(s.damaged)}</div></div>
      <div class="kpi"><div class="lab">أصناف تحت الحد</div><div class="val">${s.low.length}</div></div>
    </div>

    <div class="card">
      <div class="card-h"><h2>المخزون دلوقتي</h2><span class="muted">${s.products} صنف</span></div>
      ${store.products.length ? store.products.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar')).map((p) => {
        const low = Number(p.minQty || 0) > 0 && Number(p.qty) <= Number(p.minQty);
        return `<div class="row">
          <div class="grow"><div class="t">${esc(p.name)}</div><div class="s">${esc(withUnit(p.qty, p.baseUnit))}${low ? ' · تحت الحد' : ''}</div></div>
          <div class="amount ${low ? 'amount-neg' : ''}">${money(p.qty * (p.cost || 0))}</div>
        </div>`;
      }).join('') : '<div class="muted" style="padding:8px 2px">مفيش أصناف.</div>'}
    </div>

    <div class="card">
      <div class="card-h"><h2>آخر حركات المخزون</h2></div>
      ${moves.length ? moves.map((m) => {
        const p = productById(store, m.productId);
        return `<div class="row">
          <div class="grow"><div class="t">${esc(p ? p.name : '')}</div><div class="s">${esc(m.label || m.refType)} · ${m.date}</div></div>
          <div class="amount ${m.qty > 0 ? 'amount-pos' : 'amount-neg'}">${m.qty > 0 ? '+' : ''}${m.qty}</div>
        </div>`;
      }).join('') : '<div class="muted" style="padding:8px 2px">مفيش حركة.</div>'}
    </div>`;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
}
