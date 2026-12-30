import { esc, money, fmtDate, daysBetween, todayISO } from '../util.js';
import { summary, receivables, payables, invoiceTotalField } from '../logic.js';
import { ICON, emptyState, badge, sectionTitle, setTopbar } from '../ui.js';

export function render(root, ctx) {
  const { store, go } = ctx;
  const s = summary(store);
  setTopbar({
    title: store.settings.businessName || 'مخزني للتوزيع',
    sub: 'مخزن توزيع — مخزون وحسابات',
    actions: [{ act: 'set', label: '⚙', onClick: () => go('#/settings') }],
  });
  const rec = receivables(store);
  const pay = payables(store);
  const overdue = [];
  rec.rows.forEach((r) => {
    if (r.aging.d60 + r.aging.d90 > 0) overdue.push({ party: r.party, amount: r.aging.d60 + r.aging.d90 });
  });
  pay.rows.forEach((r) => {
    if (r.aging.d60 + r.aging.d90 > 0) overdue.push({ party: r.party, amount: r.aging.d60 + r.aging.d90, supplier: true });
  });

  const recent = [
    ...store.sales.map((x) => ({ ...x, kind: 'sale' })),
    ...store.purchases.map((x) => ({ ...x, kind: 'purchase' })),
  ].sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date))).slice(0, 5);

  const nameOf = (inv) => {
    if (inv.kind === 'sale') {
      const c = store.customers.find((x) => x.id === inv.customerId);
      return c ? c.name : 'محل محذوف';
    }
    const sp = store.suppliers.find((x) => x.id === inv.supplierId);
    return sp ? sp.name : 'موزع محذوف';
  };

  const low = s.lowStock.slice(0, 4);
  const lastB = store.settings.lastBackup;
  const daysB = lastB ? Math.floor((Date.now() - new Date(lastB).getTime()) / 86400000) : null;
  const needBackup = daysB === null || daysB >= 7;

  root.innerHTML = `
    <div class="kpis">
      <div class="kpi accent">
        <div class="lab">مبيعات النهاردة</div>
        <div class="val">${money(s.salesToday)} <small>ج.م</small></div>
      </div>
      <div class="kpi ${s.cashExpected < 0 ? 'red' : ''}">
        <div class="lab">الصندوق المتوقع</div>
        <div class="val">${money(s.cashExpected)} <small>ج.م</small></div>
      </div>
      <div class="kpi green">
        <div class="lab">مستحق ليّ عند المحلات</div>
        <div class="val">${money(s.receivables)} <small>ج.م</small></div>
      </div>
      <div class="kpi red">
        <div class="lab">مستحق عليّا للموزعين</div>
        <div class="val">${money(s.payables)} <small>ج.م</small></div>
      </div>
    </div>

    <div class="fab-row">
      <button class="fab" data-go="#/purchases/new">
        <span class="ic">${ICON.invoice}</span>
        <b>استلام فاتورة</b><span>من موزع</span>
      </button>
      <button class="fab" data-go="#/sales/new">
        <span class="ic">${ICON.box}</span>
        <b>فاتورة بيع</b><span>لمحل أو سوبر ماركت</span>
      </button>
      <button class="fab" data-go="#/count/new">
        <span class="ic">${ICON.count}</span>
        <b>جرد جديد</b><span>عدّ وقارن</span>
      </button>
      <button class="fab" data-go="#/accounts">
        <span class="ic">${ICON.wallet}</span>
        <b>الحسابات</b><span>العجز ومصدره</span>
      </button>
    </div>

    ${needBackup ? `<div class="notice">${ICON.alert}<div>${daysB === null ? 'ما عملتش نسخة احتياطية لسه.' : `آخر نسخة احتياطية من ${daysB} يوم.`} بياناتك محفوظة على المتصفح ده بس — <a href="#/settings">اعمل نسخة</a> عشان تضمنها.</div></div>` : ''}
    ${s.draftCounts ? `<div class="notice">${ICON.alert}<div>عندك جرد لسه متمش اعتماده. <a href="#/count">افتحه واعتمده</a> عشان الأرصدة تتظبط.</div></div>` : ''}

    ${overdue.length ? `<div class="card">
      <div class="card-h"><h2>فلوس متأخرة</h2><span class="muted">أكتر من ٦٠ يوم</span></div>
      ${overdue.slice(0, 4).map((o) => `<div class="row link" data-go="${o.supplier ? '#/accounts' : '#/accounts'}">
        <div class="grow"><div class="t">${esc(o.party.name)}</div><div class="s">${o.supplier ? 'عليّا للموزع' : 'عند المحل'}</div></div>
        <div class="amount amount-neg">${money(o.amount)}</div>
      </div>`).join('')}
    </div>` : ''}

    ${low.length ? `<div class="card">
      <div class="card-h"><h2>أصناف تحت الحد</h2><a class="muted" href="#/items">الكل</a></div>
      ${low.map((it) => `<div class="row link" data-go="#/items/${it.id}">
        <div class="grow"><div class="t">${esc(it.name)}</div><div class="s">الحد ${it.minQty} ${esc(it.unit || '')}</div></div>
        <div class="amount ${it.qty <= 0 ? 'amount-neg' : ''}">${it.qty}</div>
      </div>`).join('')}
    </div>` : ''}

    ${recent.length ? `<div class="card">
      <div class="card-h"><h2>آخر الحركة</h2></div>
      ${recent.map((inv) => {
        const kind = inv.kind;
        return `<div class="row link" data-go="#/${kind === 'sale' ? 'sales' : 'purchases'}/${inv.id}">
          <div class="grow">
            <div class="t">${esc(nameOf(inv))}</div>
            <div class="s">${kind === 'sale' ? 'بيع' : 'شراء'} · فاتورة ${esc(inv.no || '')} · ${fmtDate(inv.date)}</div>
          </div>
          <div class="amount">${money(invoiceTotalField(inv, kind))}</div>
        </div>`;
      }).join('')}
    </div>` : `<div class="card">${emptyState('📦', 'لسه مفيش حركة', 'ابدأ باستلام فاتورة من موزع، أو سجّل أصنافك الأول.', `<div class="btn-row" style="justify-content:center"><button class="btn primary" data-go="#/purchases/new">استلام فاتورة</button><button class="btn" data-go="#/items/new">إضافة صنف</button></div>`)}</div>`}

    <div class="muted" style="text-align:center; margin-top:6px">قيمة المخزون بالتكلفة: ${money(s.stockValue)} ج.م · ${store.items.length} صنف</div>
  `;

  root.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => go(b.dataset.go); });
}
