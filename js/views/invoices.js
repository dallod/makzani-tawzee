import { esc, money, fmtDate, todayISO, num, round2, uid } from '../util.js';
import {
  invoiceNet, linesTotal, lineValue, invoiceTotalField, partyById, itemById,
  recomputeStock, partyLedger,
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
    const p = partyById(store, c.partyType, inv[ c.partyKey ]);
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
    lines: [], discount: 0, printedTotal: '', note: '', photoId: null, createdAt: null,
  };
  if (!draft.lines.length && !existing) draft.lines.push({ itemId: '', qty: 1, [c.priceKey]: '' });

  setTopbar({
    title: existing ? 'تعديل ' + c.one : c.one + ' جديدة',
    back: true,
    onBack: () => go(`#/${c.route}`),
    actions: existing ? [] : [{ act: 'copy', label: 'نسخ آخر فاتورة', onClick: copyLast }],
  });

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
        <div class="field"><label>رقم الفاتورة</label><input id="no" value="${esc(draft.no || '')}" inputmode="numeric" placeholder="2841"></div>
        <div class="field"><label>التاريخ</label><input id="date" type="date" value="${draft.date || todayISO()}"></div>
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

  function paintLines() {
    linesHost.innerHTML = draft.lines.map((l, i) => {
      const it = itemById(store, l.itemId);
      const val = lineValue({ qty: l.qty, [c.priceKey]: l[c.priceKey] }, kind);
      return `<div class="line" data-i="${i}">
        <div class="lrow">
          <select data-f="itemId">
            <option value="">— اختار صنف —</option>
            ${itemOptions()}
          </select>
          <button class="del" data-del title="حذف السطر">×</button>
        </div>
        <div class="nums">
          <div class="f"><label>الكمية</label><input data-f="qty" type="number" inputmode="decimal" step="1" value="${l.qty ?? ''}"></div>
          <div class="f"><label>${c.priceLabel}</label><input data-f="${c.priceKey}" type="number" inputmode="decimal" step="0.01" value="${l[c.priceKey] ?? ''}"></div>
          <div class="f"><label>الإجمالي</label><input value="${money(val)}" readonly tabindex="-1" style="background:#f3f6f4; color:#4a5a54"></div>
        </div>
        ${it && it.qty !== undefined ? `<div class="tot"><span>${it.qty <= 0 ? '<b style="color:#b3261e">الرصيد ' + it.qty + '</b>' : 'الرصيد الحالي ' + it.qty}</span><span>${esc(it.unit || '')}</span></div>` : ''}
      </div>`;
    }).join('');
    // restore selects
    linesHost.querySelectorAll('.line').forEach((el, i) => {
      const sel = el.querySelector('[data-f="itemId"]');
      sel.value = draft.lines[i].itemId || '';
      sel.onchange = () => {
        draft.lines[i].itemId = sel.value;
        const it = itemById(store, sel.value);
        if (it) {
          const def = kind === 'purchase' ? it.cost : it.price;
          if (!draft.lines[i][c.priceKey] || draft.lines[i].autoPrice) {
            draft.lines[i][c.priceKey] = def;
            draft.lines[i].autoPrice = true;
          }
        }
        paintLines(); recalc();
      };
      el.querySelectorAll('input[data-f]').forEach((inp) => {
        inp.oninput = () => {
          const f = inp.dataset.f;
          draft.lines[i][f] = num(inp.value);
          if (f === c.priceKey) draft.lines[i].autoPrice = false;
          const v = lineValue({ qty: draft.lines[i].qty, [c.priceKey]: draft.lines[i][c.priceKey] }, kind);
          const totInp = el.querySelectorAll('input')[2];
          if (totInp) totInp.value = money(v);
          recalc();
        };
      });
      el.querySelector('[data-del]').onclick = () => {
        if (draft.lines.length === 1) { draft.lines[0] = { itemId: '', qty: 1, [c.priceKey]: '' }; }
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
    draft.lines.push({ itemId: '', qty: 1, [c.priceKey]: '' });
    paintLines(); recalc();
  };
  root.querySelector('#discount').oninput = () => { draft.discount = num(root.querySelector('#discount').value); recalc(); };
  root.querySelector('#printed').oninput = () => { draft.printedTotal = num(root.querySelector('#printed').value); recalc(); };
  root.querySelector('#no').oninput = (e) => { draft.no = e.target.value; };
  root.querySelector('#date').oninput = (e) => { draft.date = e.target.value; };
  root.querySelector('#note').oninput = (e) => { draft.note = e.target.value; };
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
    draft.lines = prev.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, [c.priceKey]: l[c.priceKey] }));
    draft[c.partyKey] = prev[c.partyKey];
    draft.discount = 0;
    draft.printedTotal = '';
    draft.no = '';
    root.querySelector('#party').value = draft[c.partyKey] || '';
    root.querySelector('#printed').value = '';
    root.querySelector('#discount').value = 0;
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
      lines: clean.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), [c.priceKey]: Number(l[c.priceKey]) || 0 })),
      discount: num(draft.discount),
      printedTotal: printed > 0 ? printed : null,
      no: String(draft.no || '').trim(),
      date: draft.date || todayISO(),
    };
    delete payload.autoPrice;
    const arr = coll(store, kind);
    if (existing) {
      const idx = arr.findIndex((x) => x.id === existing.id);
      arr[idx] = Object.assign({}, arr[idx], payload);
      recomputeStock(store); commit();
      toast('اتعدّلت');
      go(`#/${c.route}/${existing.id}`);
    } else {
      const inv = Object.assign({}, payload, { id: uid(kind === 'purchase' ? 'pur' : 'sal'), createdAt: new Date().toISOString() });
      arr.push(inv);
      recomputeStock(store); commit();
      toast('اتحفظت');
      go(`#/${c.route}/${inv.id}`);
    }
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
        <div class="grow"><div class="t">${esc(p ? p.name : 'طرف محذوف')}</div><div class="s">${c.partyLabel}</div></div>
        ${invRow ? (invRow.remaining > 0 ? badge('متبقي ' + money(invRow.remaining), 'warn') : badge('مسددة', 'ok')) : ''}
      </div>
      ${mismatch ? `<div class="notice bad" style="margin:10px 0 0">${ICON.alert}<div>مجموع السطور ${money(net)} والإجمالي المسجل ${money(printed)} — فرق <b>${money(printed - net)}</b>. ده من أسباب العجز.</div></div>` : ''}
      <div style="margin-top:10px">
        ${inv.lines.map((l) => {
          const it = itemById(store, l.itemId);
          return `<div class="row">
            <div class="grow"><div class="t">${esc(it ? it.name : 'صنف محذوف')}</div><div class="s">${l.qty} × ${money(l[c.priceKey])} ${esc(it ? it.unit || '' : '')}</div></div>
            <div class="amount">${money(lineValue(l, kind))}</div>
          </div>`;
        }).join('')}
      </div>
      <div class="divider"></div>
      <div class="row" style="border:0"><div class="grow s">مجموع السطور</div><div class="amount">${money(linesTotal(inv, kind))}</div></div>
      ${Number(inv.discount) ? `<div class="row" style="border:0"><div class="grow s">خصم</div><div class="amount">-${money(inv.discount)}</div></div>` : ''}
      <div class="row" style="border:0"><div class="grow"><b>الإجمالي</b></div><div class="amount" style="font-size:18px">${money(total)}</div></div>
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
        const s = openSheet(`<h2>صورة الفاتورة</h2><img src="${url}" style="width:100%; border-radius:10px">`);
      };
    });
  }

  root.querySelector('#print').onclick = () => printInvoice(store, kind, inv, p, c);
  root.querySelector('#del').onclick = async () => {
    if (!(await confirmDialog('تحذف الفاتورة؟ المخزون والحساب هيتظبطوا تاني.', { okLabel: 'حذف', danger: true }))) return;
    const arr = coll(store, kind);
    const idx = arr.findIndex((x) => x.id === inv.id);
    arr.splice(idx, 1);
    if (inv.photoId) delPhoto(inv.photoId).catch(() => {});
    recomputeStock(store); commit();
    toast('اتحذفت');
    go(`#/${c.route}`);
  };
}

function printInvoice(store, kind, inv, party, c) {
  const rows = inv.lines.map((l, i) => {
    const it = itemById(store, l.itemId);
    return `<tr><td>${i + 1}</td><td>${esc(it ? it.name : '')}</td><td>${esc(it ? it.unit || '' : '')}</td><td>${l.qty}</td><td>${money(l[c.priceKey])}</td><td>${money(lineValue(l, kind))}</td></tr>`;
  }).join('');
  const w = window.open('', '_blank');
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>${c.one} ${esc(inv.no || '')}</title>
  <style>body{font-family:"Noto Naskh Arabic",Tahoma,Arial,sans-serif;padding:22px;color:#111}
  h1{font-size:19px;margin:0 0 2px} .m{font-size:13px;color:#444;margin-bottom:14px}
  table{width:100%;border-collapse:collapse;font-size:13px} th,td{border:1px solid #999;padding:6px;text-align:center}
  th{background:#eee} .tot{margin-top:12px;font-size:15px;font-weight:700;text-align:left}</style></head><body>
  <h1>${esc(store.settings.businessName || '')}</h1>
  <div class="m">${c.one} ${esc(inv.no || '')} · ${fmtDate(inv.date)} · ${c.partyLabel}: ${esc(party ? party.name : '')}</div>
  <table><thead><tr><th>#</th><th>الصنف</th><th>الوحدة</th><th>الكمية</th><th>${c.priceLabel}</th><th>الإجمالي</th></tr></thead><tbody>${rows}</tbody></table>
  <div class="tot">الإجمالي: ${money(invoiceTotalField(inv, kind))} ج.م</div>
  </body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 400);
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
