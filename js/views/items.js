import { esc, money, qty as fq, num, round2, withUnit, uid } from '../util.js';
import { productById, rebuildStock, DEFAULT_WAREHOUSE } from '../logic.js';
import { setTopbar, emptyState, confirmDialog, toast, badge } from '../ui.js';

export function list(root, ctx) {
  const { store, go } = ctx;
  setTopbar({
    title: 'الأصناف',
    sub: `${store.products.length} صنف · قيمة المخزون ${money(store.products.reduce((s, p) => s + p.qty * p.cost, 0))} ج.م`,
    actions: [{ act: 'add', label: '+ صنف', onClick: () => go('#/products/new') }],
  });

  root.innerHTML = `
    <div class="field" style="margin-bottom:10px">
      <input id="q" type="search" placeholder="دوّر بالاسم أو الكود…" autocomplete="off">
    </div>
    <div id="list"></div>`;

  const paint = (term = '') => {
    const t = term.trim().toLowerCase();
    const items = store.products.filter((p) => !t || p.name.toLowerCase().includes(t) || String(p.code || '').includes(t));
    const host = root.querySelector('#list');
    if (!items.length) {
      host.innerHTML = `<div class="card">${emptyState('📦', t ? 'مفيش نتائج' : 'لسه مفيش أصناف', t ? 'جرّب كلمة تانية.' : 'ضيف أصنافك مرة واحدة، وبعدها الإدخال يبقى سريع.', `<button class="btn primary" data-go="#/products/new">إضافة صنف</button>`)}</div>`;
      host.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
      return;
    }
    host.innerHTML = `<div class="card tight">${items.map((p) => {
      const low = Number(p.minQty || 0) > 0 && Number(p.qty) <= Number(p.minQty);
      const unitList = (p.units || []).map((u) => u.name).join(' / ');
      return `<div class="row link" data-go="#/products/${p.id}">
        <div class="grow">
          <div class="t">${esc(p.name)}</div>
          <div class="s">${esc(p.code || '—')} · ${esc(unitList)} · بيع ${money(p.price)} / شراء ${money(p.cost)}</div>
        </div>
        <div style="text-align:left">
          <div class="amount ${low ? 'amount-neg' : ''}">${fq(p.qty)}</div>
          <div class="tag">${low ? badge('تحت الحد', 'bad') : badge('متاح', 'ok')}</div>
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
  const p = id ? productById(store, id) : null;
  const draft = p ? JSON.parse(JSON.stringify(p)) : {
    id: null, name: '', code: '', baseUnit: 'قطعة',
    units: [{ name: 'قطعة', factor: 1, price: '', cost: '' }],
    minQty: 0, opening: 0, expiryDays: '', warehouseId: DEFAULT_WAREHOUSE,
  };
  if (!draft.units || !draft.units.length) draft.units = [{ name: draft.baseUnit || 'قطعة', factor: 1, price: '', cost: '' }];

  setTopbar({ title: p ? 'تعديل صنف' : 'صنف جديد', back: true, onBack: () => go('#/products') });

  const paintUnits = () => {
    root.querySelector('#units').innerHTML = draft.units.map((u, i) => `
      <div class="line" data-i="${i}">
        <div class="nums4" style="grid-template-columns:1.2fr .8fr 1fr 1fr">
          <div class="f"><label>الوحدة</label><input data-u="name" value="${esc(u.name || '')}" ${i === 0 ? 'readonly' : ''}></div>
          <div class="f"><label>كام ${esc(draft.baseUnit || 'وحدة')}</label><input data-u="factor" type="number" inputmode="numeric" value="${i === 0 ? 1 : (u.factor || '')}" ${i === 0 ? 'readonly' : ''}></div>
          <div class="f"><label>سعر البيع</label><input data-u="price" type="number" inputmode="decimal" step="0.01" value="${u.price ?? ''}"></div>
          <div class="f"><label>سعر الشراء</label><input data-u="cost" type="number" inputmode="decimal" step="0.01" value="${u.cost ?? ''}"></div>
        </div>
        ${i > 0 ? `<div class="tot"><span></span><button class="btn sm" data-del="${i}">حذف الوحدة</button></div>` : ''}
      </div>`).join('');

    root.querySelectorAll('#units .line').forEach((el, i) => {
      el.querySelectorAll('input[data-u]').forEach((inp) => {
        inp.oninput = () => {
          const f = inp.dataset.u;
          draft.units[i][f] = f === 'name' ? inp.value : num(inp.value);
          if (i === 0 && f === 'name') { draft.baseUnit = inp.value.trim() || 'وحدة'; }
        };
      });
      const del = el.querySelector('[data-del]');
      if (del) del.onclick = () => { draft.units.splice(i, 1); paintUnits(); };
    });
  };

  root.innerHTML = `
    <div class="card">
      <div class="field"><label>اسم الصنف</label><input id="name" value="${esc(draft.name)}" placeholder="أرز مصري فاخر 5 كيلو"></div>
      <div class="grid2">
        <div class="field"><label>الكود</label><input id="code" value="${esc(draft.code || '')}" placeholder="1012"></div>
        <div class="field"><label>الوحدة الأساسية</label><input id="baseUnit" value="${esc(draft.baseUnit)}" placeholder="قطعة">
          <div class="hint">أصغر وحدة بتعدّها — المخزون بيتخزن بيها.</div>
        </div>
      </div>
      <div class="grid2">
        <div class="field"><label>الرصيد الافتتاحي</label><input id="opening" type="number" inputmode="numeric" step="1" value="${p ? p.opening : 0}"></div>
        <div class="field"><label>حد التنبيه</label><input id="minQty" type="number" inputmode="numeric" step="1" value="${p ? p.minQty : 0}"></div>
      </div>
      <div class="field"><label>تنبيه الصلاحية قبل (أيام)</label><input id="expiryDays" type="number" inputmode="numeric" value="${p && p.expiryDays ? p.expiryDays : ''}" placeholder="اختياري">
        <div class="hint">تاريخ الصلاحية بيتسجل في الاستلام، والتنبيه هنا.</div>
      </div>
    </div>

    <div class="card">
      <div class="card-h"><h2>الوحدات والأسعار</h2><button class="btn sm" id="addUnit">+ وحدة</button></div>
      <div class="muted" style="margin-bottom:8px">الوحدة الأساسية معاملها 1. الكرتونة مثلاً: 24 ${esc(draft.baseUnit || 'وحدة')}.</div>
      <div class="lines" id="units"></div>
    </div>

    <div class="btn-row" style="margin-bottom:14px">
      <button class="btn primary" style="flex:1" id="save">${p ? 'حفظ التعديل' : 'إضافة الصنف'}</button>
      ${p ? '<button class="btn danger" id="del">حذف</button>' : ''}
    </div>`;

  paintUnits();

  root.querySelector('#baseUnit').oninput = (e) => {
    draft.baseUnit = e.target.value.trim() || 'وحدة';
    if (draft.units[0]) draft.units[0].name = draft.baseUnit;
    paintUnits();
  };
  root.querySelector('#addUnit').onclick = () => {
    draft.units.push({ name: '', factor: '', price: '', cost: '' });
    paintUnits();
  };

  root.querySelector('#save').onclick = () => {
    const name = root.querySelector('#name').value.trim();
    if (!name) { toast('اكتب اسم الصنف', 'bad'); return; }
    const units = draft.units.map((u, i) => ({
      name: (u.name || '').trim() || (i === 0 ? (draft.baseUnit || 'وحدة') : ''),
      factor: i === 0 ? 1 : Math.max(1, Math.round(num(u.factor, 1)) || 1),
      price: num(u.price), cost: num(u.cost),
    })).filter((u, i) => i === 0 || (u.name && u.factor > 1));
    if (units.some((u) => !u.name)) { toast('فيه وحدة من غير اسم', 'bad'); return; }
    const base = units[0];
    const data = {
      name,
      code: root.querySelector('#code').value.trim(),
      baseUnit: base.name,
      units,
      price: base.price,
      cost: base.cost,
      opening: num(root.querySelector('#opening').value),
      minQty: num(root.querySelector('#minQty').value),
      expiryDays: num(root.querySelector('#expiryDays').value) || null,
    };
    if (p) Object.assign(p, data);
    else store.products.push(Object.assign({ id: uid('prd'), qty: 0, warehouseId: DEFAULT_WAREHOUSE, openingDate: new Date().toISOString().slice(0, 10) }, data));
    rebuildStock(store); commit();
    toast('اتحفظ');
    go('#/products');
  };

  if (p) {
    root.querySelector('#del').onclick = async () => {
      const used = store.receipts.some((r) => r.lines.some((l) => l.productId === p.id))
        || store.sales.some((s) => s.lines.some((l) => l.productId === p.id))
        || store.stockCounts.some((c) => c.lines.some((l) => l.productId === p.id));
      if (used) { toast('الصنف مستخدم في مستندات — مش هينفع يتحذف', 'bad'); return; }
      if (await confirmDialog('تحذف الصنف؟', { okLabel: 'حذف', danger: true })) {
        store.products = store.products.filter((x) => x.id !== p.id);
        commit(); go('#/products');
      }
    };
  }
}
