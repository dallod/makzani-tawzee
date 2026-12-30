import { esc, money, fmtDate, todayISO, num, round2, uid, withUnit } from '../util.js';
import {
  productById, partyById, unitOf, unitCostOf, factorOf, receiptValue, receiptTotal,
  receiptDiff, partyLedger, rebuildStock, DEFAULT_WAREHOUSE,
} from '../logic.js';
import { setTopbar, emptyState, openSheet, closeSheet, confirmDialog, toast, badge, ICON } from '../ui.js';
import { getPhoto, putPhoto, delPhoto, upsertDocPayment, deleteDocPayment } from '../db.js';

export function list(root, ctx) {
  const { store, go } = ctx;
  const docs = store.receipts.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const total = round2(docs.reduce((s, r) => s + receiptTotal(r), 0));
  setTopbar({ title: 'فواتير الموزعين', sub: `${docs.length} مستند · ${money(total)} ج.م`, actions: [{ act: 'add', label: '+ استلام', onClick: () => go('#/receipts/new') }] });

  root.innerHTML = `<div class="seg">
      <button class="on" data-k="receipts">فواتير الموزعين (${store.receipts.length})</button>
      <button data-k="sales">فواتير البيع (${store.sales.length})</button>
    </div>
    ${docs.length ? `<div class="card tight">${docs.map((r) => {
      const sup = partyById(store, 'supplier', r.supplierId);
      const diff = receiptDiff(r);
      return `<div class="row link" data-go="#/receipts/${r.id}">
        <div class="grow">
          <div class="t">${esc(sup ? sup.name : 'موزع محذوف')}</div>
          <div class="s">فاتورة ${esc(r.invoiceNo || r.no || '—')} · ${fmtDate(r.date)} · ${r.lines.length} سطر${diff ? ' · ⚠ فرق استلام ' + diff : ''}</div>
        </div>
        <div class="amount">${money(receiptTotal(r))}</div>
      </div>`;
    }).join('')}</div>` : `<div class="card">${emptyState('🧾', 'لسه مفيش استلام', 'سجّل أول استلام من موزع — محمّل/مستلم/مقبول، والمخزون يدخل بالمقبول بس.', `<button class="btn primary" data-go="#/receipts/new">استلام جديد</button>`)}</div>`}`;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => go(b.dataset.k === 'sales' ? '#/sales' : '#/receipts')));
}

export function form(root, ctx, id) {
  const { store, go, commit } = ctx;
  const existing = id ? store.receipts.find((x) => x.id === id) : null;
  const suppliers = store.suppliers;

  const draft = existing ? JSON.parse(JSON.stringify(existing)) : {
    id: null, no: String(store.receipts.length + 1), invoiceNo: '', invoiceDate: todayISO(),
    date: todayISO(), supplierId: suppliers.length === 1 ? suppliers[0].id : '', rep: '', note: '',
    lines: [], discount: 0, printedTotal: '', paidNow: '', photoId: null, warehouseId: DEFAULT_WAREHOUSE, createdAt: null,
  };
  draft.lines = draft.lines || [];
  if (!draft.lines.length) draft.lines.push(newLine());

  function newLine() {
    return { id: uid('rl'), productId: '', unit: '', factor: 1, loadedQty: '', receivedQty: '', acceptedQty: '', unitCost: '', disc: 0, expiry: '' };
  }

  setTopbar({ title: existing ? 'تعديل استلام' : 'استلام جديد', back: true, onBack: () => go('#/receipts'), actions: existing ? [] : [{ act: 'copy', label: 'نسخ آخر استلام', onClick: copyLast }] });

  root.innerHTML = `
    <div class="card">
      <div class="field">
        <label>الموزع</label>
        <select id="party"><option value="">— اختار الموزع —</option>
          ${suppliers.map((s) => `<option value="${s.id}" ${draft.supplierId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
        <div class="hint"><a href="#/parties/new?type=supplier" id="newparty">＋ إضافة موزع</a></div>
      </div>
      <div class="grid2">
        <div class="field"><label>رقم فاتورة المورد</label><input id="invoiceNo" value="${esc(draft.invoiceNo || '')}" inputmode="numeric" placeholder="6313"></div>
        <div class="field"><label>تاريخ الاستلام</label><input id="date" type="date" value="${draft.date || todayISO()}"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>المندوب</label><input id="rep" value="${esc(draft.rep || '')}" placeholder="اسم مندوب الموزع"></div>
        <div class="field"><label>المدفوع مع الفاتورة</label><input id="paidNow" type="number" inputmode="decimal" step="0.01" value="${draft.paidNow || ''}" placeholder="0.00"></div>
      </div>
      <div class="field">
        <label>صورة الفاتورة (اختياري)</label>
        <div class="photo-box"><div id="photoprev" class="muted">صوّر الفاتورة الورقية تبقى مرجع.</div>
          <div class="btn-row" style="justify-content:center; margin-top:8px"><button class="btn sm" id="takephoto">${ICON.camera} تصوير / اختيار</button></div>
          <input type="file" id="photofile" accept="image/*" capture="environment" style="display:none">
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-h"><h2>الأصناف</h2><button class="btn sm" id="addline">+ سطر</button></div>
      <div class="muted" style="margin-bottom:8px">المخزون بيدخل بالمقبول. محمّل = اللي جه على العربية، مستلم = اللي عدّيته، مقبول = اللي دخل المخزن.</div>
      <div class="lines" id="lines"></div>
    </div>

    <div class="card">
      <div class="grid2">
        <div class="field"><label>خصم على الفاتورة</label><input id="discount" type="number" inputmode="decimal" step="0.01" value="${draft.discount || 0}"></div>
        <div class="field"><label>الإجمالي على الورق</label><input id="printed" type="number" inputmode="decimal" step="0.01" value="${draft.printedTotal || ''}" placeholder="اختياري">
          <div class="hint">يقارنه بمجموع السطور ويقولك الفرق.</div>
        </div>
      </div>
      <div class="field"><label>ملاحظات</label><input id="note" value="${esc(draft.note || '')}" placeholder="اختياري"></div>
    </div>

    <div class="totals-bar" id="tbar">
      <div><div class="b">مجموع السطور</div><div class="v" id="sumLines">0.00</div></div>
      <div class="mid"><div class="b">الفرق عن الورق</div><div class="v" id="diff">—</div></div>
      <div style="text-align:left"><div class="b">الإجمالي</div><div class="v" id="net">0.00</div></div>
    </div>

    <div class="btn-row" style="margin-bottom:14px">
      <button class="btn primary" style="flex:1" id="save">حفظ الاستلام</button>
      <button class="btn" id="cancel">إلغاء</button>
    </div>`;

  const linesHost = root.querySelector('#lines');

  const productOptions = () => store.products.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar'))
    .map((p) => `<option value="${p.id}">${esc(p.name)}${p.code ? ' — ' + esc(p.code) : ''}</option>`).join('');

  const unitOptions = (p, l) => {
    if (!p) return '<option value="">—</option>';
    const units = p.units || [];
    return units.map((u) => `<option value="${esc(u.name)}" data-f="${u.factor}" ${(l.unit || p.baseUnit) === u.name ? 'selected' : ''}>${esc(u.name)}${u.factor > 1 ? ' (' + u.factor + ')' : ''}</option>`).join('');
  };

  function paintLines() {
    linesHost.innerHTML = draft.lines.map((l, i) => {
      const p = productById(store, l.productId);
      const cost = Number(l.unitCost) || unitCostOf(l, p);
      const val = round2((Number(l.receivedQty) || Number(l.acceptedQty) || 0) * cost - (Number(l.disc) || 0));
      const diff = (Number(l.loadedQty) || 0) - (Number(l.receivedQty) || Number(l.acceptedQty) || 0);
      return `<div class="line" data-i="${i}">
        <div class="lrow">
          <select data-f="productId"><option value="">— اختار صنف —</option>${productOptions()}</select>
          <button class="del" data-del>×</button>
        </div>
        <div class="nums4" style="grid-template-columns:.9fr .8fr .8fr .8fr">
          <div class="f"><label>الوحدة</label><select data-f="unit">${unitOptions(p, l)}</select></div>
          <div class="f"><label>محمّل</label><input data-f="loadedQty" type="number" inputmode="decimal" step="1" value="${l.loadedQty ?? ''}"></div>
          <div class="f"><label>مستلم</label><input data-f="receivedQty" type="number" inputmode="decimal" step="1" value="${l.receivedQty ?? ''}"></div>
          <div class="f"><label>مقبول</label><input data-f="acceptedQty" type="number" inputmode="decimal" step="1" value="${l.acceptedQty ?? ''}"></div>
        </div>
        <div class="nums4" style="grid-template-columns:1fr .8fr 1fr 1fr">
          <div class="f"><label>سعر الوحدة</label><input data-f="unitCost" type="number" inputmode="decimal" step="0.01" value="${l.unitCost ?? ''}"></div>
          <div class="f"><label>خصم</label><input data-f="disc" type="number" inputmode="decimal" step="0.01" value="${l.disc || ''}" placeholder="0"></div>
          <div class="f"><label>الإجمالي</label><input value="${money(val)}" readonly tabindex="-1" style="background:#f3f6f4"></div>
          <div class="f"><label>الصلاحية</label><input data-f="expiry" type="date" value="${esc(l.expiry || '')}"></div>
        </div>
        <div class="tot"><span>${diff > 0 ? '<b style="color:#b3261e">فرق استلام ' + esc(withUnit(diff, l.unit)) + '</b>' : (p ? 'الرصيد ' + esc(withUnit(p.qty, p.baseUnit)) : '')}</span><span>${p ? esc(withUnit((Number(l.acceptedQty) || 0) * factorOf(l, p), p.baseUnit)) + ' داخلة المخزن' : ''}</span></div>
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
          if (!draft.lines[i].unitCost || draft.lines[i].autoCost) {
            draft.lines[i].unitCost = unitOf(p, p.baseUnit).cost;
            draft.lines[i].autoCost = true;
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
        if (p && draft.lines[i].autoCost) draft.lines[i].unitCost = unitOf(p, unitSel.value).cost;
        paintLines(); recalc();
      };
      el.querySelectorAll('input[data-f]').forEach((inp) => {
        inp.oninput = () => {
          const f = inp.dataset.f;
          if (f === 'expiry') { draft.lines[i].expiry = inp.value; return; }
          draft.lines[i][f] = num(inp.value);
          if (f === 'unitCost') draft.lines[i].autoCost = false;
          // التسهيل: محمّل يملّي مستلم ومقبول، ومستلم يملّي مقبول
          if (f === 'loadedQty' && !Number(draft.lines[i].receivedQty)) {
            draft.lines[i].receivedQty = draft.lines[i].loadedQty;
            draft.lines[i].acceptedQty = draft.lines[i].loadedQty;
          }
          if (f === 'receivedQty' && !Number(draft.lines[i].acceptedQty)) draft.lines[i].acceptedQty = draft.lines[i].receivedQty;
          const p2 = productById(store, draft.lines[i].productId);
          const c = Number(draft.lines[i].unitCost) || unitCostOf(draft.lines[i], p2);
          const v = round2((Number(draft.lines[i].receivedQty) || Number(draft.lines[i].acceptedQty) || 0) * c - (Number(draft.lines[i].disc) || 0));
          const totInp = el.querySelectorAll('input[readonly]')[0];
          if (totInp) totInp.value = money(v);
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
    const gross = draft.lines.reduce((s, l) => {
      const p = productById(store, l.productId);
      const q = Number(l.receivedQty) || Number(l.acceptedQty) || 0;
      return s + round2(q * (Number(l.unitCost) || unitCostOf(l, p)) - (Number(l.disc) || 0));
    }, 0);
    const disc = num(root.querySelector('#discount').value);
    const net = round2(gross - disc);
    root.querySelector('#sumLines').textContent = money(gross);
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
  root.querySelector('#invoiceNo').oninput = (e) => { draft.invoiceNo = e.target.value; };
  root.querySelector('#date').oninput = (e) => { draft.date = e.target.value; };
  root.querySelector('#rep').oninput = (e) => { draft.rep = e.target.value; };
  root.querySelector('#paidNow').oninput = (e) => { draft.paidNow = num(e.target.value); };
  root.querySelector('#note').oninput = (e) => { draft.note = e.target.value; };
  root.querySelector('#party').onchange = (e) => { draft.supplierId = e.target.value; };
  root.querySelector('#cancel').onclick = () => go('#/receipts');
  root.querySelector('#newparty').onclick = (e) => { e.preventDefault(); go('#/parties/new?type=supplier'); };

  const fileInput = root.querySelector('#photofile');
  root.querySelector('#takephoto').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const f = fileInput.files && fileInput.files[0];
    if (!f) return;
    const blob = await shrinkImage(f, 1500, 0.72);
    const pid = draft.photoId || uid('photo');
    await putPhoto(pid, blob);
    draft.photoId = pid;
    root.querySelector('#photoprev').innerHTML = `<img src="${URL.createObjectURL(blob)}" alt="صورة الفاتورة">`;
    toast('الصورة اتضافت');
  };
  if (draft.photoId) getPhoto(draft.photoId).then((b) => { if (b) root.querySelector('#photoprev').innerHTML = `<img src="${URL.createObjectURL(b)}" alt="صورة الفاتورة">`; });

  function copyLast() {
    const prev = store.receipts.slice().sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)))[0];
    if (!prev) { toast('مفيش استلام سابق', 'bad'); return; }
    draft.lines = prev.lines.map((l) => ({ ...l, id: uid('rl'), loadedQty: '', receivedQty: '', acceptedQty: '' }));
    draft.supplierId = prev.supplierId;
    draft.rep = prev.rep || '';
    root.querySelector('#party').value = draft.supplierId;
    root.querySelector('#rep').value = draft.rep;
    paintLines(); recalc();
    toast('اتنسخت سطور آخر استلام — اكتب الكميات');
  }

  root.querySelector('#save').onclick = async () => {
    if (!draft.supplierId) { toast('اختار الموزع', 'bad'); return; }
    const clean = draft.lines.filter((l) => l.productId && (Number(l.acceptedQty) > 0 || Number(l.receivedQty) > 0));
    if (!clean.length) { toast('ضيف صنف بكمية مقبولة', 'bad'); return; }
    const printed = num(draft.printedTotal, 0);
    const gross = clean.reduce((s, l) => {
      const p = productById(store, l.productId);
      const q = Number(l.receivedQty) || Number(l.acceptedQty) || 0;
      return s + round2(q * (Number(l.unitCost) || unitCostOf(l, p)) - (Number(l.disc) || 0));
    }, 0);
    const net = round2(gross - num(draft.discount));
    if (printed > 0 && Math.abs(printed - net) >= 0.5) {
      const ok = await confirmDialog(`مجموع السطور ${money(net)} والورق ${money(printed)} — فرق ${money(printed - net)}. تحفظ زي ما هو؟`, { okLabel: 'احفظ' });
      if (!ok) return;
    }
    const payload = {
      ...draft,
      lines: clean.map((l) => ({
        id: l.id || uid('rl'), productId: l.productId, unit: l.unit || '',
        factor: Number(l.factor) || 1,
        loadedQty: l.loadedQty === '' ? null : Number(l.loadedQty),
        receivedQty: l.receivedQty === '' ? null : Number(l.receivedQty),
        acceptedQty: Number(l.acceptedQty) || 0,
        unitCost: Number(l.unitCost) || 0, disc: Number(l.disc) || 0,
        expiry: l.expiry || null,
      })),
      discount: num(draft.discount),
      printedTotal: printed > 0 ? printed : null,
      paidNow: num(draft.paidNow) || 0,
      no: String(draft.no || '').trim(),
      invoiceNo: String(draft.invoiceNo || '').trim(),
      date: draft.date || todayISO(),
    };
    const arr = store.receipts;
    let docId;
    if (existing) {
      docId = existing.id;
      const idx = arr.findIndex((x) => x.id === existing.id);
      arr[idx] = Object.assign({}, arr[idx], payload);
    } else {
      docId = uid('rec');
      arr.push(Object.assign({}, payload, { id: docId, createdAt: new Date().toISOString() }));
    }
    upsertDocPayment({
      docType: 'receipt', docId, partyType: 'supplier', partyId: payload.supplierId,
      date: payload.date, amount: payload.paidNow, note: 'مع الفاتورة ' + (payload.invoiceNo || ''),
    });
    rebuildStock(store); commit();
    toast('اتحفظ');
    go('#/receipts/' + docId);
  };

  paintLines(); recalc();
}

export function detail(root, ctx, id) {
  const { store, go, commit } = ctx;
  const r = store.receipts.find((x) => x.id === id);
  if (!r) { go('#/receipts'); return; }
  const sup = partyById(store, 'supplier', r.supplierId);
  const led = sup ? partyLedger(store, 'supplier', sup.id) : null;
  const doc = led ? led.docs.find((d) => d.id === r.id) : null;
  const diff = receiptDiff(r);

  setTopbar({ title: 'فاتورة ' + (r.invoiceNo || r.no || ''), sub: fmtDate(r.date), back: true, onBack: () => go('#/receipts'), actions: [{ act: 'edit', label: 'تعديل', onClick: () => go('#/receipts/' + r.id + '/edit') }] });

  root.innerHTML = `
    <div class="card">
      <div class="row" style="border-bottom:1px solid var(--line)">
        <div class="grow"><div class="t">${esc(sup ? sup.name : 'موزع محذوف')}</div><div class="s">${r.rep ? 'مندوب: ' + esc(r.rep) : 'استلام'}</div></div>
        ${doc ? (doc.remaining > 0 ? badge('متبقي ' + money(doc.remaining), 'warn') : badge('مسددة', 'ok')) : ''}
      </div>
      ${diff ? `<div class="notice bad" style="margin-top:10px">${ICON.alert}<div>فرق استلام ${esc(String(diff))} عن المحمّل — اتسجل في مراجعة المستندات.</div></div>` : ''}
      <div style="margin-top:10px">
        ${r.lines.map((l) => {
          const p = productById(store, l.productId);
          const loaded = l.loadedQty === null || l.loadedQty === undefined ? '' : l.loadedQty;
          const received = l.receivedQty === null || l.receivedQty === undefined ? '' : l.receivedQty;
          return `<div class="row">
            <div class="grow">
              <div class="t">${esc(p ? p.name : 'صنف محذوف')}</div>
              <div class="s">محمّل ${loaded === '' ? '—' : esc(withUnit(loaded, l.unit))} · مستلم ${received === '' ? '—' : esc(withUnit(received, l.unit))} · مقبول ${esc(withUnit(l.acceptedQty, l.unit))} × ${money(unitCostOf(l, p))}${l.expiry ? ' · صلاحية ' + fmtDate(l.expiry) : ''}</div>
            </div>
            <div class="amount">${money(round2((Number(l.receivedQty) || Number(l.acceptedQty) || 0) * (Number(l.unitCost) || unitCostOf(l, p)) - (Number(l.disc) || 0)))}</div>
          </div>`;
        }).join('')}
      </div>
      <div class="divider"></div>
      <div class="row" style="border:0"><div class="grow s">قيمة الفاتورة</div><div class="amount">${money(receiptValue(r))}</div></div>
      ${Number(r.discount) ? `<div class="row" style="border:0"><div class="grow s">خصم</div><div class="amount">-${money(r.discount)}</div></div>` : ''}
      <div class="row" style="border:0"><div class="grow"><b>الإجمالي</b></div><div class="amount" style="font-size:18px">${money(receiptTotal(r))}</div></div>
      ${Number(r.paidNow) ? `<div class="row" style="border:0"><div class="grow s">مدفوع مع الفاتورة</div><div class="amount">${money(r.paidNow)}</div></div>` : ''}
      ${r.note ? `<div class="muted" style="margin-top:6px">${esc(r.note)}</div>` : ''}
    </div>
    <div id="photo"></div>
    <div class="btn-row" style="margin-bottom:12px">
      <button class="btn" style="flex:1" id="print">${ICON.print} طباعة</button>
      <button class="btn danger" id="del">حذف</button>
    </div>`;

  if (r.photoId) {
    getPhoto(r.photoId).then((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      root.querySelector('#photo').innerHTML = `<div class="card"><div class="card-h"><h2>صورة الفاتورة</h2></div><img src="${url}" style="width:100%;border-radius:10px" id="pimg"></div>`;
      root.querySelector('#pimg').onclick = () => openSheet(`<h2>صورة الفاتورة</h2><img src="${url}" style="width:100%;border-radius:10px">`);
    });
  }

  root.querySelector('#print').onclick = () => printReceipt(store, r, sup);
  root.querySelector('#del').onclick = async () => {
    if (!(await confirmDialog('تحذف الاستلام؟ المخزون والحساب هيتظبطوا.', { okLabel: 'حذف', danger: true }))) return;
    store.receipts = store.receipts.filter((x) => x.id !== r.id);
    deleteDocPayment('receipt', r.id);
    if (r.photoId) delPhoto(r.photoId).catch(() => {});
    rebuildStock(store); commit();
    toast('اتحذف'); go('#/receipts');
  };
}

const PRINT_CSS = `
  *{box-sizing:border-box}
  body{font-family:"Noto Naskh Arabic",Tahoma,Arial,sans-serif;color:#000;margin:0;padding:10px 12px;width:100%;max-width:780px}
  .brand{text-align:center;font-size:20px;font-weight:700;margin:2px 0 6px}
  .sub{text-align:center;font-size:13px;margin-bottom:6px}
  .kv{display:flex;justify-content:space-between;font-size:13px;padding:3px 0;border-bottom:1px dotted #999}
  table{width:100%;border-collapse:collapse;margin-top:8px;font-size:12.5px}
  th,td{border:1px solid #333;padding:5px 4px;text-align:center}
  th{background:#f0f0f0;font-weight:700}
  td.name{text-align:right}
  td.num{font-variant-numeric:tabular-nums;direction:ltr}
  .grand{margin-top:10px;border-top:2px solid #000;border-bottom:2px solid #000;padding:6px 2px;display:flex;justify-content:space-between;font-size:15px;font-weight:700}
  .sums{margin-top:8px;border:1px solid #333}
  .sums div{display:flex;justify-content:space-between;padding:5px 8px;border-bottom:1px solid #bbb;font-size:13px}
  .sums div:last-child{border-bottom:0;font-weight:700;font-size:14.5px;background:#f6f6f6}
  .foot{margin-top:10px;text-align:center;font-size:12px}
  .qtys{margin-top:6px;font-size:12px;text-align:center}
  @page{margin:6mm}
  @media print{body{padding:0}}
`;

export function printDoc(title, inner) {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${inner}</body></html>`);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 450);
}

const f2 = (n) => (Number(n) || 0).toFixed(2);

export function balanceBefore(store, supplierId, doc) {
  const sup = partyById(store, 'supplier', supplierId);
  const opening = Number(sup && sup.opening) || 0;
  const docs = store.receipts.filter((r) => r.supplierId === supplierId && r.id !== doc.id
    && (String(r.date) < String(doc.date) || (String(r.date) === String(doc.date) && String(r.createdAt || '') < String(doc.createdAt || ''))));
  const pays = store.payments.filter((p) => p.partyType === 'supplier' && p.partyId === supplierId
    && (String(p.date) < String(doc.date) || (String(p.date) === String(doc.date) && String(p.createdAt || '') < String(doc.createdAt || ''))));
  return round2(opening + docs.reduce((s, r) => s + receiptTotal(r), 0) - pays.reduce((s, p) => s + (Number(p.amount) || 0), 0));
}

export function printReceipt(store, r, sup) {
  const rows = r.lines.map((l) => {
    const p = productById(store, l.productId);
    const q = Number(l.receivedQty) || Number(l.acceptedQty) || 0;
    return `<tr>
      <td class="name">${esc(p ? p.name : '')}</td>
      <td class="num">${f2(q)}</td>
      <td>${esc(l.unit || '')}</td>
      <td class="num">${f2(unitCostOf(l, p))}</td>
      <td class="num">${f2(round2(q * unitCostOf(l, p) - (Number(l.disc) || 0)))}</td>
    </tr>`;
  }).join('');
  const prev = balanceBefore(store, r.supplierId, r);
  const current = receiptValue(r);
  const disc = Number(r.discount) || 0;
  const grand = round2(prev + current);
  const paid = Number(r.paidNow) || 0;
  const remaining = round2(grand - paid);
  const byUnit = new Map();
  r.lines.forEach((l) => byUnit.set(l.unit || 'وحدة', round2((byUnit.get(l.unit || 'وحدة') || 0) + (Number(l.acceptedQty) || 0))));
  const qtyLine = [...byUnit.entries()].map(([u, q]) => withUnit(q, u)).join(' · ');
  const inner = `
    <div class="brand">${esc(sup ? sup.name : '')}</div>
    <div class="sub">مبيعات</div>
    <div class="kv"><span>تاريخ الفاتورة</span><span>${fmtDate(r.date)}</span></div>
    <div class="kv"><span>رقم الفاتورة</span><span>${esc(r.invoiceNo || r.no || '')}</span></div>
    <div class="kv"><span>اسم العميل</span><span>${esc(store.settings.businessName || '')}</span></div>
    ${r.rep ? `<div class="kv"><span>المندوب</span><span>${esc(r.rep)}</span></div>` : ''}
    <table>
      <thead><tr><th>اسم الصنف</th><th>الكمية</th><th>الوحدة</th><th>السعر</th><th>الإجمالي</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="qtys">اجمالي كميات الفاتورة: ${esc(qtyLine)}</div>
    <div class="sums">
      <div><span>ج سابق</span><span>${f2(prev)}</span></div>
      <div><span>ج حالى</span><span>${f2(current)}</span></div>
      <div><span>الخصم</span><span>${f2(disc)}</span></div>
      <div><span>الاجمالي</span><span>${f2(grand)}</span></div>
      <div><span>المدفوع</span><span>${f2(paid)}</span></div>
      <div><span>المتبقي</span><span>${f2(remaining)}</span></div>
    </div>
    <div class="foot">شكرًا لتعاملكم معنا</div>`;
  printDoc('فاتورة ' + (r.invoiceNo || r.no || ''), inner);
}

export function shrinkImage(file, maxSide = 1500, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      cv.toBlob((b) => (b ? resolve(b) : reject(new Error('blob failed'))), 'image/jpeg', quality);
    };
    img.onerror = reject;
    img.src = url;
  });
}
