import { esc, money, num, todayISO, fmtDate, round2 } from '../util.js';
import { receivables, payables, cashState, diagnose, partyLedger } from '../logic.js';
import { setTopbar, openSheet, closeSheet, toast, badge, emptyState, sectionTitle, ICON, confirmDialog } from '../ui.js';

export function render(root, ctx) {
  const { store, go, commit } = ctx;
  const rec = receivables(store);
  const pay = payables(store);
  const cash = cashState(store);
  const net = round2(rec.total - pay.total);

  setTopbar({ title: 'الحسابات', sub: 'الأرصدة والعجز', actions: [{ act: 'exp', label: '+ مصروف', onClick: addExpense }] });

  root.innerHTML = `
    <div class="kpis">
      <div class="kpi green"><div class="lab">مستحق ليّ (محلات)</div><div class="val">${money(rec.total)}</div></div>
      <div class="kpi red"><div class="lab">مستحق عليّا (موزعين)</div><div class="val">${money(pay.total)}</div></div>
      <div class="kpi ${cash.expected < 0 ? 'red' : ''}"><div class="lab">الصندوق المتوقع</div><div class="val">${money(cash.expected)}</div></div>
      <div class="kpi"><div class="lab">صافي المركز</div><div class="val">${money(net)}</div></div>
    </div>

    <div class="card">
      <div class="card-h"><h2>مطابقة الصندوق</h2><span class="muted">${fmtDate(todayISO())}</span></div>
      <div class="row" style="border:0; padding:5px 0"><div class="grow s">رصيد افتتاحي</div><div class="amount">${money(cash.opening)}</div></div>
      <div class="row" style="border:0; padding:5px 0"><div class="grow s">+ تحصيلات نقدية</div><div class="amount">${money(cash.collections)}</div></div>
      <div class="row" style="border:0; padding:5px 0"><div class="grow s">− مدفوعات للموزعين</div><div class="amount">${money(cash.supplierPaid)}</div></div>
      <div class="row" style="border:0; padding:5px 0"><div class="grow s">− مصاريف</div><div class="amount">${money(cash.expenses)}</div></div>
      <div class="divider"></div>
      <div class="row" style="border:0"><div class="grow"><b>المفروض في الدرج</b></div><div class="amount" style="font-size:18px">${money(cash.expected)}</div></div>
      <div class="field" style="margin-top:10px">
        <label>عدّيت الكاش؟ اكتب اللي لقيته</label>
        <div style="display:flex; gap:8px">
          <input id="counted" type="number" inputmode="decimal" step="0.01" placeholder="0.00" value="${window.__countedCash ?? ''}">
          <button class="btn primary" id="match" style="white-space:nowrap">قارن</button>
        </div>
      </div>
      <div id="gap"></div>
    </div>

    <div class="card">
      <div class="card-h"><h2>مصدر العجز</h2><span class="muted">فحص تلقائي</span></div>
      <div id="diag"></div>
    </div>

    <div class="btn-row" style="margin-bottom:12px">
      <button class="btn" style="flex:1" data-go="#/parties?type=customer">كل المحلات</button>
      <button class="btn" style="flex:1" data-go="#/parties?type=supplier">كل الموزعين</button>
    </div>

    ${sectionTitle('مستحقات المحلات')}
    <div class="card tight">
      ${rec.rows.length ? rec.rows.map((r) => `<div class="row link" data-go="#/parties/customer/${r.party.id}">
        <div class="grow"><div class="t">${esc(r.party.name)}</div><div class="s">${r.aging.d60 + r.aging.d90 > 0 ? '<span style="color:#b3261e">فيه متأخر أكتر من ٦٠ يوم</span>' : 'كل المستحق حديث'}</div></div>
        <div class="amount">${money(r.balance)}</div>
      </div>`).join('') : '<div class="muted" style="padding:8px 2px">مفيش مستحقات — كل المحلات مسددة.</div>'}
    </div>

    ${sectionTitle('مستحقات الموزعين')}
    <div class="card tight">
      ${pay.rows.length ? pay.rows.map((r) => `<div class="row link" data-go="#/parties/supplier/${r.party.id}">
        <div class="grow"><div class="t">${esc(r.party.name)}</div><div class="s">${r.aging.d60 + r.aging.d90 > 0 ? '<span style="color:#b3261e">فاتورة متأخرة</span>' : 'مستحق حديث'}</div></div>
        <div class="amount">${money(r.balance)}</div>
      </div>`).join('') : '<div class="muted" style="padding:8px 2px">مفيش مستحقات للموزعين.</div>'}
    </div>

    ${sectionTitle('المصاريف')}
    <div class="card tight">
      ${store.expenses.length ? store.expenses.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 8).map((e) => `<div class="row">
        <div class="grow"><div class="t">${esc(e.cat || 'مصروف')}</div><div class="s">${fmtDate(e.date)}${e.note ? ' · ' + esc(e.note) : ''}</div></div>
        <div class="amount amount-neg">${money(e.amount)}</div>
        <button class="btn sm" data-delexp="${e.id}">×</button>
      </div>`).join('') : '<div class="muted" style="padding:8px 2px">مفيش مصاريف مسجلة.</div>'}
    </div>
  `;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelectorAll('[data-delexp]').forEach((b) => {
    b.onclick = async () => {
      if (!(await confirmDialog('تحذف المصروف؟', { okLabel: 'حذف', danger: true }))) return;
      store.expenses = store.expenses.filter((x) => x.id !== b.dataset.delexp);
      commit(); render(root, ctx);
    };
  });

  const paintDiag = (counted) => {
    const d = diagnose(store, { countedCash: counted });
    const host = root.querySelector('#diag');
    if (counted !== null && counted !== undefined && counted !== '') {
      const g = d.cashGap;
      const gapHost = root.querySelector('#gap');
      const diff = g.diff;
      gapHost.innerHTML = diff === 0
        ? `<div class="notice ok" style="margin-top:10px">${ICON.check}<div>الصندوق مطابق تمامًا. تمام كده.</div></div>`
        : `<div class="notice ${diff < 0 ? 'bad' : ''}" style="margin-top:10px">${ICON.alert}<div>
            ${diff < 0 ? 'ناقص' : 'زيادة'} <b>${money(Math.abs(diff))} ج.م</b> عن المتوقع.
            ${g.explained > 0 ? `<br>لقيت أسباب بـ ${money(Math.min(g.explained, Math.abs(diff)))} تحت.` : ''}
            ${g.unexplained > 0 ? `<br>الباقي غير مفسّر: <b>${money(g.unexplained)}</b> — الأغلب دفع مش مسجل أو عدّ ناقص.` : ''}
          </div></div>`;
    }
    const has = (f, k) => String(f.affects).split('+').includes(k);
    const moneyFindings = d.findings.filter((f) => has(f, 'cash'));
    const stockFindings = d.findings.filter((f) => has(f, 'stock'));
    const balFindings = d.findings.filter((f) => has(f, 'balance'));
    const sumCash = round2(moneyFindings.reduce((s, f) => s + f.amount, 0));
    const sumStock = round2(stockFindings.reduce((s, f) => s + f.amount, 0));
    const sumBal = round2(balFindings.reduce((s, f) => s + f.amount, 0));

    const rowHtml = (f) => `<div class="row" style="align-items:flex-start">
      <div class="grow">
        <div class="t">${esc(f.title)}</div>
        <div class="s" style="white-space:normal; line-height:1.5">${esc(f.detail)}</div>
        ${f.refs.length ? `<div class="btn-row" style="margin-top:6px">${f.refs.map((r) => `<button class="btn sm" data-ref="${r.type}:${r.id}">${esc(r.label)}</button>`).join('')}</div>` : ''}
      </div>
      <div class="amount amount-neg">${money(f.amount)}</div>
    </div>`;

    host.innerHTML = d.findings.length ? `
      <div class="seg" id="dseg" style="margin-bottom:10px">
        <button class="on" data-d="all">الكل (${d.findings.length})</button>
        <button data-d="cash">الصندوق (${moneyFindings.length})</button>
        <button data-d="stock">المخزون (${stockFindings.length})</button>
        <button data-d="balance">الأرصدة (${balFindings.length})</button>
      </div>
      <div id="dlist"></div>
      <div class="muted" style="margin-top:8px">إجمالي اللي التطبيق قادر يفسّره: ${money(d.total)} ج.م — صندوق ${money(sumCash)} · مخزون ${money(sumStock)} · أرصدة ${money(sumBal)}</div>
    ` : `<div class="notice ok">${ICON.check}<div>مفيش حاجة مريبة في الفواتير والحسابات. مفيش فروق إجماليات، ولا فواتير مكررة، ولا بيع بأكتر من المتاح.</div></div>`;

    const paintList = (mode) => {
      const list = mode === 'cash' ? moneyFindings : mode === 'stock' ? stockFindings : mode === 'balance' ? balFindings : d.findings;
      root.querySelector('#dlist').innerHTML = list.length ? list.map(rowHtml).join('') : '<div class="muted">مفيش حاجة في القسم ده.</div>';
      root.querySelectorAll('[data-ref]').forEach((b) => {
        b.onclick = () => {
          const [type, id] = b.dataset.ref.split(':');
          if (type === 'purchase') go('#/purchases/' + id);
          else if (type === 'sale') go('#/sales/' + id);
          else if (type === 'customer') go('#/parties/customer/' + id);
          else if (type === 'supplier') go('#/parties/supplier/' + id);
          else if (type === 'count') go('#/count/' + id);
        };
      });
    };
    if (d.findings.length) {
      paintList('all');
      root.querySelectorAll('[data-d]').forEach((b) => {
        b.onclick = () => {
          root.querySelectorAll('[data-d]').forEach((x) => x.classList.remove('on'));
          b.classList.add('on');
          paintList(b.dataset.d);
        };
      });
    }
  };

  root.querySelector('#match').onclick = () => {
    const v = root.querySelector('#counted').value;
    window.__countedCash = v;
    if (v === '') { toast('اكتب المبلغ اللي لقيته', 'bad'); return; }
    paintDiag(v);
  };
  paintDiag(window.__countedCash);

  function addExpense() {
    const sheet = openSheet(`
      <h2>مصروف جديد</h2>
      <div class="field"><label>المبلغ</label><input id="amt" type="number" inputmode="decimal" step="0.01"></div>
      <div class="grid2">
        <div class="field"><label>النوع</label><input id="cat" list="cats" value="نقل"><datalist id="cats"><option>نقل</option><option>عمالة</option><option>إيجار</option><option>كهرباء</option><option>تالف</option><option>مصاريف متنوعة</option></datalist></div>
        <div class="field"><label>التاريخ</label><input id="date" type="date" value="${todayISO()}"></div>
      </div>
      <div class="field"><label>ملاحظة</label><input id="note"></div>
      <button class="btn primary block" id="ok">تسجيل</button>`);
    sheet.querySelector('#ok').onclick = () => {
      const amount = num(sheet.querySelector('#amt').value);
      if (amount <= 0) { toast('اكتب مبلغ صحيح', 'bad'); return; }
      store.expenses.push({ id: 'exp_' + Date.now().toString(36), date: sheet.querySelector('#date').value || todayISO(), amount, cat: sheet.querySelector('#cat').value.trim(), note: sheet.querySelector('#note').value.trim() });
      commit(); closeSheet(); toast('اتسجل');
      render(root, ctx);
    };
  }
}
