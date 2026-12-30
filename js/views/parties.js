import { esc, money, fmtDate, todayISO, num } from '../util.js';
import { partyLedger, partyById, recomputeStock } from '../logic.js';
import { setTopbar, emptyState, openSheet, closeSheet, confirmDialog, toast, badge, sectionTitle, ICON } from '../ui.js';

export function list(root, ctx, params) {
  const { store, go } = ctx;
  let tab = params.get('type') === 'supplier' ? 'supplier' : 'customer';
  setTopbar({ title: 'المحلات والموزعين', actions: [{ act: 'add', label: '+ جديد', onClick: () => go(`#/parties/new?type=${tab}`) }] });

  const paint = () => {
    const arr = tab === 'customer' ? store.customers : store.suppliers;
    const rows = arr.map((p) => ({ p, l: partyLedger(store, tab, p.id) }));
    rows.sort((a, b) => Math.abs(b.l.balance) - Math.abs(a.l.balance));
    root.innerHTML = `
      <div class="seg">
        <button data-tab="customer" class="${tab === 'customer' ? 'on' : ''}">المحلات (${store.customers.length})</button>
        <button data-tab="supplier" class="${tab === 'supplier' ? 'on' : ''}">الموزعين (${store.suppliers.length})</button>
      </div>
      ${rows.length ? `<div class="card tight">${rows.map(({ p, l }) => {
        const bal = tab === 'customer' ? l.balance : -l.balance;
        const txt = tab === 'customer'
          ? (bal > 0 ? `مستحق عليّه ${money(bal)}` : (bal < 0 ? `دفع زيادة ${money(-bal)}` : 'الحساب مقفول'))
          : (bal > 0 ? `مستحق ليّ ${money(bal)}` : (bal < 0 ? `دفعت زيادة ${money(-bal)}` : 'الحساب مقفول'));
        return `<div class="row link" data-go="#/parties/${tab}/${p.id}">
          <div class="grow">
            <div class="t">${esc(p.name)}</div>
            <div class="s">${esc(p.phone || '')}${p.area ? ' · ' + esc(p.area) : ''}</div>
          </div>
          <div style="text-align:left"><div class="amount ${bal > 0 ? (tab === 'customer' ? 'amount-neg' : 'amount-pos') : ''}">${money(Math.abs(bal))}</div><div class="tag">${esc(txt)}</div></div>
        </div>`;
      }).join('')}</div>` : `<div class="card">${emptyState(tab === 'customer' ? '🏪' : '🚚', tab === 'customer' ? 'لسه مفيش محلات' : 'لسه مفيش موزعين', tab === 'customer' ? 'ضيف المحلات اللي بتوزع لها عشان تعرف كل محل عليه كام.' : 'ضيف الموزعين اللي بتستلم منهم فواتير.', `<button class="btn primary" data-go="#/parties/new?type=${tab}">إضافة ${tab === 'customer' ? 'محل' : 'موزع'}</button>`)}</div>`}
    `;
    root.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab; setTopbar({ title: 'المحلات والموزعين', actions: [{ act: 'add', label: '+ جديد', onClick: () => go(`#/parties/new?type=${tab}`) }] }); paint(); }));
    root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  };
  paint();
}

export function form(root, ctx, id, params) {
  const { store, go, commit } = ctx;
  const type = params.get('type') === 'supplier' ? 'supplier' : 'customer';
  const arr = type === 'customer' ? store.customers : store.suppliers;
  const p = id ? arr.find((x) => x.id === id) : null;
  const label = type === 'customer' ? 'محل' : 'موزع';
  setTopbar({ title: (p ? 'تعديل ' : label + ' جديد'), back: true, onBack: () => go(`#/parties?type=${type}`) });

  root.innerHTML = `
    <div class="card">
      <div class="field"><label>الاسم</label><input id="name" value="${esc(p ? p.name : '')}" placeholder="${type === 'customer' ? 'سوبر ماركت الحرية' : 'شركة النور للتوزيع'}"></div>
      <div class="grid2">
        <div class="field"><label>التليفون</label><input id="phone" type="tel" value="${esc(p ? p.phone || '' : '')}"></div>
        ${type === 'customer' ? `<div class="field"><label>المنطقة</label><input id="area" value="${esc(p ? p.area || '' : '')}"></div>` : '<div></div>'}
      </div>
      <div class="field"><label>رصيد افتتاحي (${type === 'customer' ? 'عليه' : 'ليه'} عندك)</label><input id="opening" type="number" step="0.01" inputmode="decimal" value="${p ? p.opening : 0}">
        <div class="hint">مديونية قديمة قبل ما تبدأ تستخدم التطبيق. سيبها 0 لو مفيش.</div>
      </div>
      <div class="field"><label>ملاحظات</label><textarea id="notes" rows="2">${esc(p ? p.notes || '' : '')}</textarea></div>
      <div class="btn-row">
        <button class="btn primary" style="flex:1" id="save">${p ? 'حفظ' : 'إضافة'}</button>
        ${p ? '<button class="btn danger" id="del">حذف</button>' : ''}
      </div>
    </div>`;

  root.querySelector('#save').onclick = () => {
    const name = root.querySelector('#name').value.trim();
    if (!name) { toast('اكتب الاسم', 'bad'); return; }
    const data = {
      name,
      phone: root.querySelector('#phone').value.trim(),
      area: root.querySelector('#area') ? root.querySelector('#area').value.trim() : '',
      opening: num(root.querySelector('#opening').value),
      notes: root.querySelector('#notes').value.trim(),
    };
    if (p) Object.assign(p, data);
    else arr.push(Object.assign({ id: (type === 'customer' ? 'cus_' : 'sup_') + Date.now().toString(36) }, data));
    commit();
    toast('اتحفظ');
    go(`#/parties?type=${type}`);
  };

  if (p) {
    root.querySelector('#del').onclick = async () => {
      const used = type === 'customer'
        ? store.sales.some((s) => s.customerId === p.id) || store.payments.some((x) => x.partyType === 'customer' && x.partyId === p.id)
        : store.purchases.some((s) => s.supplierId === p.id) || store.payments.some((x) => x.partyType === 'supplier' && x.partyId === p.id);
      if (used) { toast('عليه حركة مسجلة — مش هينفع يتحذف', 'bad'); return; }
      if (await confirmDialog(`تحذف ${label} ${p.name}؟`, { okLabel: 'حذف', danger: true })) {
        if (type === 'customer') store.customers = store.customers.filter((x) => x.id !== p.id);
        else store.suppliers = store.suppliers.filter((x) => x.id !== p.id);
        commit(); go(`#/parties?type=${type}`);
      }
    };
  }
}

export function detail(root, ctx, type, id) {
  const { store, go, commit } = ctx;
  const p = partyById(store, type, id);
  if (!p) { go('#/parties'); return; }
  const l = partyLedger(store, type, id);
  const isCustomer = type === 'customer';
  const bal = isCustomer ? l.balance : -l.balance;

  setTopbar({
    title: p.name,
    sub: isCustomer ? 'محل' : 'موزع',
    back: true,
    onBack: () => go(`#/parties?type=${type}`),
    actions: [
      { act: 'edit', label: 'تعديل', onClick: () => go(`#/parties/${type}/${id}/edit`) },
      { act: 'pay', label: isCustomer ? '+ تحصيل' : '+ سداد', cls: 'primary', onClick: () => addPayment() },
    ],
  });

  root.innerHTML = `
    <div class="kpis" style="grid-template-columns:1fr 1fr">
      <div class="kpi ${bal > 0 ? (isCustomer ? 'red' : 'green') : 'green'}">
        <div class="lab">${isCustomer ? 'مستحق عليّه' : 'مستحق ليّ'}</div>
        <div class="val">${money(Math.abs(bal))} <small>ج.م</small></div>
      </div>
      <div class="kpi"><div class="lab">إجمالي ${isCustomer ? 'التحصيل' : 'المدفوع'}</div><div class="val">${money(l.paidTotal)}</div></div>
    </div>

    <div class="card">
      <div class="card-h"><h2>الفواتير</h2><span class="muted">${l.invoices.length} فاتورة</span></div>
      ${l.invoices.length ? l.invoices.slice().reverse().map((inv) => `
        <div class="row link" data-go="#/${isCustomer ? 'sales' : 'purchases'}/${inv.id}">
          <div class="grow">
            <div class="t">فاتورة ${esc(inv.no || '—')}</div>
            <div class="s">${fmtDate(inv.date)} · ${inv.remaining > 0 ? 'متبقي ' + money(inv.remaining) : 'مسددة'}</div>
          </div>
          <div class="amount">${money(inv.total)}</div>
        </div>`).join('') : '<div class="muted">مفيش فواتير لسه</div>'}
    </div>

    <div class="card">
      <div class="card-h"><h2>${isCustomer ? 'التحصيلات' : 'المدفوعات'}</h2><button class="btn sm" id="addpay">إضافة</button></div>
      ${l.payments.length ? l.payments.slice().reverse().map((pay) => `
        <div class="row">
          <div class="grow"><div class="t">${money(pay.amount)} ج.م</div><div class="s">${fmtDate(pay.date)} · ${pay.method === 'cash' ? 'نقدي' : pay.method === 'bank' ? 'تحويل' : 'محفظة'}${pay.note ? ' · ' + esc(pay.note) : ''}</div></div>
          <button class="btn sm" data-delpay="${pay.id}">حذف</button>
        </div>`).join('') : '<div class="muted">مفيش حركة دفع</div>'}
    </div>

    <button class="btn block" id="print">كشف حساب</button>
  `;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelector('#addpay').onclick = addPayment;
  root.querySelector('#print').onclick = () => printStatement(store, type, p, l);
  root.querySelectorAll('[data-delpay]').forEach((b) => {
    b.onclick = async () => {
      if (!(await confirmDialog('تحذف حركة الدفع دي؟', { okLabel: 'حذف', danger: true }))) return;
      store.payments = store.payments.filter((x) => x.id !== b.dataset.delpay);
      commit(); detail(root, ctx, type, id);
    };
  });

  function addPayment() {
    const sheet = openSheet(`
      <h2>${isCustomer ? 'تحصيل من ' : 'سداد لـ'} ${esc(p.name)}</h2>
      <div class="field"><label>المبلغ</label><input id="amt" type="number" inputmode="decimal" step="0.01" placeholder="0.00"></div>
      <div class="grid2">
        <div class="field"><label>التاريخ</label><input id="date" type="date" value="${todayISO()}"></div>
        <div class="field"><label>الطريقة</label><select id="method"><option value="cash">نقدي</option><option value="bank">تحويل بنكي</option><option value="wallet">محفظة إلكترونية</option></select></div>
      </div>
      <div class="field"><label>ملاحظة</label><input id="note" placeholder="اختياري"></div>
      <button class="btn primary block" id="ok">تسجيل</button>`);
    sheet.querySelector('#ok').onclick = () => {
      const amount = num(sheet.querySelector('#amt').value);
      if (amount <= 0) { toast('اكتب مبلغ صحيح', 'bad'); return; }
      store.payments.push({
        id: 'pay_' + Date.now().toString(36),
        date: sheet.querySelector('#date').value || todayISO(),
        partyType: type, partyId: p.id, amount,
        method: sheet.querySelector('#method').value,
        note: sheet.querySelector('#note').value.trim(),
        createdAt: new Date().toISOString(),
      });
      commit(); closeSheet();
      toast('اتسجل');
      detail(root, ctx, type, id);
    };
  }
}

function printStatement(store, type, p, l) {
  const isCustomer = type === 'customer';
  const rows = [];
  rows.push(`<tr><td>—</td><td>رصيد افتتاحي</td><td>${l.opening ? money(l.opening) : '0.00'}</td><td>${money(l.opening)}</td></tr>`);
  const events = [
    ...l.invoices.map((i) => ({ date: i.date, t: 'فاتورة ' + (i.no || ''), debit: i.total, credit: 0 })),
    ...l.payments.map((x) => ({ date: x.date, t: (isCustomer ? 'تحصيل' : 'سداد') + (x.note ? ' — ' + x.note : ''), debit: 0, credit: Number(x.amount) || 0 })),
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let run = Number(l.opening) || 0;
  events.forEach((e) => { run += e.debit - e.credit; rows.push(`<tr><td>${fmtDate(e.date)}</td><td>${esc(e.t)}</td><td>${e.debit ? money(e.debit) : ''}</td><td>${e.credit ? money(e.credit) : ''}</td><td>${money(run)}</td></tr>`); });
  const w = window.open('', '_blank');
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>كشف حساب — ${esc(p.name)}</title>
    <style>body{font-family:"Noto Naskh Arabic",Tahoma,Arial,sans-serif;padding:24px;color:#111}
    h1{font-size:20px;margin:0 0 4px} .m{color:#555;font-size:13px;margin-bottom:16px}
    table{width:100%;border-collapse:collapse;font-size:13px} th,td{border:1px solid #999;padding:6px 8px;text-align:center}
    th{background:#eee} .tot{margin-top:14px;font-size:15px;font-weight:700}</style></head><body>
    <h1>كشف حساب — ${esc(p.name)}</h1>
    <div class="m">${isCustomer ? 'محل' : 'موزع'} ${p.phone ? ' · ' + esc(p.phone) : ''} · بتاريخ ${fmtDate(todayISO())}</div>
    <table><thead><tr><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <div class="tot">${isCustomer ? 'المستحق على المحل' : 'المستحق للموزع'}: ${money(Math.abs(isCustomer ? l.balance : -l.balance))} ج.م</div>
    </body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 400);
}
