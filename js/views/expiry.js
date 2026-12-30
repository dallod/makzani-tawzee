import { esc, money, fmtDate, withUnit } from '../util.js';
import { expiryReport, productById, customerReport, returnTotal } from '../logic.js';
import { setTopbar, badge, emptyState, sectionTitle } from '../ui.js';

export function render(root, ctx) {
  const { store, go } = ctx;
  const rep = expiryReport(store, 30);
  const perCustomer = store.customers.map((c) => ({ c, rep: customerReport(store, c.id) })).filter((x) => x.rep.expiryReturns.length);

  setTopbar({ title: 'تواريخ الصلاحية', sub: `${rep.expired.length} منتهي · ${rep.soon.length} قرب يخلص`, back: true, onBack: () => go('#/reports') });

  const row = (x, kind) => {
    const p = productById(store, x.productId);
    return `<div class="row link" data-go="#/products/${x.productId}">
      <div class="grow">
        <div class="t">${esc(x.name || (p ? p.name : ''))}</div>
        <div class="s">${esc(withUnit(x.qty, x.unit))} · صلاحية ${fmtDate(x.expiry)} · ${kind === 'expired' ? 'فات' : 'باقي ' + x.days + ' يوم'} · استلام ${fmtDate(x.date)}</div>
      </div>
      ${kind === 'expired' ? badge('منتهي', 'bad') : badge(x.days + ' يوم', 'warn')}
    </div>`;
  };

  root.innerHTML = `
    ${rep.expired.length ? `<div class="card">
      <div class="card-h"><h2>منتهي الصلاحية</h2><span class="muted">${rep.expired.length}</span></div>
      ${rep.expired.map((x) => row(x, 'expired')).join('')}
    </div>` : ''}

    <div class="card">
      <div class="card-h"><h2>قرب يخلص (٣٠ يوم)</h2><span class="muted">${rep.soon.length}</span></div>
      ${rep.soon.length ? rep.soon.map((x) => row(x, 'soon')).join('') : '<div class="muted" style="padding:8px 2px">مفيش حاجة قربت تخلص.</div>'}
    </div>

    ${sectionTitle('مرتجعات انتهاء الصلاحية لكل تاجر')}
    <div class="card tight">
      ${perCustomer.length ? perCustomer.map(({ c, rep: r }) => `<div class="row link" data-go="#/customers/${c.id}">
        <div class="grow"><div class="t">${esc(c.name)}</div><div class="s">${r.expiryReturns.length} مرتجع صلاحية من ${r.returns.length} مرتجع</div></div>
        <div class="amount amount-neg">${money(r.expiryReturns.reduce((s, x) => s + returnTotal(x, store), 0))}</div>
      </div>`).join('') : '<div class="muted" style="padding:8px 2px">مفيش مرتجعات صلاحية مسجلة.</div>'}
    </div>

    ${!rep.rows.length ? `<div class="card">${emptyState('📅', 'مفيش تواريخ صلاحية مسجلة', 'سجّل تاريخ الصلاحية في سطر الاستلام عشان التقرير يشتغل.')}</div>` : ''}`;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
}
