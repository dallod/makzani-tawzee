import { esc, money, fmtDate, round2 } from '../util.js';
import { receivables, payables, cashBalance, deficitReport, reviewFindings, expenseBreakdown, capitalTotal, returnTotal } from '../logic.js';
import { setTopbar, badge, sectionTitle, ICON } from '../ui.js';

export function render(root, ctx) {
  const { store, go } = ctx;
  const rec = receivables(store);
  const pay = payables(store);
  const cash = cashBalance(store);
  const rep = deficitReport(store);
  const findings = reviewFindings(store);
  const exp = expenseBreakdown(store);
  const capital = capitalTotal(store);
  let filterCustomer = '';
  const returnsTotal = store.returns.reduce((s, r) => s + returnTotal(r, store), 0);

  setTopbar({ title: 'الحسابات', sub: 'العجز والمراجعة', actions: [{ act: 'cash', label: 'الخزنة', onClick: () => go('#/cash') }] });

  const cashVal = rep.cash.value;
  const stockVal = rep.stock.value;

  root.innerHTML = `
    <div class="kpis">
      <div class="kpi ${cashVal === null ? '' : (cashVal < 0 ? 'red' : 'green')}">
        <div class="lab">عجز الخزنة</div>
        <div class="val">${cashVal === null ? '—' : money(cashVal)}</div>
        <div class="tag">${rep.cash.at ? 'آخر جرد ' + fmtDate(rep.cash.at) : 'لسه مفيش جرد خزنة'}</div>
      </div>
      <div class="kpi ${stockVal < 0 ? 'red' : ''}">
        <div class="lab">عجز المخزون</div>
        <div class="val">${money(stockVal)}</div>
        <div class="tag">${rep.stock.at ? 'آخر جرد ' + fmtDate(rep.stock.at) : 'لسه مفيش جرد'}</div>
      </div>
      <div class="kpi green"><div class="lab">مستحق ليّ (التجار)</div><div class="val">${money(rec.total)}</div>
        ${rec.credits > 0 ? `<div class="tag">منها ${money(rec.credits)} أرصدة دائنة لتجار</div>` : ''}</div>
      <div class="kpi red"><div class="lab">مستحق عليّا (موزعين)</div><div class="val">${money(pay.total)}</div></div>
    </div>

    <div class="card">
      <div class="card-h"><h2>الخزنة</h2><a class="muted" href="#/cash">التفاصيل</a></div>
      <div class="row" style="border:0"><div class="grow s">داخل</div><div class="amount amount-pos">${money(cash.inn)}</div></div>
      <div class="row" style="border:0"><div class="grow s">خارج</div><div class="amount amount-neg">${money(cash.out)}</div></div>
      <div class="row" style="border:0"><div class="grow"><b>المفروض في الخزنة</b></div><div class="amount" style="font-size:17px">${money(cash.expected)}</div></div>
    </div>

    <div class="card">
      <div class="card-h"><h2>مراجعة المستندات والحسابات</h2><span class="muted">${findings.length}</span></div>
      ${findings.length ? findings.slice(0, 12).map((f) => `<div class="row" style="align-items:flex-start">
        <div class="grow">
          <div class="t">${esc(f.title)}</div>
          <div class="s" style="white-space:normal">${esc(f.detail)}</div>
          ${f.refs && f.refs.length ? `<div class="btn-row" style="margin-top:6px">${f.refs.map((r) => `<button class="btn sm" data-ref="${r.type}:${r.id}">${esc(r.label)}</button>`).join('')}</div>` : ''}
        </div>
        <div class="amount amount-neg">${money(f.amount)}</div>
      </div>`).join('') : `<div class="notice ok">${ICON.check}<div>مفيش حاجة مريبة: مفيش فروق إجماليات، ولا مستندات مكررة، ولا بيع بأكتر من المتاح.</div></div>`}
    </div>

    <div class="card">
      <div class="card-h"><h2>رأس المال والمصاريف</h2><a class="muted" href="#/reports">التقارير</a></div>
      <div class="row" style="border:0"><div class="grow s">رأس المال الأساسي</div><div class="amount amount-pos">${money(capital)}</div></div>
      ${exp.map((e) => `<div class="row" style="border:0"><div class="grow s">${esc(e.cat)}</div><div class="amount amount-neg">${money(e.amount)}</div></div>`).join('')}
      ${exp.length ? `<div class="row" style="border:0"><div class="grow"><b>إجمالي المصاريف</b></div><div class="amount"><b>${money(exp.reduce((s, e) => s + e.amount, 0))}</b></div></div>` : ''}
      <div class="row" style="border:0"><div class="grow s">إجمالي المرتجعات</div><div class="amount">${money(returnsTotal)}</div></div>
    </div>

    <div class="btn-row" style="margin-bottom:12px">
      <button class="btn" style="flex:1" data-go="#/customers">التجار</button>
      <button class="btn" style="flex:1" data-go="#/returns">المرتجعات</button>
    </div>
    <div class="btn-row" style="margin-bottom:12px">
      <button class="btn" style="flex:1" data-go="#/parties?type=supplier">الموزعين</button>
      <button class="btn" style="flex:1" data-go="#/cash">الخزنة</button>
    </div>

    ${sectionTitle('مستحقات التجار')}
    <div class="field" style="margin-bottom:8px">
      <select id="fcust"><option value="">كل التجار</option>${store.customers.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
    </div>
    <div class="card tight">
      ${rec.rows.length ? rec.rows.map((r) => `<div class="row link" data-cid="${r.party.id}" data-go="#/customers/${r.party.id}">
        <div class="grow"><div class="t">${esc(r.party.name)}</div><div class="s">${r.aging.d60 + r.aging.d90 > 0 ? '<span style="color:#b3261e">فيه متأخر أكتر من ٦٠ يوم</span>' : 'مستحق حديث'}</div></div>
        <div class="amount">${money(r.balance)}</div>
      </div>`).join('') : '<div class="muted" style="padding:8px 2px">مفيش مستحقات.</div>'}
    </div>

    ${sectionTitle('مستحقات الموزعين')}
    <div class="card tight">
      ${pay.rows.length ? pay.rows.map((r) => `<div class="row link" data-go="#/parties/supplier/${r.party.id}">
        <div class="grow"><div class="t">${esc(r.party.name)}</div><div class="s">${r.aging.d60 + r.aging.d90 > 0 ? '<span style="color:#b3261e">فاتورة متأخرة</span>' : 'مستحق حديث'}</div></div>
        <div class="amount">${money(r.balance)}</div>
      </div>`).join('') : '<div class="muted" style="padding:8px 2px">مفيش مستحقات.</div>'}
    </div>`;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  const fcust = root.querySelector('#fcust');
  if (fcust) fcust.onchange = () => {
    const v = fcust.value;
    root.querySelectorAll('[data-cid]').forEach((r) => { r.style.display = (!v || r.dataset.cid === v) ? '' : 'none'; });
  };
  root.querySelectorAll('[data-ref]').forEach((b) => {
    b.onclick = () => {
      const [type, id] = b.dataset.ref.split(':');
      if (type === 'receipt') go('#/receipts/' + id);
      else if (type === 'sale') go('#/sales/' + id);
      else if (type === 'customer') go('#/customers/' + id);
      else if (type === 'supplier') go('#/parties/supplier/' + id);
    };
  });
}
