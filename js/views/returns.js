import { esc, money, fmtDate, todayISO, num, round2, uid, withUnit } from '../util.js';
import { productById, partyById, unitOf, unitPriceOf, factorOf, returnTotal, rebuildStock, DEFAULT_WAREHOUSE } from '../logic.js';
import { setTopbar, emptyState, confirmDialog, toast, badge, ICON } from '../ui.js';
import { recordReturn, deleteReturn } from '../db.js';

export function list(root, ctx, params) {
  const { store, go } = ctx;
  let customerId = params.get('customer') || '';
  let type = params.get('type') || '';

  const paint = () => {
    let docs = store.returns.slice();
    if (customerId) docs = docs.filter((r) => r.customerId === customerId);
    if (type) docs = docs.filter((r) => r.type === type);
    docs.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const total = round2(docs.reduce((s, r) => s + returnTotal(r, store), 0));

    setTopbar({ title: 'المرتجعات', sub: `${docs.length} مرتجع · ${money(total)} ج.م`, actions: [{ act: 'add', label: '+ مرتجع', onClick: () => go('#/returns/new') }] });

    root.innerHTML = `
      <div class="grid2" style="margin-bottom:10px">
        <div class="field" style="margin:0"><label>التاجر</label>
          <select id="fc"><option value="">كل التجار</option>${store.customers.map((c) => `<option value="${c.id}" ${customerId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        </div>
        <div class="field" style="margin:0"><label>النوع</label>
          <select id="ft"><option value="">الكل</option><option value="normal" ${type === 'normal' ? 'selected' : ''}>مرتجع عادي</option><option value="expiry" ${type === 'expiry' ? 'selected' : ''}>انتهاء صلاحية</option></select>
        </div>
      </div>
      ${docs.length ? `<div class="card tight">${docs.map((r) => {
        const c = partyById(store, 'customer', r.customerId);
        return `<div class="row link" data-go="#/returns/${r.id}">
          <div class="grow">
            <div class="t">${esc(c ? c.name : 'تاجر محذوف')} ${r.type === 'expiry' ? badge('صلاحية', 'bad') : badge('عادي', 'info')}</div>
            <div class="s">مرتجع ${esc(r.no || '')} · ${fmtDate(r.date)} · ${r.lines.length} سطر${r.refunded ? ' · رد نقدي ' + money(r.refunded) : ''}</div>
          </div>
          <div class="amount">${money(returnTotal(r, store))}</div>
        </div>`;
      }).join('')}</div>` : `<div class="card">${emptyState('↩️', 'مفيش مرتجعات', 'المرتجع العادي بيرجع للمخزون، ومرتجع انتهاء الصلاحية بيتعزل في التالف.', `<button class="btn primary" data-go="#/returns/new">مرتجع جديد</button>`)}</div>`}`;

    root.querySelector('#fc').onchange = (e) => { customerId = e.target.value; paint(); };
    root.querySelector('#ft').onchange = (e) => { type = e.target.value; paint(); };
    root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  };
  paint();
}

export function form(root, ctx, id, params) {
  const { store, go, commit } = ctx;
  const existing = id ? store.returns.find((x) => x.id === id) : null;
  const draft = existing ? JSON.parse(JSON.stringify(existing)) : {
    id: null, no: String(store.returns.length + 1), date: todayISO(),
    customerId: params.get('customer') || '', type: 'normal', lines: [], note: '', refunded: 0,
    warehouseId: DEFAULT_WAREHOUSE,
  };
  draft.lines = draft.lines || [];
  if (!draft.lines.length) draft.lines.push({ id: uid('rl'), productId: '', unit: '', factor: 1, qty: '', unitPrice: '', disc: 0, expiry: '' });

  setTopbar({ title: existing ? 'تعديل مرتجع' : 'مرتجع جديد', back: true, onBack: () => go('#/returns') });

  root.innerHTML = `
    <div class="card">
      <div class="field"><label>التاجر</label>
        <select id="party"><option value="">— اختار التاجر —</option>
          ${store.customers.map((c) => `<option value="${c.id}" ${draft.customerId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label>نوع المرتجع</label>
        <div class="seg" id="typeseg">
          <button data-type="normal" class="${draft.type === 'normal' ? 'on' : ''}">مرتجع عادي</button>
          <button data-type="expiry" class="${draft.type === 'expiry' ? 'on' : ''}">انتهاء صلاحية</button>
        </div>
        <div class="hint" id="typehint"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>التاريخ</label><input id="date" type="date" value="${draft.date || todayISO()}"></div>
        <div class="field"><label>رد نقدي للتاجر</label><input id="refunded" type="number" inputmode="decimal" step="0.01" value="${draft.refunded || ''}" placeholder="0.00"></div>
      </div>
    </div>

    <div class="card">
      <div class="card-h"><h2>الأصناف المرتجعة</h2><button class="btn sm" id="addline">+ سطر</button></div>
      <div class="lines" id="lines"></div>
    </div>

    <div class="card">
      <div class="field"><label>ملاحظات</label><input id="note" value="${esc(draft.note || '')}"></div>
    </div>

    <div class="totals-bar" id="tbar">
      <div><div class="b">قيمة المرتجع</div><div class="v" id="sumLines">0.00</div></div>
      <div class="mid"><div class="b">رد نقدي</div><div class="v" id="refv">0.00</div></div>
      <div style="text-align:left"><div class="b">صافي الخصم من الحساب</div><div class="v" id="net">0.00</div></div>
    </div>

    <div class="btn-row" style="margin-bottom:14px">
      <button class="btn primary" style="flex:1" id="save">حفظ المرتجع</button>
      <button class="btn" id="cancel">إلغاء</button>
    </div>`;

  const linesHost = root.querySelector('#lines');
  const productOptions = () => store.products.slice().sort((a, b) => a.name.localeCompare(b.name, 'ar'))
    .map((p) => `<option value="${p.id}">${esc(p.name)}${p.code ? ' — ' + esc(p.code) : ''}</option>`).join('');
  const unitOptions = (p, l) => {
    if (!p) return '<option value="">—</option>';
    return (p.units || []).map((u) => `<option value="${esc(u.name)}" data-f="${u.factor}" ${(l.unit || p.baseUnit) === u.name ? 'selected' : ''}>${esc(u.name)}${u.factor > 1 ? ' (' + u.factor + ')' : ''}</option>`).join('');
  };

  const paintType = () => {
    root.querySelectorAll('[data-type]').forEach((b) => b.classList.toggle('on', b.dataset.type === draft.type));
    root.querySelector('#typehint').textContent = draft.type === 'expiry'
      ? 'الصلاحية: البضاعة مش بترجع للمخزون القابل للبيع — بتتعزل في التالف/المنتهي.'
      : 'عادي: البضاعة بترجع للمخزون القابل للبيع.';
  };

  function paintLines() {
    linesHost.innerHTML = draft.lines.map((l, i) => {
      const p = productById(store, l.productId);
      const val = round2((Number(l.qty) || 0) * (Number(l.unitPrice) || unitPriceOf(l, p)) - (Number(l.disc) || 0));
      return `<div class="line" data-i="${i}">
        <div class="lrow">
          <select data-f="productId"><option value="">— اختار صنف —</option>${productOptions()}</select>
          <button class="del" data-del>×</button>
        </div>
        <div class="nums4" style="grid-template-columns:.9fr 1fr 1fr .8fr">
          <div class="f"><label>الوحدة</label><select data-f="unit">${unitOptions(p, l)}</select></div>
          <div class="f"><label>الكمية</label><input data-f="qty" type="number" inputmode="decimal" step="1" value="${l.qty ?? ''}"></div>
          <div class="f"><label>سعر الوحدة</label><input data-f="unitPrice" type="number" inputmode="decimal" step="0.01" value="${l.unitPrice ?? ''}"></div>
          <div class="f"><label>خصم</label><input data-f="disc" type="number" inputmode="decimal" step="0.01" value="${l.disc || ''}" placeholder="0"></div>
        </div>
        <div class="tot"><span>الإجمالي <b>${money(val)}</b></span><span>${p ? 'المتاح ' + esc(withUnit(p.qty, p.baseUnit)) : ''}</span></div>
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
            draft.lines[i].unitPrice = unitOf(p, p.baseUnit).price;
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
        if (p && draft.lines[i].autoPrice) draft.lines[i].unitPrice = unitOf(p, unitSel.value).price;
        paintLines(); recalc();
      };
      el.querySelectorAll('input[data-f]').forEach((inp) => {
        inp.oninput = () => {
          draft.lines[i][inp.dataset.f] = num(inp.value);
          if (inp.dataset.f === 'unitPrice') draft.lines[i].autoPrice = false;
          const p2 = productById(store, draft.lines[i].productId);
          const tot = el.querySelector('.tot b');
          if (tot) tot.textContent = money(round2((Number(draft.lines[i].qty) || 0) * (Number(draft.lines[i].unitPrice) || unitPriceOf(draft.lines[i], p2)) - (Number(draft.lines[i].disc) || 0)));
          recalc();
        };
      });
      el.querySelector('[data-del]').onclick = () => {
        if (draft.lines.length === 1) draft.lines[0] = { id: uid('rl'), productId: '', unit: '', factor: 1, qty: '', unitPrice: '', disc: 0 };
        else draft.lines.splice(i, 1);
        paintLines(); recalc();
      };
    });
  }

  function recalc() {
    const sum = round2(draft.lines.reduce((s, l) => s + round2((Number(l.qty) || 0) * (Number(l.unitPrice) || unitPriceOf(l, productById(store, l.productId))) - (Number(l.disc) || 0)), 0));
    const ref = num(root.querySelector('#refunded').value);
    root.querySelector('#sumLines').textContent = money(sum);
    root.querySelector('#refv').textContent = money(ref);
    root.querySelector('#net').textContent = money(round2(sum - ref));
  }

  root.querySelectorAll('[data-type]').forEach((b) => (b.onclick = () => { draft.type = b.dataset.type; paintType(); }));
  root.querySelector('#addline').onclick = () => { draft.lines.push({ id: uid('rl'), productId: '', unit: '', factor: 1, qty: '', unitPrice: '', disc: 0 }); paintLines(); recalc(); };
  root.querySelector('#date').oninput = (e) => { draft.date = e.target.value; };
  root.querySelector('#refunded').oninput = (e) => { draft.refunded = num(e.target.value); recalc(); };
  root.querySelector('#note').oninput = (e) => { draft.note = e.target.value; };
  root.querySelector('#party').onchange = (e) => { draft.customerId = e.target.value; };
  root.querySelector('#cancel').onclick = () => go('#/returns');

  root.querySelector('#save').onclick = async () => {
    if (!draft.customerId) { toast('اختار التاجر', 'bad'); return; }
    const clean = draft.lines.filter((l) => l.productId && Number(l.qty) > 0);
    if (!clean.length) { toast('ضيف صنف بكمية', 'bad'); return; }
    const sum = round2(clean.reduce((s, l) => s + round2((Number(l.qty) || 0) * (Number(l.unitPrice) || unitPriceOf(l, productById(store, l.productId))) - (Number(l.disc) || 0)), 0));
    const ref = num(draft.refunded);
    if (ref > sum + 0.01) { toast('الرد النقدي أكبر من قيمة المرتجع', 'bad'); return; }
    if (existing) {
      deleteReturn(existing.id);
    }
    recordReturn({
      date: draft.date || todayISO(), customerId: draft.customerId, type: draft.type,
      lines: clean.map((l) => ({
        id: l.id || uid('rl'), productId: l.productId, unit: l.unit || '',
        factor: Number(l.factor) || 1, qty: Number(l.qty),
        unitPrice: Number(l.unitPrice) || 0, disc: Number(l.disc) || 0,
      })),
      note: draft.note || '', refunded: ref,
    });
    rebuildStock(store); commit();
    toast(draft.type === 'expiry' ? 'اتسجل مرتجع صلاحية — للعزل في التالف' : 'اتسجل مرتجع — رجع للمخزون');
    go('#/returns');
  };

  paintType(); paintLines(); recalc();
}

export function detail(root, ctx, id) {
  const { store, go, commit } = ctx;
  const r = store.returns.find((x) => x.id === id);
  if (!r) { go('#/returns'); return; }
  const c = partyById(store, 'customer', r.customerId);

  setTopbar({ title: 'مرتجع ' + (r.no || ''), sub: fmtDate(r.date), back: true, onBack: () => go('#/returns') });

  root.innerHTML = `
    <div class="card">
      <div class="row" style="border-bottom:1px solid var(--line)">
        <div class="grow"><div class="t">${esc(c ? c.name : 'تاجر محذوف')}</div><div class="s">${r.type === 'expiry' ? 'انتهاء صلاحية — معزول في التالف' : 'مرتجع عادي — رجع للمخزون'}</div></div>
        ${r.type === 'expiry' ? badge('صلاحية', 'bad') : badge('عادي', 'info')}
      </div>
      <div style="margin-top:10px">
        ${r.lines.map((l) => {
          const p = productById(store, l.productId);
          return `<div class="row">
            <div class="grow"><div class="t">${esc(p ? p.name : 'صنف محذوف')}</div>
            <div class="s">${esc(withUnit(l.qty, l.unit))} × ${money(unitPriceOf(l, p))}${Number(l.disc) ? ' − خصم ' + money(l.disc) : ''}</div></div>
            <div class="amount">${money(round2((Number(l.qty) || 0) * unitPriceOf(l, p) - (Number(l.disc) || 0)))}</div>
          </div>`;
        }).join('')}
      </div>
      <div class="divider"></div>
      <div class="row" style="border:0"><div class="grow"><b>قيمة المرتجع</b></div><div class="amount" style="font-size:17px">${money(returnTotal(r, store))}</div></div>
      ${Number(r.refunded) ? `<div class="row" style="border:0"><div class="grow s">رد نقدي للتاجر</div><div class="amount">${money(r.refunded)}</div></div>` : ''}
      ${r.note ? `<div class="muted" style="margin-top:6px">${esc(r.note)}</div>` : ''}
    </div>
    <div class="btn-row" style="margin-bottom:12px">
      <button class="btn" style="flex:1" data-go="#/returns/${r.id}/edit">تعديل</button>
      <button class="btn danger" id="del">حذف</button>
    </div>`;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelector('#del').onclick = async () => {
    if (!(await confirmDialog('تحذف المرتجع؟ المخزون والحساب هيتظبطوا.', { okLabel: 'حذف', danger: true }))) return;
    deleteReturn(r.id); rebuildStock(store); commit(); toast('اتحذف'); go('#/returns');
  };
}
