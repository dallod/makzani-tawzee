import { esc, money, fmtDate, todayISO, num } from '../util.js';
import { cashBalance, lastCashCount } from '../logic.js';
import { setTopbar, openSheet, closeSheet, confirmDialog, toast, badge, emptyState, ICON } from '../ui.js';
import { recordExpense, deleteCashMovement, recordCashCount, addCapital } from '../db.js';

export function render(root, ctx) {
  const { store, commit, go } = ctx;
  const bal = cashBalance(store);
  const counts = (store.cashCounts || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const moves = (store.cashMovements || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)));

  setTopbar({
    title: 'الخزنة',
    sub: 'الحركة النقدية',
    back: true,
    onBack: () => go('#/accounts'),
    actions: [
      { act: 'cap', label: '+ رأس مال', onClick: addCapitalSheet },
      { act: 'exp', label: '+ مصروف', onClick: addExpense },
    ],
  });

  root.innerHTML = `
    <div class="kpis">
      <div class="kpi accent"><div class="lab">المفروض في الخزنة</div><div class="val">${money(bal.expected)}</div></div>
      <div class="kpi green"><div class="lab">داخل</div><div class="val">${money(bal.inn)}</div></div>
      <div class="kpi red"><div class="lab">خارج</div><div class="val">${money(bal.out)}</div></div>
      <div class="kpi"><div class="lab">آخر جرد خزنة</div><div class="val">${counts[0] ? money(counts[0].diff) : '—'}</div></div>
    </div>

    <div class="card">
      <div class="card-h"><h2>جرد الخزنة</h2><button class="btn sm" id="cc">عدّيت الكاش</button></div>
      ${counts.length ? counts.slice(0, 5).map((c) => `<div class="row">
        <div class="grow"><div class="t">${fmtDate(c.date)}</div><div class="s">متوقع ${money(c.expected)} · موجود ${money(c.counted)}</div></div>
        <div class="amount ${c.diff < 0 ? 'amount-neg' : (c.diff > 0 ? 'amount-pos' : '')}">${money(c.diff)}</div>
      </div>`).join('') : '<div class="muted" style="padding:6px 2px">لسه مفيش جرد خزنة.</div>'}
    </div>

    <div class="card">
      <div class="card-h"><h2>حركة الخزنة</h2><span class="muted">${moves.length} حركة</span></div>
      ${moves.length ? moves.slice().reverse().slice(0, 40).map((m) => `<div class="row">
        <div class="grow"><div class="t">${esc(m.note || m.source)}</div><div class="s">${fmtDate(m.date)} · ${srcLabel(m.source)}</div></div>
        <div class="amount ${m.type === 'in' ? 'amount-pos' : 'amount-neg'}">${m.type === 'in' ? '+' : '−'}${money(m.amount)}</div>
        ${m.source === 'expense' ? `<button class="btn sm" data-del="${m.id}">×</button>` : ''}
      </div>`).join('') : '<div class="muted" style="padding:6px 2px">مفيش حركة.</div>'}
    </div>`;

  root.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = async () => {
      if (!(await confirmDialog('تحذف الحركة؟', { okLabel: 'حذف', danger: true }))) return;
      deleteCashMovement(b.dataset.del); commit(); render(root, ctx);
    };
  });
  root.querySelector('#cc').onclick = () => {
    const sheet = openSheet(`
      <h2>جرد الخزنة</h2>
      <p class="muted" style="margin:0 0 10px">المفروض في الخزنة ${money(bal.expected)} ج.م. اكتب اللي عدّيته.</p>
      <div class="field"><label>الموجود فعليًا</label><input id="cnt" type="number" inputmode="decimal" step="0.01" placeholder="0.00"></div>
      <div class="field"><label>ملاحظة</label><input id="note" placeholder="اختياري"></div>
      <button class="btn primary block" id="ok">تسجيل</button>`);
    sheet.querySelector('#ok').onclick = () => {
      const v = num(sheet.querySelector('#cnt').value, null);
      if (v === null || sheet.querySelector('#cnt').value === '') { toast('اكتب المبلغ', 'bad'); return; }
      const c = recordCashCount({ date: todayISO(), counted: v, note: sheet.querySelector('#note').value.trim() });
      closeSheet(); commit();
      toast(c.diff === 0 ? 'مطابق' : (c.diff < 0 ? 'ناقص ' + money(Math.abs(c.diff)) : 'زيادة ' + money(c.diff)));
      render(root, ctx);
    };
  };

  function addCapitalSheet() {
    const sheet = openSheet(`
      <h2>ضخ رأس مال</h2>
      <div class="field"><label>المبلغ</label><input id="amt" type="number" inputmode="decimal" step="0.01"></div>
      <div class="field"><label>ملاحظة</label><input id="note" placeholder="رأس مال أساسي"></div>
      <button class="btn primary block" id="ok">تسجيل</button>`);
    sheet.querySelector('#ok').onclick = () => {
      const amount = num(sheet.querySelector('#amt').value);
      if (amount <= 0) { toast('اكتب مبلغ صحيح', 'bad'); return; }
      addCapital({ amount, note: sheet.querySelector('#note').value.trim() || 'ضخ رأس مال' });
      closeSheet(); commit(); toast('اتسجل'); render(root, ctx);
    };
  }

  function addExpense() {
    const sheet = openSheet(`
      <h2>مصروف جديد</h2>
      <div class="field"><label>المبلغ</label><input id="amt" type="number" inputmode="decimal" step="0.01"></div>
      <div class="grid2">
        <div class="field"><label>النوع</label><input id="cat" list="cats" value="نقل"><datalist id="cats"><option>مصاريف إضافية</option><option>صيانة عربيات</option><option>مستهلكات</option><option>خصومات</option><option>نقل</option><option>عمالة</option><option>إيجار</option><option>كهرباء</option><option>تالف</option><option>مصاريف متنوعة</option></datalist></div>
        <div class="field"><label>التاريخ</label><input id="date" type="date" value="${todayISO()}"></div>
      </div>
      <div class="field"><label>ملاحظة</label><input id="note"></div>
      <button class="btn primary block" id="ok">تسجيل</button>`);
    sheet.querySelector('#ok').onclick = () => {
      const amount = num(sheet.querySelector('#amt').value);
      if (amount <= 0) { toast('اكتب مبلغ صحيح', 'bad'); return; }
      recordExpense({ date: sheet.querySelector('#date').value || todayISO(), amount, cat: sheet.querySelector('#cat').value.trim(), note: sheet.querySelector('#note').value.trim() });
      closeSheet(); commit(); toast('اتسجل'); render(root, ctx);
    };
  }
}

function srcLabel(s) {
  return ({ opening: 'رصيد افتتاحي', payment: 'دفعة', expense: 'مصروف', adjust: 'تسوية' })[s] || s;
}
