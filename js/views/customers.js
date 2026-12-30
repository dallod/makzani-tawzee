import { esc, money, fmtDate, todayISO, num } from '../util.js';
import { partyLedger, partyById, saleTotal, returnTotal, customerReport } from '../logic.js';
import { setTopbar, emptyState, openSheet, closeSheet, confirmDialog, toast, badge, ICON } from '../ui.js';
import { recordPayment, deletePayment } from '../db.js';

export function list(root, ctx) {
  const { store, go } = ctx;
  const rows = store.customers.map((c) => ({ c, l: partyLedger(store, 'customer', c.id), rep: customerReport(store, c.id) }));
  rows.sort((a, b) => b.l.balance - a.l.balance);
  const total = rows.reduce((s, r) => s + Math.max(0, r.l.balance), 0);

  setTopbar({
    title: 'التجار',
    sub: `${store.customers.length} تاجر · مستحق ${money(total)} ج.م`,
    actions: [{ act: 'add', label: '+ تاجر', onClick: () => go('#/customers/new') }],
  });

  root.innerHTML = `
    <div class="field" style="margin-bottom:10px"><input id="q" type="search" placeholder="دوّر باسم التاجر…" autocomplete="off"></div>
    <div id="list"></div>`;

  const paint = (term = '') => {
    const t = term.trim().toLowerCase();
    const list = rows.filter((r) => !t || r.c.name.toLowerCase().includes(t) || String(r.c.phone || '').includes(t));
    const host = root.querySelector('#list');
    if (!list.length) {
      host.innerHTML = `<div class="card">${emptyState('🏪', t ? 'مفيش نتائج' : 'لسه مفيش تجار', t ? 'جرّب كلمة تانية.' : 'ضيف التجار اللي بتوزع لهم، وكل واحد له حساب لوحده.', `<button class="btn primary" data-go="#/customers/new">إضافة تاجر</button>`)}</div>`;
      host.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
      return;
    }
    host.innerHTML = `<div class="card tight">${list.map(({ c, l, rep }) => {
      const bal = l.balance;
      return `<div class="row link" data-go="#/customers/${c.id}">
        <div class="grow">
          <div class="t">${esc(c.name)}</div>
          <div class="s">${esc(c.phone || '')}${c.area ? ' · ' + esc(c.area) : ''} · ${rep.sales.length} فاتورة${rep.returns.length ? ' · ' + rep.returns.length + ' مرتجع' : ''}</div>
        </div>
        <div style="text-align:left">
          <div class="amount ${bal > 0 ? 'amount-neg' : 'amount-pos'}">${money(Math.abs(bal))}</div>
          <div class="tag">${bal > 0 ? 'عليه' : (bal < 0 ? 'ليه' : 'مقفول')}</div>
        </div>
      </div>`;
    }).join('')}</div>`;
    host.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  };
  root.querySelector('#q').addEventListener('input', (e) => paint(e.target.value));
  paint();
}

export function form(root, ctx, id) {
  const { store, go, commit } = ctx;
  const c = id ? store.customers.find((x) => x.id === id) : null;
  setTopbar({ title: c ? 'تعديل تاجر' : 'تاجر جديد', back: true, onBack: () => go('#/customers') });

  root.innerHTML = `
    <div class="card">
      <div class="field"><label>اسم التاجر / المحل</label><input id="name" value="${esc(c ? c.name : '')}" placeholder="سوبر ماركت الحرية"></div>
      <div class="grid2">
        <div class="field"><label>التليفون</label><input id="phone" type="tel" value="${esc(c ? c.phone || '' : '')}"></div>
        <div class="field"><label>المنطقة</label><input id="area" value="${esc(c ? c.area || '' : '')}"></div>
      </div>
      <div class="field"><label>رصيد افتتاحي (عليه)</label><input id="opening" type="number" step="0.01" inputmode="decimal" value="${c ? c.opening : 0}">
        <div class="hint">مديونية قديمة قبل التطبيق.</div>
      </div>
      <div class="btn-row"><button class="btn primary" style="flex:1" id="save">${c ? 'حفظ' : 'إضافة'}</button></div>
    </div>`;

  root.querySelector('#save').onclick = () => {
    const name = root.querySelector('#name').value.trim();
    if (!name) { toast('اكتب الاسم', 'bad'); return; }
    const data = { name, phone: root.querySelector('#phone').value.trim(), area: root.querySelector('#area').value.trim(), opening: num(root.querySelector('#opening').value) };
    if (c) Object.assign(c, data);
    else store.customers.push(Object.assign({ id: 'cus_' + Date.now().toString(36) }, data));
    commit(); toast('اتحفظ'); go('#/customers');
  };
}

export function account(root, ctx, id) {
  const { store, go, commit } = ctx;
  const c = partyById(store, 'customer', id);
  if (!c) { go('#/customers'); return; }
  const l = partyLedger(store, 'customer', id);
  const rep = customerReport(store, id);
  let tab = 'invoices';

  setTopbar({
    title: c.name,
    sub: 'حساب تاجر',
    back: true,
    onBack: () => go('#/customers'),
    actions: [
      { act: 'edit', label: 'تعديل', onClick: () => go('#/customers/' + id + '/edit') },
      { act: 'pay', label: '+ تحصيل', onClick: addPayment },
    ],
  });

  const paint = () => {
    root.innerHTML = `
      <div class="kpis">
        <div class="kpi ${l.balance > 0 ? 'red' : 'green'}"><div class="lab">عليه (مستحق ليّ)</div><div class="val">${money(Math.max(0, l.balance))}</div></div>
        <div class="kpi green"><div class="lab">ليه (مرتجعات + مدفوع)</div><div class="val">${money(round(l.totalReturns + l.paidTotal))}</div></div>
        <div class="kpi"><div class="lab">الرصيد النهائي</div><div class="val">${money(l.balance)}</div></div>
        <div class="kpi"><div class="lab">مرتجعات صلاحية</div><div class="val">${rep.expiryReturns.length}</div></div>
      </div>

      <div class="card">
        <div class="card-h"><h2>ملخص سريع</h2></div>
        <div class="row" style="border:0"><div class="grow s">عدد الفواتير</div><div class="amount">${rep.sales.length}</div></div>
        <div class="row" style="border:0"><div class="grow s">إجمالي المبيعات</div><div class="amount">${money(l.totalDocs)}</div></div>
        <div class="row" style="border:0"><div class="grow s">إجمالي المرتجعات</div><div class="amount">${money(l.totalReturns)}</div></div>
        <div class="row" style="border:0"><div class="grow s">إجمالي المدفوع</div><div class="amount">${money(l.paidTotal)}</div></div>
        <div class="row" style="border:0"><div class="grow s">آخر أوردر</div><div class="amount">${rep.lastOrder ? fmtDate(rep.lastOrder.date) : '—'}</div></div>
        <div class="row" style="border:0"><div class="grow s">آخر تحصيل</div><div class="amount">${rep.lastPayment ? fmtDate(rep.lastPayment.date) : '—'}</div></div>
      </div>

      <div class="seg">
        <button data-t="invoices" class="${tab === 'invoices' ? 'on' : ''}">الفواتير (${rep.sales.length})</button>
        <button data-t="returns" class="${tab === 'returns' ? 'on' : ''}">المرتجعات (${rep.returns.length})</button>
        <button data-t="payments" class="${tab === 'payments' ? 'on' : ''}">الدفعات (${l.payments.length})</button>
      </div>
      <div id="tabbody"></div>

      <div class="btn-row" style="margin-bottom:12px">
        <button class="btn" style="flex:1" id="newret">+ مرتجع</button>
        <button class="btn" style="flex:1" id="statement">كشف حساب</button>
      </div>`;

    const body = root.querySelector('#tabbody');
    if (tab === 'invoices') {
      body.innerHTML = rep.sales.length ? `<div class="card tight">${rep.sales.slice().reverse().map((s) => {
        const doc = l.docs.find((d) => d.id === s.id);
        return `<div class="row link" data-go="#/sales/${s.id}">
          <div class="grow"><div class="t">فاتورة ${esc(s.no || '')}</div><div class="s">${fmtDate(s.date)} · ${doc && doc.remaining > 0 ? 'متبقي ' + money(doc.remaining) : 'مسددة'}</div></div>
          <div class="amount">${money(saleTotal(s, store))}</div>
        </div>`;
      }).join('')}</div>` : '<div class="card"><div class="muted" style="text-align:center;padding:12px">مفيش فواتير</div></div>';
    } else if (tab === 'returns') {
      body.innerHTML = rep.returns.length ? `<div class="card tight">${rep.returns.slice().reverse().map((r) => `
        <div class="row link" data-go="#/returns/${r.id}">
          <div class="grow"><div class="t">مرتجع ${esc(r.no || '')} ${r.type === 'expiry' ? badge('صلاحية', 'bad') : badge('عادي', 'info')}</div>
          <div class="s">${fmtDate(r.date)} · ${r.lines.length} سطر${r.refunded ? ' · رد نقدي ' + money(r.refunded) : ''}</div></div>
          <div class="amount">${money(returnTotal(r, store))}</div>
        </div>`).join('')}</div>` : '<div class="card"><div class="muted" style="text-align:center;padding:12px">مفيش مرتجعات</div></div>';
    } else {
      body.innerHTML = l.payments.length ? `<div class="card tight">${l.payments.slice().reverse().map((p) => `
        <div class="row"><div class="grow"><div class="t">${money(p.amount)} ج.م</div><div class="s">${fmtDate(p.date)} · ${p.method === 'cash' ? 'نقدي' : p.method === 'bank' ? 'تحويل' : 'محفظة'}${p.note ? ' · ' + esc(p.note) : ''}</div></div>
        <button class="btn sm" data-delpay="${p.id}">حذف</button></div>`).join('')}</div>` : '<div class="card"><div class="muted" style="text-align:center;padding:12px">مفيش دفعات</div></div>';
    }

    root.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => { tab = b.dataset.t; paint(); }));
    root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
    root.querySelectorAll('[data-delpay]').forEach((b) => {
      b.onclick = async () => {
        if (!(await confirmDialog('تحذف الدفعة؟', { okLabel: 'حذف', danger: true }))) return;
        deletePayment(b.dataset.delpay); commit(); paint();
      };
    });
    root.querySelector('#newret').onclick = () => go('#/returns/new?customer=' + id);
    root.querySelector('#statement').onclick = () => printStatement(store, c, l, rep);
  };
  paint();

  function addPayment() {
    const sheet = openSheet(`
      <h2>تحصيل من ${esc(c.name)}</h2>
      <div class="field"><label>المبلغ</label><input id="amt" type="number" inputmode="decimal" step="0.01"></div>
      <div class="grid2">
        <div class="field"><label>التاريخ</label><input id="date" type="date" value="${todayISO()}"></div>
        <div class="field"><label>الطريقة</label><select id="method"><option value="cash">نقدي</option><option value="bank">تحويل</option><option value="wallet">محفظة</option></select></div>
      </div>
      <div class="field"><label>ملاحظة</label><input id="note"></div>
      <button class="btn primary block" id="ok">تسجيل</button>`);
    sheet.querySelector('#ok').onclick = () => {
      const amount = num(sheet.querySelector('#amt').value);
      if (amount <= 0) { toast('اكتب مبلغ', 'bad'); return; }
      recordPayment({ date: sheet.querySelector('#date').value || todayISO(), partyType: 'customer', partyId: c.id, amount, method: sheet.querySelector('#method').value, note: sheet.querySelector('#note').value.trim() });
      commit(); closeSheet(); toast('اتسجل'); account(root, ctx, id);
    };
  }
}

function round(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function printStatement(store, c, l, rep) {
  let run = Number(l.opening) || 0;
  const rows = [`<tr><td>—</td><td>رصيد افتتاحي</td><td>${money(run)}</td><td></td><td>${money(run)}</td></tr>`];
  const events = [
    ...l.docs.map((d) => ({ date: d.date, t: 'فاتورة ' + (d.no || ''), debit: d.total, credit: 0 })),
    ...l.returns.map((r) => ({ date: r.date, t: (r.type === 'expiry' ? 'مرتجع صلاحية ' : 'مرتجع ') + (r.no || ''), debit: 0, credit: r.total })),
    ...l.payments.map((p) => ({ date: p.date, t: 'تحصيل' + (p.note ? ' — ' + p.note : ''), debit: 0, credit: Number(p.amount) || 0 })),
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  events.forEach((e) => { run += e.debit - e.credit; rows.push(`<tr><td>${fmtDate(e.date)}</td><td>${esc(e.t)}</td><td>${e.debit ? money(e.debit) : ''}</td><td>${e.credit ? money(e.credit) : ''}</td><td>${money(run)}</td></tr>`); });
  const w = window.open('', '_blank');
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>كشف حساب — ${esc(c.name)}</title>
  <style>body{font-family:"Noto Naskh Arabic",Tahoma,Arial;padding:24px}table{width:100%;border-collapse:collapse;font-size:13px}
  th,td{border:1px solid #999;padding:6px;text-align:center}th{background:#eee}h1{font-size:20px;margin:0 0 4px}.m{color:#555;font-size:13px;margin-bottom:14px}
  .tot{margin-top:14px;font-size:15px;font-weight:700}</style></head><body>
  <h1>كشف حساب — ${esc(c.name)}</h1>
  <div class="m">تاجر ${c.phone ? ' · ' + esc(c.phone) : ''} · بتاريخ ${fmtDate(todayISO())}</div>
  <table><thead><tr><th>التاريخ</th><th>البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr></thead><tbody>${rows.join('')}</tbody></table>
  <div class="tot">الرصيد النهائي: ${money(l.balance)} ج.م · مرتجعات: ${money(l.totalReturns)} (منها ${rep.expiryReturns.length} صلاحية)</div>
  </body></html>`);
  w.document.close(); setTimeout(() => w.print(), 400);
}
