import { esc, money, fmtDate, todayISO, num, round2, uid, withUnit } from '../util.js';
import { productById, partyById, unitOf, factorOf, unitPriceOf, lineValue, saleLinesTotal, saleTotal, partyLedger, rebuildStock, DEFAULT_WAREHOUSE } from '../logic.js';
import { setTopbar, emptyState, confirmDialog, toast, badge, ICON } from '../ui.js';
import { upsertDocPayment, deleteDocPayment } from '../db.js';
import { printDoc } from './receipts.js';

export function list(root, ctx) {
  const { store, go } = ctx;
  const docs = store.sales.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const total = round2(docs.reduce((s, x) => s + saleTotal(x, store), 0));
  setTopbar({ title: 'فواتير البيع', sub: `${docs.length} فاتورة · ${money(total)} ج.م`, actions: [{ act: 'add', label: '+ فاتورة', onClick: () => go('#/sales/new') }] });

  root.innerHTML = `<div class="seg">
      <button data-k="receipts">فواتير الموزعين (${store.receipts.length})</button>
      <button class="on" data-k="sales">فواتير البيع (${store.sales.length})</button>
    </div>
    ${docs.length ? `<div class="card tight">${docs.map((s) => {
      const c = partyById(store, 'customer', s.customerId);
      return `<div class="row link" data-go="#/sales/${s.id}">
        <div class="grow"><div class="t">${esc(c ? c.name : 'محل محذوف')}</div>
        <div class="s">فاتورة ${esc(s.no || '—')} · ${fmtDate(s.date)} · ${s.lines.length} سطر</div></div>
        <div class="amount">${money(saleTotal(s, store))}</div>
      </div>`;
    }).join('')}</div>` : `<div class="card">${emptyState('🏪', 'لسه مفيش فواتير بيع', 'سجّل أول فاتورة بيع لمحل، والمستحق عليه هيتحسب لوحده.', `<button class="btn primary" data-go="#/sales/new">فاتورة بيع</button>`)}</div>`}`;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => go(b.dataset.k === 'sales' ? '#/sales' : '#/receipts')));
}

export function form(root, ctx, id) {
  const { store, go, commit } = ctx;
  const existing = id ? store.sales.find((x) => x.id === id) : null;
  const customers = store.customers;

  const draft = existing ? JSON.parse(JSON.stringify(existing)) : {
    id: null, no: String(store.sales.length + 1), date: todayISO(),
    customerId: customers.length === 1 ? customers[0].id : '', note: '',
    lines: [], discount: 0, printedTotal: '', paidNow: '', warehouseId: DEFAULT_WAREHOUSE, createdAt: null,
  };
  draft.lines = draft.lines || [];
  if (!draft.lines.length) draft.lines.push(newLine());

  function newLine() { return { id: uid('sl'), productId: '', unit: '', factor: 1, qty: '', unitPrice: '', disc: 0 }; }

  setTopbar({ title: existing ? 'تعديل فاتورة بيع' : 'فاتورة بيع جديدة', back: true, onBack: () => go('#/sales'), actions: existing ? [] : [{ act: 'copy', label: 'نسخ آخر فاتورة', onClick: copyLast }] });

  root.innerHTML = `
    <div class="card">
      <div class="field">
        <label>المحل</label>
        <select id="party"><option value="">— اختار المحل —</option>
          ${customers.map((c) => `<option value="${c.id}" ${draft.customerId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
        <div class="hint"><a href="#/parties/new?type=customer" id="newparty">＋ إضافة محل</a></div>
      </div>
      <div class="grid2">
        <div class="field"><label>رقم الفاتورة</label><input id="no" value="${esc(draft.no || '')}" inputmode="numeric" placeholder="5233"></div>
        <div class="field"><label>التاريخ</label><input id="date" type="date" value="${draft.date || todayISO()}"></div>
      </div>
      <div class="field"><label>المدفوع مع الفاتورة</label><input id="paidNow" type="number" inputmode="decimal" step="0.01" value="${draft.paidNow || ''}" placeholder="0.00"></div>
    </div>

    <div class="card">
      <div class="card-h"><h2>الأصناف</h2><button class="btn sm" id="addline">+ سطر</button></div>
      <div class="lines" id="lines"></div>
    </div>

    <div class="card">
      <div class="grid2">
        <div class="field"><label>خصم على الفاتورة</label><input id="discount" type="number" inputmode="decimal" step="0.01" value="${draft.discount || 0}"></div>
        <div class="field"><label>الإجمالي على الورق</label><input id="printed" type="number" inputmode="decimal" step="0.01" value="${draft.printedTotal || ''}" placeholder="اختياري"></div>
      </div>
      <div class="field"><label>ملاحظات</label><input id="note" value="${esc(draft.note || '')}" placeholder="اختياري"></div>
    </div>

    <div class="totals-bar" id="tbar">
      <div><div class="b">مجموع السطور</div><div class="v" id="sumLines">0.00</div></div>
      <div class="mid"><div class="b">الفرق عن الورق</div><div class="v" id="diff">—</div></div>
      <div style="text-align:left"><div class="b">الإجمالي</div><div class="v" id="net">0.00</div></div>
    </div>

    <div class="btn-row" style="margin-bottom:14px">
      <button class="btn primary" style="flex:1" id="save">حفظ الفاتورة</button>
      <button class="btn" id="cancel">إلغاء</button>
    </div>`;

  const linesHost = root.querySelector('#lines');
  const productOptions = () => store.products.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar'))
    .map((p) => `<option value="${p.id}">${esc(p.name)}${p.code ? ' — ' + esc(p.code) : ''}</option>`).join('');
  const unitOptions = (p, l) => {
    if (!p) return '<option value="">—</option>';
    return (p.units || []).map((u) => `<option value="${esc(u.name)}" data-f="${u.factor}" ${(l.unit || p.baseUnit) === u.name ? 'selected' : ''}>${esc(u.name)}${u.factor > 1 ? ' (' + u.factor + ')' : ''}</option>`).join('');
  };

  const priceFor = (customerId, product, unitName) => {
    const cp = (store.customerPrices || []).find((x) => x.customerId === customerId && x.productId === product.id && x.unit === unitName);
    if (cp) return Number(cp.price) || 0;
    return Number(unitOf(product, unitName).price) || 0;
  };

  function paintLines() {
    linesHost.innerHTML = draft.lines.map((l, i) => {
      const p = productById(store, l.productId);
      const val = lineValue(l, p);
      const baseNeed = p ? Math.round((Number(l.qty) || 0) * factorOf(l, p)) : 0;
      const short = p && baseNeed > p.qty;
      return `<div class="line" data-i="${i}">
        <div class="lrow">
          <select data-f="productId"><option value="">— اختار صنف —</option>${productOptions()}</select>
          <button class="del" data-del>×</button>
        </div>
        <div class="nums4" style="grid-template-columns:.9fr 1fr 1fr .8fr">
          <div class="f"><label>الوحدة</label><select data-f="unit">${unitOptions(p, l)}</select></div>
          <div class="f"><label>الكمية</label><input data-f="qty" type="number" inputmode="decimal" step="1" value="${l.qty ?? ''}"></div>
          <div class="f"><label>سعر البيع</label><input data-f="unitPrice" type="number" inputmode="decimal" step="0.01" value="${l.unitPrice ?? ''}"></div>
          <div class="f"><label>خصم</label><input data-f="disc" type="number" inputmode="decimal" step="0.01" value="${l.disc || ''}" placeholder="0"></div>
        </div>
        <div class="tot"><span>الإجمالي <b>${money(val)}</b></span><span>${p ? (short ? '<b style="color:#b3261e">المتاح ' + esc(withUnit(p.qty, p.baseUnit)) + '</b>' : 'المتاح ' + esc(withUnit(p.qty, p.baseUnit))) : ''}</span></div>
      </div>`;
    }).join('');

    linesHost.querySelectorAll('.line').forEach((el, i) => {
      const sel = el.querySelector('[data-f="productId"]');
      sel.value = draft.lines[i].productId || '';
      sel.onchange = () => {
        draft.lines[i].productId = sel.value;
        const p = productById(store, sel.value);
        if (p) {
          draft.lines[i].unit = p.baseUnit;
          draft.lines[i].factor = 1;
          if (!draft.lines[i].unitPrice || draft.lines[i].autoPrice) {
            draft.lines[i].unitPrice = priceFor(draft.customerId, p, p.baseUnit);
            draft.lines[i].autoPrice = true;
          }
        }
        paintLines(); recalc();
      };
      const unitSel = el.querySelector('select[data-f="unit"]');
      if (unitSel) unitSel.onchange = () => {
        const opt = unitSel.selectedOptions[0];
        draft.lines[i].unit = unitSel.value;
        draft.lines[i].factor = Number(opt && opt.dataset.f) || 1;
        const p = productById(store, draft.lines[i].productId);
        if (p && draft.lines[i].autoPrice) draft.lines[i].unitPrice = priceFor(draft.customerId, p, unitSel.value);
        paintLines(); recalc();
      };
      el.querySelectorAll('input[data-f]').forEach((inp) => {
        inp.oninput = () => {
          const f = inp.dataset.f;
          draft.lines[i][f] = num(inp.value);
          if (f === 'unitPrice') draft.lines[i].autoPrice = false;
          const p2 = productById(store, draft.lines[i].productId);
          const tot = el.querySelector('.tot b');
          if (tot) tot.textContent = money(lineValue(draft.lines[i], p2));
          recalc();
        };
      });
      el.querySelector('[data-del]').onclick = () => {
        if (draft.lines.length === 1) draft.lines[0] = newLine();
        else draft.lines.splice(i, 1);
        paintLines(); recalc();
      };
    });
  }

  function recalc() {
    const sum = draft.lines.reduce((s, l) => s + lineValue(l, productById(store, l.productId)), 0);
    const disc = num(root.querySelector('#discount').value);
    const net = round2(sum - disc);
    root.querySelector('#sumLines').textContent = money(sum);
    root.querySelector('#net').textContent = money(net);
    const printed = num(root.querySelector('#printed').value, 0);
    const diffEl = root.querySelector('#diff');
    const bar = root.querySelector('#tbar');
    if (printed > 0) {
      const d = round2(printed - net);
      diffEl.textContent = Math.abs(d) < 0.5 ? 'مطابق ✓' : money(d);
      bar.className = 'totals-bar ' + (Math.abs(d) < 0.5 ? 'ok' : 'warn');
    } else { diffEl.textContent = '—'; bar.className = 'totals-bar'; }
  }

  root.querySelector('#addline').onclick = () => { draft.lines.push(newLine()); paintLines(); recalc(); };
  root.querySelector('#discount').oninput = () => { draft.discount = num(root.querySelector('#discount').value); recalc(); };
  root.querySelector('#printed').oninput = () => { draft.printedTotal = num(root.querySelector('#printed').value); recalc(); };
  root.querySelector('#no').oninput = (e) => { draft.no = e.target.value; };
  root.querySelector('#date').oninput = (e) => { draft.date = e.target.value; };
  root.querySelector('#paidNow').oninput = (e) => { draft.paidNow = num(e.target.value); };
  root.querySelector('#note').oninput = (e) => { draft.note = e.target.value; };
  root.querySelector('#party').onchange = (e) => {
    draft.customerId = e.target.value;
    // تحديث أسعار السطور اللي لسه أوتوماتيك
    draft.lines.forEach((l) => {
      const p = productById(store, l.productId);
      if (p && l.autoPrice) l.unitPrice = priceFor(draft.customerId, p, l.unit || p.baseUnit);
    });
    paintLines(); recalc();
  };
  root.querySelector('#cancel').onclick = () => go('#/sales');
  root.querySelector('#newparty').onclick = (e) => { e.preventDefault(); go('#/parties/new?type=customer'); };

  function copyLast() {
    const prev = store.sales.slice().sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)))[0];
    if (!prev) { toast('مفيش فاتورة سابقة', 'bad'); return; }
    draft.lines = prev.lines.map((l) => ({ ...l, id: uid('sl'), qty: '' }));
    draft.customerId = prev.customerId;
    root.querySelector('#party').value = draft.customerId;
    paintLines(); recalc();
    toast('اتنسخت سطور آخر فاتورة');
  }

  root.querySelector('#save').onclick = async () => {
    if (!draft.customerId) { toast('اختار المحل', 'bad'); return; }
    const clean = draft.lines.filter((l) => l.productId && Number(l.qty) > 0);
    if (!clean.length) { toast('ضيف صنف بكمية', 'bad'); return; }
    const over = clean.find((l) => {
      const p = productById(store, l.productId);
      return p && Math.round(Number(l.qty) * factorOf(l, p)) > p.qty;
    });
    if (over) {
      const p = productById(store, over.productId);
      const ok = await confirmDialog(`بعت ${withUnit(over.qty, over.unit)} من "${p.name}" والمتاح ${withUnit(p.qty, p.baseUnit)}. غالبًا فيه استلام مش مسجل. تحب تكمل؟`, { okLabel: 'أكمل' });
      if (!ok) return;
    }
    const net = round2(clean.reduce((s, l) => s + lineValue(l, productById(store, l.productId)), 0) - num(draft.discount));
    const printed = num(draft.printedTotal, 0);
    if (printed > 0 && Math.abs(printed - net) >= 0.5) {
      const ok = await confirmDialog(`مجموع السطور ${money(net)} والورق ${money(printed)} — فرق ${money(printed - net)}. تحفظ؟`, { okLabel: 'احفظ' });
      if (!ok) return;
    }
    const payload = {
      ...draft,
      lines: clean.map((l) => ({
        id: l.id || uid('sl'), productId: l.productId, unit: l.unit || '',
        factor: Number(l.factor) || 1, qty: Number(l.qty),
        unitPrice: Number(l.unitPrice) || 0, disc: Number(l.disc) || 0,
      })),
      discount: num(draft.discount),
      printedTotal: printed > 0 ? printed : null,
      paidNow: num(draft.paidNow) || 0,
      no: String(draft.no || '').trim(),
      date: draft.date || todayISO(),
    };
    let docId;
    if (existing) {
      docId = existing.id;
      const idx = store.sales.findIndex((x) => x.id === existing.id);
      store.sales[idx] = Object.assign({}, store.sales[idx], payload);
    } else {
      docId = uid('sal');
      store.sales.push(Object.assign({}, payload, { id: docId, createdAt: new Date().toISOString() }));
    }
    upsertDocPayment({ docType: 'sale', docId, partyType: 'customer', partyId: payload.customerId, date: payload.date, amount: payload.paidNow, note: 'مع الفاتورة ' + (payload.no || '') });
    rebuildStock(store); commit();
    toast('اتحفظ');
    go('#/sales/' + docId);
  };

  paintLines(); recalc();
}

export function detail(root, ctx, id) {
  const { store, go, commit } = ctx;
  const s = store.sales.find((x) => x.id === id);
  if (!s) { go('#/sales'); return; }
  const cus = partyById(store, 'customer', s.customerId);
  const led = cus ? partyLedger(store, 'customer', cus.id) : null;
  const doc = led ? led.docs.find((d) => d.id === s.id) : null;

  setTopbar({ title: 'فاتورة ' + (s.no || ''), sub: fmtDate(s.date), back: true, onBack: () => go('#/sales'), actions: [{ act: 'edit', label: 'تعديل', onClick: () => go('#/sales/' + s.id + '/edit') }] });

  root.innerHTML = `
    <div class="card">
      <div class="row" style="border-bottom:1px solid var(--line)">
        <div class="grow"><div class="t">${esc(cus ? cus.name : 'محل محذوف')}</div><div class="s">فاتورة بيع</div></div>
        ${doc ? (doc.remaining > 0 ? badge('متبقي ' + money(doc.remaining), 'warn') : badge('مسددة', 'ok')) : ''}
      </div>
      <div style="margin-top:10px">
        ${s.lines.map((l) => {
          const p = productById(store, l.productId);
          return `<div class="row">
            <div class="grow"><div class="t">${esc(p ? p.name : 'صنف محذوف')}</div>
            <div class="s">${esc(withUnit(l.qty, l.unit || (p ? p.baseUnit : '')))} × ${money(unitPriceOf(l, p))}${Number(l.disc) ? ' − خصم ' + money(l.disc) : ''}</div></div>
            <div class="amount">${money(lineValue(l, p))}</div>
          </div>`;
        }).join('')}
      </div>
      <div class="divider"></div>
      <div class="row" style="border:0"><div class="grow s">مجموع السطور</div><div class="amount">${money(saleLinesTotal(s, store))}</div></div>
      ${Number(s.discount) ? `<div class="row" style="border:0"><div class="grow s">خصم</div><div class="amount">-${money(s.discount)}</div></div>` : ''}
      <div class="row" style="border:0"><div class="grow"><b>الإجمالي</b></div><div class="amount" style="font-size:18px">${money(saleTotal(s, store))}</div></div>
      ${Number(s.paidNow) ? `<div class="row" style="border:0"><div class="grow s">مدفوع مع الفاتورة</div><div class="amount">${money(s.paidNow)}</div></div>` : ''}
    </div>
    <div class="btn-row" style="margin-bottom:12px">
      <button class="btn" style="flex:1" id="print">${ICON.print} طباعة</button>
      <button class="btn danger" id="del">حذف</button>
    </div>`;

  root.querySelector('#print').onclick = () => printSale(store, s, cus);
  root.querySelector('#del').onclick = async () => {
    if (!(await confirmDialog('تحذف الفاتورة؟ المخزون والحساب هيتظبطوا.', { okLabel: 'حذف', danger: true }))) return;
    store.sales = store.sales.filter((x) => x.id !== s.id);
    deleteDocPayment('sale', s.id);
    rebuildStock(store); commit();
    toast('اتحذفت'); go('#/sales');
  };
}

const f2 = (n) => (Number(n) || 0).toFixed(2);

export function printSale(store, s, cus) {
  const rows = s.lines.map((l) => {
    const p = productById(store, l.productId);
    return `<tr>
      <td class="num">${esc(p ? p.code || '' : '')}</td>
      <td class="name">${esc(p ? p.name : '')}</td>
      <td class="num">${f2(l.qty)}</td>
      <td class="num">${f2(unitPriceOf(l, p))}</td>
      <td class="num">${f2(l.disc || 0)}</td>
      <td class="num">${f2(lineValue(l, p))}</td>
    </tr>`;
  }).join('');
  const net = saleTotal(s, store);
  const paid = Number(s.paidNow) || 0;
  const inner = `
    <div class="brand">${esc(store.settings.businessName || '')}</div>
    <div class="kv"><span>رقم الفاتوره/${esc(s.no || '')}</span><span>التاريخ /${fmtDate(s.date)}</span></div>
    <div class="kv"><span>اسم العميل /${esc(cus ? cus.name : '')}</span><span></span></div>
    <table>
      <thead><tr><th>كود</th><th>اسم الصنف</th><th>الكمية</th><th>السعر</th><th>الخصم</th><th>الإجمالي</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="grand"><span>اجمالى الفاتورة:</span><span>${f2(net)}</span></div>
    ${paid > 0 ? `<div class="kv" style="margin-top:6px"><span>المدفوع /${f2(paid)}</span><span>المتبقي /${f2(net - paid)}</span></div>` : ''}
    <div class="foot">شكرًا لتعاملكم معنا</div>`;
  printDoc('فاتورة ' + (s.no || ''), inner);
}
