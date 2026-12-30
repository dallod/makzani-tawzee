import { esc, money, fmtDate, withUnit } from '../util.js';
import { summary, receivables, payables, receiptTotal, saleTotal, deficitReport } from '../logic.js';
import { ICON, emptyState, badge, setTopbar } from '../ui.js';

export function render(root, ctx) {
  const { store, go } = ctx;
  const s = summary(store);
  const rec = receivables(store);
  const pay = payables(store);
  const rep = deficitReport(store);

  setTopbar({
    title: store.settings.businessName || 'اختبار العالمية',
    sub: 'مخزن توزيع — مخزون وحسابات',
    actions: [{ act: 'set', label: '⚙', onClick: () => go('#/settings') }],
  });

  const overdue = [];
  rec.rows.forEach((r) => { if (r.aging.d60 + r.aging.d90 > 0) overdue.push({ party: r.party, amount: r.aging.d60 + r.aging.d90, kind: 'customer' }); });
  pay.rows.forEach((r) => { if (r.aging.d60 + r.aging.d90 > 0) overdue.push({ party: r.party, amount: r.aging.d60 + r.aging.d90, kind: 'supplier' }); });

  const recent = [
    ...store.sales.map((x) => ({ doc: x, kind: 'sale' })),
    ...store.receipts.map((x) => ({ doc: x, kind: 'receipt' })),
  ].sort((a, b) => String(b.doc.createdAt || b.doc.date).localeCompare(String(a.doc.createdAt || a.doc.date))).slice(0, 5);

  const nameOf = (kind, doc) => {
    if (kind === 'sale') { const c = store.customers.find((x) => x.id === doc.customerId); return c ? c.name : 'محل محذوف'; }
    const sup = store.suppliers.find((x) => x.id === doc.supplierId);
    return sup ? sup.name : 'موزع محذوف';
  };
  const totalOf = (kind, doc) => (kind === 'sale' ? saleTotal(doc, store) : receiptTotal(doc));

  const low = s.lowStock.slice(0, 4);
  const lastB = store.settings.lastBackup;
  const daysB = lastB ? Math.floor((Date.now() - new Date(lastB).getTime()) / 86400000) : null;
  const needBackup = daysB === null || daysB >= 7;

  root.innerHTML = `
    <div class="kpis">
      <div class="kpi accent"><div class="lab">مبيعات النهاردة</div><div class="val">${money(s.salesToday)} <small>ج.م</small></div></div>
      <div class="kpi ${s.cashExpected < 0 ? 'red' : ''}"><div class="lab">الخزنة (المفروض)</div><div class="val">${money(s.cashExpected)} <small>ج.م</small></div></div>
      <div class="kpi green"><div class="lab">مستحق ليّ (التجار)</div><div class="val">${money(s.receivables)} <small>ج.م</small></div></div>
      <div class="kpi red"><div class="lab">مستحق عليّا (موزعين)</div><div class="val">${money(s.payables)} <small>ج.م</small></div></div>
    </div>

    ${(rep.cash.value !== null && rep.cash.value !== 0) || rep.stock.value !== 0 ? `<div class="notice bad">${ICON.alert}<div>
      ${rep.cash.value ? `عجز خزنة <b>${money(rep.cash.value)}</b>. ` : ''}${rep.stock.value ? `عجز مخزون <b>${money(rep.stock.value)}</b>. ` : ''}
      <a href="#/accounts">التفاصيل</a></div></div>` : ''}

    <div class="fab-row">
      <button class="fab" data-go="#/receipts/new"><span class="ic">${ICON.invoice}</span><b>استلام فاتورة</b><span>من موزع</span></button>
      <button class="fab" data-go="#/sales/new"><span class="ic">${ICON.box}</span><b>فاتورة بيع</b><span>لمحل أو سوبر ماركت</span></button>
      <button class="fab" data-go="#/returns/new"><span class="ic">${ICON.count}</span><b>مرتجع</b><span>عادي أو صلاحية</span></button>
      <button class="fab" data-go="#/customers"><span class="ic">${ICON.wallet}</span><b>التجار</b><span>حساب كل تاجر</span></button>
    </div>

    ${needBackup ? `<div class="notice">${ICON.alert}<div>${daysB === null ? 'ما عملتش نسخة احتياطية لسه.' : `آخر نسخة من ${daysB} يوم.`} بياناتك على المتصفح ده بس — <a href="#/settings">اعمل نسخة</a>.</div></div>` : ''}
    ${s.draftCounts ? `<div class="notice">${ICON.alert}<div>عندك جرد لسه متمش اعتماده. <a href="#/count">افتحه</a>.</div></div>` : ''}

    ${overdue.length ? `<div class="card">
      <div class="card-h"><h2>فلوس متأخرة</h2><span class="muted">أكتر من ٦٠ يوم</span></div>
      ${overdue.slice(0, 4).map((o) => `<div class="row link" data-go="${o.kind === 'customer' ? '#/customers/' : '#/parties/supplier/'}${o.party.id}">
        <div class="grow"><div class="t">${esc(o.party.name)}</div><div class="s">${o.kind === 'supplier' ? 'عليّا للموزع' : 'عند المحل'}</div></div>
        <div class="amount amount-neg">${money(o.amount)}</div>
      </div>`).join('')}
    </div>` : ''}

    ${low.length ? `<div class="card">
      <div class="card-h"><h2>أصناف تحت الحد</h2><a class="muted" href="#/products">الكل</a></div>
      ${low.map((p) => `<div class="row link" data-go="#/products/${p.id}">
        <div class="grow"><div class="t">${esc(p.name)}</div><div class="s">الحد ${esc(withUnit(p.minQty, p.baseUnit))}</div></div>
        <div class="amount ${p.qty <= 0 ? 'amount-neg' : ''}">${p.qty}</div>
      </div>`).join('')}
    </div>` : ''}

    ${recent.length ? `<div class="card">
      <div class="card-h"><h2>آخر الحركة</h2></div>
      ${recent.map(({ doc, kind }) => `<div class="row link" data-go="#/${kind === 'sale' ? 'sales' : 'receipts'}/${doc.id}">
        <div class="grow"><div class="t">${esc(nameOf(kind, doc))}</div>
        <div class="s">${kind === 'sale' ? 'بيع' : 'استلام'} · ${esc(kind === 'sale' ? doc.no : (doc.invoiceNo || doc.no) || '')} · ${fmtDate(doc.date)}</div></div>
        <div class="amount">${money(totalOf(kind, doc))}</div>
      </div>`).join('')}
    </div>` : `<div class="card">${emptyState('📦', 'لسه مفيش حركة', 'ابدأ باستلام فاتورة من موزع، أو سجّل أصنافك الأول.', `<div class="btn-row" style="justify-content:center"><button class="btn primary" data-go="#/receipts/new">استلام فاتورة</button><button class="btn" data-go="#/products/new">إضافة صنف</button></div>`)}</div>`}

    <div class="muted" style="text-align:center; margin-top:6px">قيمة المخزون بالتكلفة: ${money(s.stockValue)} ج.م · ${s.products} صنف</div>`;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
}
