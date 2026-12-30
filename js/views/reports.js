import { esc, money, fmtDate, todayISO, download, withUnit } from '../util.js';
import {
  receivables, payables, cashBalance, capitalTotal, expenseBreakdown, stockValue, damagedValue,
  customerReport, returnTotal, saleTotal, receiptTotal, countStats,
} from '../logic.js';
import { setTopbar, sectionTitle, toast, badge } from '../ui.js';
import { exportJSON } from '../db.js';

export function render(root, ctx) {
  const { store, go, commit } = ctx;
  const rec = receivables(store);
  const pay = payables(store);
  const cash = cashBalance(store);
  const capital = capitalTotal(store);
  const exp = expenseBreakdown(store);
  const salesTotal = store.sales.reduce((s, x) => s + saleTotal(x, store), 0);
  const returnsTotal = store.returns.reduce((s, r) => s + returnTotal(r, store), 0);
  const purchTotal = store.receipts.reduce((s, r) => s + receiptTotal(r), 0);

  setTopbar({ title: 'التقارير', sub: 'الأرقام والحسابات' });

  root.innerHTML = `
    <div class="card">
      <div class="card-h"><h2>نسخة احتياطية</h2><span class="muted">${store.settings.lastBackup ? fmtDate(String(store.settings.lastBackup).slice(0, 10)) : 'لسه'}</span></div>
      <p class="muted" style="margin:0 0 10px">ملف واحد فيه كل البيانات: الأصناف، الفواتير، المرتجعات، الدفعات، الخزنة، الجرد.</p>
      <button class="btn primary block" id="backup">تنزيل نسخة احتياطية</button>
    </div>

    <div class="kpis">
      <div class="kpi accent"><div class="lab">رأس المال</div><div class="val">${money(capital)}</div></div>
      <div class="kpi"><div class="lab">المبيعات</div><div class="val">${money(salesTotal)}</div></div>
      <div class="kpi red"><div class="lab">المرتجعات</div><div class="val">${money(returnsTotal)}</div></div>
      <div class="kpi"><div class="lab">المشتريات</div><div class="val">${money(purchTotal)}</div></div>
      <div class="kpi green"><div class="lab">الخزنة</div><div class="val">${money(cash.expected)}</div></div>
      <div class="kpi"><div class="lab">قيمة المخزون</div><div class="val">${money(stockValue(store))}</div></div>
      <div class="kpi red"><div class="lab">التالف/المنتهي</div><div class="val">${money(damagedValue(store))}</div></div>
      <div class="kpi green"><div class="lab">مستحق ليّ (التجار)</div><div class="val">${money(rec.total)}</div></div>
      <div class="kpi red"><div class="lab">مستحق عليّا (الموزعين)</div><div class="val">${money(pay.total)}</div></div>
    </div>

    ${sectionTitle('المصاريف بالتصنيف')}
    <div class="card tight">
      ${exp.length ? exp.map((e) => `<div class="row"><div class="grow"><div class="t">${esc(e.cat)}</div></div><div class="amount amount-neg">${money(e.amount)}</div></div>`).join('')
        : '<div class="muted" style="padding:8px 2px">مفيش مصاريف مسجلة.</div>'}
      ${exp.length ? `<div class="row" style="border:0"><div class="grow"><b>الإجمالي</b></div><div class="amount"><b>${money(exp.reduce((s, e) => s + e.amount, 0))}</b></div></div>` : ''}
    </div>

    ${sectionTitle('تقارير التجار')}
    <div class="card tight">
      ${store.customers.length ? store.customers.map((c) => {
        const rep = customerReport(store, c.id);
        return `<div class="row link" data-go="#/customers/${c.id}" style="align-items:flex-start">
          <div class="grow">
            <div class="t">${esc(c.name)}</div>
            <div class="s" style="white-space:normal">
              ${rep.sales.length} فاتورة · ${rep.ordersPerMonth} أوردر/شهر${rep.avgGap !== null ? ' · كل ~' + rep.avgGap + ' يوم' : ''}
              <br>آخر أوردر: ${rep.lastOrder ? fmtDate(rep.lastOrder.date) : '—'} · آخر سداد: ${rep.lastPayment ? fmtDate(rep.lastPayment.date) : '—'}
              <br>مرتجعات: ${rep.returns.length}${rep.expiryReturns.length ? ` (منها ${rep.expiryReturns.length} انتهاء صلاحية)` : ''}
            </div>
          </div>
        </div>`;
      }).join('') : '<div class="muted" style="padding:8px 2px">مفيش تجار.</div>'}
    </div>

    ${sectionTitle('الجرد')}
    <div class="card tight">
      ${store.stockCounts.length ? store.stockCounts.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6).map((c) => {
        const st = countStats(c);
        return `<div class="row link" data-go="#/count/${c.id}">
          <div class="grow"><div class="t">جرد ${fmtDate(c.date)}</div><div class="s">${st.diffCount} صنف فيه فرق</div></div>
          <div class="amount ${st.net < 0 ? 'amount-neg' : 'amount-pos'}">${money(st.net)}</div>
        </div>`;
      }).join('') : '<div class="muted" style="padding:8px 2px">مفيش جرد محفوظ.</div>'}
    </div>

    <div class="btn-row" style="margin-bottom:14px">
      <button class="btn" style="flex:1" data-go="#/expiry">تواريخ الصلاحية</button>
      <button class="btn" style="flex:1" data-go="#/live">الجرد اللحظي</button>
    </div>`;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelector('#backup').onclick = () => {
    store.settings.lastBackup = new Date().toISOString();
    commit();
    download(`alalamia-backup-${todayISO()}.json`, exportJSON());
    toast('النسخة اتنزّلت');
    render(root, ctx);
  };
}
