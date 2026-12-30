import { esc, money, fmtDate, todayISO, num, round2, uid, withUnit } from '../util.js';
import {
  invoiceNet, linesTotal, lineValue, invoiceTotalField, partyById, itemById,
  recomputeStock, partyLedger, supplierBalanceBefore,
} from '../logic.js';
import { setTopbar, emptyState, openSheet, closeSheet, confirmDialog, toast, badge, ICON } from '../ui.js';
import { getPhoto, putPhoto, delPhoto } from '../db.js';

const CFG = {
  purchase: {
    title: 'فواتير الموزعين', one: 'فاتورة شراء', partyKey: 'supplierId', partyType: 'supplier',
    partyLabel: 'الموزع', priceKey: 'cost', priceLabel: 'سعر الشراء', route: 'purchases',
  },
  sale: {
    title: 'فواتير البيع', one: 'فاتورة بيع', partyKey: 'customerId', partyType: 'customer',
    partyLabel: 'المحل', priceKey: 'price', priceLabel: 'سعر البيع', route: 'sales',
  },
};

function coll(store, kind) { return kind === 'purchase' ? store.purchases : store.sales; }

export function list(root, ctx, kind) {
  const { store, go } = ctx;
  const c = CFG[kind];
  const items = coll(store, kind).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const total = round2(items.reduce((s, i) => s + invoiceTotalField(i, kind), 0));

  setTopbar({ title: c.title, sub: `${items.length} فاتورة · ${money(total)} ج.م`, actions: [{ act: 'add', label: '+ جديدة', onClick: () => go(`#/${c.route}/new`) }] });

  const seg = `<div class="seg">
    <button data-k="purchase" class="${kind === 'purchase' ? 'on' : ''}">فواتير الموزعين (${store.purchases.length})</button>
    <button data-k="sale" class="${kind === 'sale' ? 'on' : ''}">فواتير البيع (${store.sales.length})</button>
  </div>`;

  root.innerHTML = seg + (items.length ? `<div class="card tight">${items.map((inv) => {
    const p = partyById(store, c.partyType, inv[c.partyKey]);
    const net = invoiceNet(inv, kind);
    const printed = Number(inv.printedTotal) || 0;
    const mismatch = printed > 0 && Math.abs(printed - net) >= 0.5;
    return `<div class="row link" data-go="#/${c.route}/${inv.id}">
      <div class="grow">
        <div class="t">${esc(p ? p.name : 'طرف محذوف')}</div>
        <div class="s">فاتورة ${esc(inv.no || '—')} · ${fmtDate(inv.date)} · ${inv.lines.length} سطر${mismatch ? ' · ⚠ فرق إجمالي' : ''}</div>
      </div>
      <div class="amount">${money(invoiceTotalField(inv, kind))}</div>
    </div>`;
  }).join('')}</div>` : `<div class="card">${emptyState(kind === 'purchase' ? '🧾' : '🏪', 'لسه مفيش فواتير', kind === 'purchase' ? 'سجّل أول فاتورة من موزع — صوّرها وادخل الأصناف، والتطبيق يظبط المخزون والحساب.' : 'سجّل أول فاتورة بيع لمحل، والمستحق عليه هيتحسب لوحده.', `<button class="btn primary" data-go="#/${c.route}/new">${c.one} جديدة</button>`)}</div>`);

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => go(b.dataset.k === 'purchase' ? '#/purchases' : '#/sales')));
}

export function form(root, ctx, kind, id) {
  const { store, go, commit } = ctx;
  const c = CFG[kind];
  const existing = id ? coll(store, kind).find((x) => x.id === id) : null;
  const parties = kind === 'purchase' ? store.suppliers : store.customers;

  const draft = existing ? JSON.parse(JSON.stringify(existing)) : {
    id: null, no: '', [c.partyKey]: parties.length === 1 ? parties[0].id : '', date: todayISO(),
    rep: '', lines: [], discount: 0, printedTotal: '', paidNow: '', note: '', photoId: null, createdAt: null,
  };
  draft.lines = draft.lines || [];
  if (!draft.lines.length && !existing) draft.lines.push({ itemId: '', qty: 1, unit: '', [c.priceKey]: '', disc: 0 });

  setTopbar({
    title: existing ? 'تعديل ' + c.one : c.one + ' جديدة',
    back: true,
    onBack: () => go(`#/${c.route}`),
    actions: existing ? [] : [{ act: 'copy', label: 'نسخ آخر فاتورة', onClick: copyLast }],
  });

  const unitsList = `<datalist id="units-list"><option>كرتونة</option><option>قطعة</option><option>علبة</option><option>شيكارة</option><option>جوال</option><option>دستة</option><option>كيلو</option><option>لتر</option><option>شريط</option></datalist>`;

  root.innerHTML = `
    <div class="card">
      <div class="field">
        <label>${c.partyLabel}</label>
        <select id="party">
          <option value="">— اختار ${c.partyLabel} —</option>
          ${parties.map((p) => `<option value="${p.id}" ${draft[c.partyKey] === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select>
        <div class="hint"><a href="#/parties/new?type=${c.partyType}" id="newparty">＋ إضافة ${c.partyLabel} جديد</a></div>
      </div>
      <div class="grid2">
        <div class="field"><label>رقم الفاتورة</label><input id="no" value="${esc(draft.no || '')}" inputmode="numeric" placeholder="5233"></div>
        <div class="field"><label>التاريخ</label><input id="date" type="date" value="${draft.date || todayISO()}"></div>
      </div>
      <div class="grid2">
        ${kind === 'purchase' ? `<div class="field"><label>المندوب</label><input id="rep" value="${esc(draft.rep || '')}" placeholder="اسم مندوب الموزع"></div>` : ''}
        <div class="field" style="${kind === 'purchase' ? '' : 'grid-column:1 / -1'}"><label>المدفوع مع الفاتورة</label><input id="paidNow" type="number" inputmode="decimal" step="0.01" value="${draft.paidNow || ''}" placeholder="0.00"></div>
      </div>
      ${kind === 'purchase' ? `
      <div class="field">
        <label>صورة الفاتورة (اختياري)</label>
        <div class="photo-box" id="photobox">
          <div id="photoprev" class="muted">صوّر الفاتورة الورقية واحتفظ بيها مع الفاتورة — تبقى مرجع لو حصل خلاف على صنف أو سعر.</div>
          <div class="btn-row" style="justify-content:center; margin-top:8px">
            <button class="btn sm" id="takephoto">${ICON.camera} تصوير / اختيار صورة</button>
          </div>
          <input type="file" id="photofile" accept="image/*" capture="environment" style="display:none">
        </div>
      </div>` : ''}
    </div>

    <div class="card">
      <div class="card-h"><h2>الأصناف</h2><button class="btn sm" id="addline">+ سطر</button></div>
      ${unitsList}
      <div class="lines" id="lines"></div>
    </div>

    <div class="card">
      <div class="grid2">
        <div class="field"><label>خصم على الفاتورة</label><input id="discount" type="number" inputmode="decimal" step="0.01" value="${draft.discount || 0}"></div>
        <div class="field"><label>الإجمالي على الورق</label><input id="printed" type="number" inputmode="decimal" step="0.01" value="${draft.printedTotal || ''}" placeholder="اختياري">
          <div class="hint">لو كتبته، التطبيق يقارنه بمجموع السطور ويقولك الفرق.</div>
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
      <button class="btn primary" style="flex:1" id="save">حفظ الفاتورة</button>
      <button class="btn" id="cancel">إلغاء</button>
    </div>
  `;

  const linesHost = root.querySelector('#lines');

  const itemOptions = () => store.items.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar'))
    .map((it) => `<option value="${it.id}">${esc(it.name)}${it.code ? ' — ' + esc(it.code) : ''}</option>`).join('');

  function unitOptions(it, l) {
    if (!it) return `<option value="">—</option>`;
    const pack = Math.max(1, Number(it.packSize) || 1);
    const base = it.unit || 'وحدة';
    const cur = l.unit || base;
    let html = `<option value="${esc(base)}" data-f="1" ${cur === base ? 'selected' : ''}>${esc(base)}</option>`;
    if (pack > 1) html += `<option value="كرتونة" data-f="${pack}" ${cur === 'كرتونة' ? 'selected' : ''}>كرتونة (${pack})</option>`;
    return html;
  }

  function paintLines() {
    linesHost.innerHTML = draft.lines.map((l, i) => {
      const it = itemById(store, l.itemId);
      const val = lineValue({ qty: l.qty, [c.priceKey]: l[c.priceKey], disc: l.disc }, kind);
      return `<div class="line" data-i="${i}">
        <div class="lrow">
          <select data-f="itemId">
            <option value="">— اختار صنف —</option>
            ${itemOptions()}
          </select>
          <button class="del" data-del title="حذف السطر">×</button>
        </div>
        <div class="nums4">
          <div class="f"><label>الكمية</label><input data-f="qty" type="number" inputmode="decimal" step="1" value="${l.qty ?? ''}"></div>
          <div class="f"><label>الوحدة</label><select data-f="unit">${unitOptions(it, l)}</select></div>
          <div class="f"><label>${c.priceLabel}</label><input data-f="${c.priceKey}" type="number" inputmode="decimal" step="0.01" value="${l[c.priceKey] ?? ''}"></div>
          <div class="f"><label>خصم</label><input data-f="disc" type="number" inputmode="decimal" step="0.01" value="${l.disc || ''}" placeholder="0"></div>
        </div>
        <div class="tot"><span>الإجمالي <b>${money(val)}</b></span><span>${it && it.qty !== undefined ? (it.qty <= 0 ? '<b style="color:#b3261e">الرصيد ' + esc(withUnit(it.qty, it.unit)) + '</b>' : 'الرصيد ' + esc(withUnit(it.qty, it.unit))) : ''}</span></div>
      </div>`;
    }).join('');

    linesHost.querySelectorAll('.line').forEach((el, i) => {
      const sel = el.querySelector('[data-f="itemId"]');
      sel.value = draft.lines[i].itemId || '';
      sel.onchange = () => {
        draft.lines[i].itemId = sel.value;
        const it = itemById(store, sel.value);
        if (it) {
          const def = kind === 'purchase' ? it.cost : it.price;
          if (!draft.lines[i].unit) draft.lines[i].unit = it.unit || '';
          const pack = Math.max(1, Number(it.packSize) || 1);
          draft.lines[i].factor = draft.lines[i].unit === 'كرتونة' ? pack : 1;
          if (!draft.lines[i][c.priceKey] || draft.lines[i].autoPrice) {
            draft.lines[i][c.priceKey] = round2(def * draft.lines[i].factor);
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
        const it2 = itemById(store, draft.lines[i].itemId);
        if (it2 && draft.lines[i].autoPrice) {
          const base = kind === 'purchase' ? it2.cost : it2.price;
          draft.lines[i][c.priceKey] = round2(base * draft.lines[i].factor);
        }
        paintLines(); recalc();
      };
      el.querySelectorAll('input[data-f]').forEach((inp) => {
        inp.oninput = () => {
          const f = inp.dataset.f;
          if (f === 'unit') { draft.lines[i].unit = inp.value; return; }
          draft.lines[i][f] = num(inp.value);
          if (f === c.priceKey) draft.lines[i].autoPrice = false;
          const v = lineValue({ qty: draft.lines[i].qty, [c.priceKey]: draft.lines[i][c.priceKey], disc: draft.lines[i].disc }, kind);
          const tot = el.querySelector('.tot b');
          if (tot) tot.textContent = money(v);
          recalc();
        };
      });
      el.querySelector('[data-del]').onclick = () => {
        if (draft.lines.length === 1) { draft.lines[0] = { itemId: '', qty: 1, unit: '', [c.priceKey]: '', disc: 0 }; }
        else draft.lines.splice(i, 1);
        paintLines(); recalc();
      };
    });
  }

  function recalc() {
    const sum = linesTotal(draft, kind);
    const disc = num(root.querySelector('#discount').value);
    const net = round2(sum - disc);
    const printed = num(root.querySelector('#printed').value, 0);
    root.querySelector('#sumLines').textContent = money(sum);
    root.querySelector('#net').textContent = money(net);
    const bar = root.querySelector('#tbar');
    const diffEl = root.querySelector('#diff');
    if (printed > 0) {
      const d = round2(printed - net);
      diffEl.textContent = d === 0 ? 'مطابق ✓' : money(d);
      bar.className = 'totals-bar ' + (Math.abs(d) < 0.5 ? 'ok' : 'warn');
    } else {
      diffEl.textContent = '—';
      bar.className = 'totals-bar';
    }
  }

  root.querySelector('#addline').onclick = () => {
    if (!store.items.length) { toast('ضيف الأصناف الأول من قسم الأصناف', 'bad'); return; }
    draft.lines.push({ itemId: '', qty: 1, unit: '', [c.priceKey]: '', disc: 0 });
    paintLines(); recalc();
  };
  root.querySelector('#discount').oninput = () => { draft.discount = num(root.querySelector('#discount').value); recalc(); };
  root.querySelector('#printed').oninput = () => { draft.printedTotal = num(root.querySelector('#printed').value); recalc(); };
  root.querySelector('#no').oninput = (e) => { draft.no = e.target.value; };
  root.querySelector('#date').oninput = (e) => { draft.date = e.target.value; };
  root.querySelector('#note').oninput = (e) => { draft.note = e.target.value; };
  const repEl = root.querySelector('#rep');
  if (repEl) repEl.oninput = (e) => { draft.rep = e.target.value; };
  root.querySelector('#paidNow').oninput = (e) => { draft.paidNow = num(e.target.value); };
  root.querySelector('#party').onchange = (e) => { draft[c.partyKey] = e.target.value; };
  root.querySelector('#cancel').onclick = () => go(`#/${c.route}`);
  root.querySelector('#newparty').onclick = (e) => { e.preventDefault(); go(`#/parties/new?type=${c.partyType}`); };

  // صورة الفاتورة
  if (kind === 'purchase') {
    const fileInput = root.querySelector('#photofile');
    root.querySelector('#takephoto').onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      const blob = await shrinkImage(f, 1500, 0.72);
      const pid = draft.photoId || uid('photo');
      await putPhoto(pid, blob);
      draft.photoId = pid;
      const url = URL.createObjectURL(blob);
      root.querySelector('#photoprev').innerHTML = `<img src="${url}" alt="صورة الفاتورة"><div class="hint">اتحفظت — هتترفق بالفاتورة</div>`;
      toast('الصورة اتضافت');
    };
    if (draft.photoId) {
      getPhoto(draft.photoId).then((blob) => {
        if (blob) root.querySelector('#photoprev').innerHTML = `<img src="${URL.createObjectURL(blob)}" alt="صورة الفاتورة"><div class="hint">صورة محفوظة</div>`;
      });
    }
  }

  function copyLast() {
    const prev = coll(store, kind).slice().sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)))[0];
    if (!prev) { toast('مفيش فاتورة سابقة', 'bad'); return; }
    draft.lines = prev.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, unit: l.unit || '', [c.priceKey]: l[c.priceKey], disc: l.disc || 0 }));
    draft[c.partyKey] = prev[c.partyKey];
    draft.rep = prev.rep || '';
    draft.discount = 0;
    draft.printedTotal = '';
    draft.paidNow = '';
    draft.no = '';
    root.querySelector('#party').value = draft[c.partyKey] || '';
    root.querySelector('#printed').value = '';
    root.querySelector('#discount').value = 0;
    root.querySelector('#paidNow').value = '';
    if (root.querySelector('#rep')) root.querySelector('#rep').value = draft.rep;
    paintLines(); recalc();
    toast('اتنسخت سطور آخر فاتورة — عدّل الكميات');
  }

  root.querySelector('#save').onclick = async () => {
    const party = draft[c.partyKey];
    if (!party) { toast(`اختار ${c.partyLabel}`, 'bad'); return; }
    const clean = draft.lines.filter((l) => l.itemId && Number(l.qty) > 0);
    if (!clean.length) { toast('ضيف صنف واحد على الأقل بكمية', 'bad'); return; }
    if (kind === 'sale') {
      const over = clean.find((l) => {
        const it = itemById(store, l.itemId);
        return it && Number(l.qty) > Number(it.qty) + 0.001;
      });
      if (over) {
        const it = itemById(store, over.itemId);
        const ok = await confirmDialog(`بعت ${over.qty} من "${it.name}" والمتاح في الدفتر ${it.qty}. غالبًا فيه استلام مش مسجل. تحب تكمل؟`, { okLabel: 'أكمل' });
        if (!ok) return;
      }
    }
    const net = round2(linesTotal(draft, kind) - num(draft.discount));
    const printed = num(draft.printedTotal, 0);
    if (printed > 0 && Math.abs(printed - net) >= 0.5) {
      const ok = await confirmDialog(`مجموع السطور ${money(net)} والإجمالي على الورق ${money(printed)} — فرق ${money(printed - net)}. تحفظ زي ما هو؟ (هيتعلم عليه كفرق في الحسابات)`, { okLabel: 'احفظ' });
      if (!ok) return;
    }
    const payload = {
      ...draft,
      lines: clean.map((l) => ({
        itemId: l.itemId,
        qty: Number(l.qty),
        unit: (l.unit || '').trim(),
        factor: Number(l.factor) || 1,
        [c.priceKey]: Number(l[c.priceKey]) || 0,
        disc: Number(l.disc) || 0,
      })),
      discount: num(draft.discount),
      printedTotal: printed > 0 ? printed : null,
      paidNow: num(draft.paidNow) || 0,
      rep: String(draft.rep || '').trim(),
      no: String(draft.no || '').trim(),
      date: draft.date || todayISO(),
    };
    delete payload.autoPrice;
    const arr = coll(store, kind);
    let invId;
    if (existing) {
      invId = existing.id;
      const idx = arr.findIndex((x) => x.id === existing.id);
      arr[idx] = Object.assign({}, arr[idx], payload);
    } else {
      invId = uid(kind === 'purchase' ? 'pur' : 'sal');
      arr.push(Object.assign({}, payload, { id: invId, createdAt: new Date().toISOString() }));
    }
    // دفعة مربوطة بالفاتورة
    const payId = 'pay_inv_' + invId;
    const payIdx = store.payments.findIndex((p) => p.id === payId);
    if (payload.paidNow > 0) {
      const rec = {
        id: payId, date: payload.date, partyType: c.partyType, partyId: payload[c.partyKey],
        amount: payload.paidNow, method: 'cash', invoiceId: invId,
        note: 'مدفوع مع الفاتورة ' + (payload.no || ''), createdAt: new Date().toISOString(),
      };
      if (payIdx >= 0) store.payments[payIdx] = Object.assign({}, store.payments[payIdx], rec);
      else store.payments.push(rec);
    } else if (payIdx >= 0) {
      store.payments.splice(payIdx, 1);
    }
    recomputeStock(store); commit();
    toast('اتحفظت');
    go(`#/${c.route}/${invId}`);
  };

  paintLines(); recalc();
}

export function detail(root, ctx, kind, id) {
  const { store, go, commit } = ctx;
  const c = CFG[kind];
  const inv = coll(store, kind).find((x) => x.id === id);
  if (!inv) { go(`#/${c.route}`); return; }
  const p = partyById(store, c.partyType, inv[c.partyKey]);
  const net = invoiceNet(inv, kind);
  const total = invoiceTotalField(inv, kind);
  const printed = Number(inv.printedTotal) || 0;
  const mismatch = printed > 0 && Math.abs(printed - net) >= 0.5;
  const ledger = p ? partyLedger(store, c.partyType, p.id) : null;
  const invRow = ledger ? ledger.invoices.find((x) => x.id === inv.id) : null;

  setTopbar({
    title: `${c.one} ${inv.no || ''}`.trim(),
    sub: fmtDate(inv.date),
    back: true,
    onBack: () => go(`#/${c.route}`),
    actions: [{ act: 'edit', label: 'تعديل', onClick: () => go(`#/${c.route}/${inv.id}/edit`) }],
  });

  root.innerHTML = `
    <div class="card">
      <div class="row" style="border-bottom:1px solid var(--line)">
        <div class="grow"><div class="t">${esc(p ? p.name : 'طرف محذوف')}</div><div class="s">${c.partyLabel}${inv.rep ? ' · مندوب: ' + esc(inv.rep) : ''}</div></div>
        ${invRow ? (invRow.remaining > 0 ? badge('متبقي ' + money(invRow.remaining), 'warn') : badge('مسددة', 'ok')) : ''}
      </div>
      ${mismatch ? `<div class="notice bad" style="margin:10px 0 0">${ICON.alert}<div>مجموع السطور ${money(net)} والإجمالي المسجل ${money(printed)} — فرق <b>${money(printed - net)}</b>. ده من أسباب العجز.</div></div>` : ''}
      <div style="margin-top:10px">
        ${inv.lines.map((l) => {
          const it = itemById(store, l.itemId);
          return `<div class="row">
            <div class="grow"><div class="t">${esc(it ? it.name : 'صنف محذوف')}</div><div class="s">${esc(withUnit(l.qty, l.unit || (it ? it.unit : '')))} × ${money(l[c.priceKey])}${Number(l.disc) ? ' − خصم ' + money(l.disc) : ''}</div></div>
            <div class="amount">${money(lineValue(l, kind))}</div>
          </div>`;
        }).join('')}
      </div>
      <div class="divider"></div>
      <div class="row" style="border:0"><div class="grow s">مجموع السطور</div><div class="amount">${money(linesTotal(inv, kind))}</div></div>
      ${Number(inv.discount) ? `<div class="row" style="border:0"><div class="grow s">خصم على الفاتورة</div><div class="amount">-${money(inv.discount)}</div></div>` : ''}
      <div class="row" style="border:0"><div class="grow"><b>الإجمالي</b></div><div class="amount" style="font-size:18px">${money(total)}</div></div>
      ${Number(inv.paidNow) ? `<div class="row" style="border:0"><div class="grow s">مدفوع مع الفاتورة</div><div class="amount">${money(inv.paidNow)}</div></div>` : ''}
      ${inv.note ? `<div class="muted" style="margin-top:6px">${esc(inv.note)}</div>` : ''}
    </div>

    <div id="photo"></div>

    <div class="btn-row" style="margin-bottom:12px">
      <button class="btn" style="flex:1" id="print">${ICON.print} طباعة</button>
      <button class="btn danger" id="del">حذف</button>
    </div>
  `;

  if (inv.photoId) {
    getPhoto(inv.photoId).then((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      root.querySelector('#photo').innerHTML = `<div class="card"><div class="card-h"><h2>صورة الفاتورة</h2></div><img src="${url}" style="width:100%; border-radius:10px; cursor:zoom-in" id="pimg"></div>`;
      root.querySelector('#pimg').onclick = () => {
        openSheet(`<h2>صورة الفاتورة</h2><img src="${url}" style="width:100%; border-radius:10px">`);
      };
    });
  }

  root.querySelector('#print').onclick = () => printInvoice(store, kind, inv, p, c);
  root.querySelector('#del').onclick = async () => {
    if (!(await confirmDialog('تحذف الفاتورة؟ المخزون والحساب هيتظبطوا تاني.', { okLabel: 'حذف', danger: true }))) return;
    const arr = coll(store, kind);
    const idx = arr.findIndex((x) => x.id === inv.id);
    arr.splice(idx, 1);
    store.payments = store.payments.filter((x) => x.id !== 'pay_inv_' + inv.id);
    if (inv.photoId) delPhoto(inv.photoId).catch(() => {});
    recomputeStock(store); commit();
    toast('اتحذفت');
    go(`#/${c.route}`);
  };
}

const PRINT_CSS = `
  *{box-sizing:border-box}
  body{font-family:"Noto Naskh Arabic",Tahoma,Arial,sans-serif;color:#000;margin:0;padding:10px 12px;width:100%;max-width:780px}
  .brand{text-align:center;font-size:20px;font-weight:700;margin:2px 0 6px}
  .sub{text-align:center;font-size:13px;margin-bottom:6px}
  .kv{display:flex;justify-content:space-between;font-size:13px;padding:3px 0;border-bottom:1px dotted #999}
  .kv b{font-weight:700}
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

function printDoc(title, inner) {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}</style></head><body>${inner}</body></html>`);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 450);
}

const f2 = (n) => (Number(n) || 0).toFixed(2);

function printInvoice(store, kind, inv, party, c) {
  if (kind === 'sale') return printSale(store, inv, party);
  return printPurchase(store, inv, party);
}

// شكل فاتورة البيع: كود / اسم الصنف / الكمية / السعر / الخصم / الإجمالي
function printSale(store, inv, party) {
  const rows = inv.lines.map((l) => {
    const it = itemById(store, l.itemId);
    return `<tr>
      <td class="num">${esc(it ? it.code || '' : '')}</td>
      <td class="name">${esc(it ? it.name : '')}</td>
      <td class="num">${f2(l.qty)}</td>
      <td class="num">${f2(l.price)}</td>
      <td class="num">${f2(l.disc || 0)}</td>
      <td class="num">${f2(lineValue(l, 'sale'))}</td>
    </tr>`;
  }).join('');
  const net = invoiceTotalField(inv, 'sale');
  const paid = Number(inv.paidNow) || 0;
  const inner = `
    <div class="brand">${esc(store.settings.businessName || '')}</div>
    <div class="kv"><span>رقم الفاتوره/${esc(inv.no || '')}</span><span>التاريخ /${fmtDate(inv.date)}</span></div>
    <div class="kv"><span>اسم العميل /${esc(party ? party.name : '')}</span><span></span></div>
    <table>
      <thead><tr><th>كود</th><th>اسم الصنف</th><th>الكمية</th><th>السعر</th><th>الخصم</th><th>الإجمالي</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="grand"><span>اجمالى الفاتورة:</span><span>${f2(net)}</span></div>
    ${paid > 0 ? `<div class="kv" style="margin-top:6px"><span>المدفوع /${f2(paid)}</span><span>المتبقي /${f2(net - paid)}</span></div>` : ''}
    <div class="foot">شكرًا لتعاملكم معنا</div>`;
  printDoc(`فاتورة ${inv.no || ''}`, inner);
}

// شكل فاتورة المورد: اسم الصنف / الكمية / الوحدة / السعر / الإجمالي + الحساب الجاري
function printPurchase(store, inv, party) {
  const rows = inv.lines.map((l) => {
    const it = itemById(store, l.itemId);
    return `<tr>
      <td class="name">${esc(it ? it.name : '')}</td>
      <td class="num">${f2(l.qty)}</td>
      <td>${esc(l.unit || (it ? it.unit : '') || '')}</td>
      <td class="num">${f2(l.cost)}</td>
      <td class="num">${f2(lineValue(l, 'purchase'))}</td>
    </tr>`;
  }).join('');
  const prev = party ? supplierBalanceBefore(store, party.id, inv) : 0;
  const current = linesTotal(inv, 'purchase');
  const disc = Number(inv.discount) || 0;
  const grand = round2(prev + current - disc);
  const paid = Number(inv.paidNow) || 0;
  const remaining = round2(grand - paid);
  // كميات مجمعة لكل وحدة — مش بنجمع كرتونة مع قطعة
  const byUnit = new Map();
  inv.lines.forEach((l) => {
    const it = itemById(store, l.itemId);
    const u = l.unit || (it ? it.unit : '') || 'وحدة';
    byUnit.set(u, round2((byUnit.get(u) || 0) + (Number(l.qty) || 0)));
  });
  const qtyLine = [...byUnit.entries()].map(([u, q]) => withUnit(q, u)).join(' · ');
  const inner = `
    <div class="brand">${esc(party ? party.name : '')}</div>
    <div class="sub">مبيعات</div>
    <div class="kv"><span>تاريخ الفاتورة</span><span>${fmtDate(inv.date)}</span></div>
    <div class="kv"><span>رقم الفاتورة</span><span>${esc(inv.no || '')}</span></div>
    <div class="kv"><span>اسم العميل</span><span>${esc(store.settings.businessName || '')}</span></div>
    ${inv.rep ? `<div class="kv"><span>المندوب</span><span>${esc(inv.rep)}</span></div>` : ''}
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
  printDoc(`فاتورة ${inv.no || ''}`, inner);
}

// تصغير الصورة قبل التخزين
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
