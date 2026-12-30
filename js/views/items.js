import { esc, money, qty as fq, num, round2 } from '../util.js';
import { itemById, recomputeStock } from '../logic.js';
import { setTopbar, emptyState, confirmDialog, toast, badge } from '../ui.js';

export function list(root, ctx) {
  const { store, go } = ctx;
  setTopbar({ title: 'الأصناف', sub: `${store.items.length} صنف · قيمة المخزون ${money(store.items.reduce((s, i) => s + i.qty * i.cost, 0))} ج.م`, actions: [{ act: 'add', label: '+ صنف جديد', onClick: () => go('#/items/new') }] });

  root.innerHTML = `
    <div class="field" style="margin-bottom:10px">
      <input id="q" type="search" placeholder="دوّر بالاسم أو الكود…" autocomplete="off">
    </div>
    <div id="list"></div>`;

  const paint = (term = '') => {
    const t = term.trim().toLowerCase();
    const items = store.items.filter((i) => !t || i.name.toLowerCase().includes(t) || String(i.code || '').includes(t));
    const host = root.querySelector('#list');
    if (!items.length) {
      host.innerHTML = `<div class="card">${emptyState('📦', t ? 'مفيش نتائج' : 'لسه مفيش أصناف', t ? 'جرّب كلمة تانية.' : 'ضيف أصنافك مرة واحدة، وبعدها إدخال الفواتير يبقى سريع.', `<button class="btn primary" data-go="#/items/new">إضافة صنف</button>`)}</div>`;
      host.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
      return;
    }
    host.innerHTML = `<div class="card tight">${items.map((it) => {
      const low = Number(it.qty) <= Number(it.minQty || 0);
      const margin = it.price && it.cost ? round2(((it.price - it.cost) / it.cost) * 100) : 0;
      return `<div class="row link" data-go="#/items/${it.id}">
        <div class="grow">
          <div class="t">${esc(it.name)}</div>
          <div class="s">${esc(it.code || '—')} · ${esc(it.unit || '')} · بيع ${money(it.price)} / شراء ${money(it.cost)}</div>
        </div>
        <div style="text-align:left">
          <div class="amount ${low ? 'amount-neg' : ''}">${fq(it.qty)}</div>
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
  const it = id ? itemById(store, id) : null;
  setTopbar({ title: it ? 'تعديل صنف' : 'صنف جديد', back: true, onBack: () => go('#/items') });

  root.innerHTML = `
    <div class="card">
      <div class="field"><label>اسم الصنف</label><input id="name" value="${esc(it ? it.name : '')}" placeholder="مثال: أرز مصري فاخر 5 كيلو"></div>
      <div class="grid2">
        <div class="field"><label>الكود</label><input id="code" value="${esc(it ? it.code || '' : '')}" placeholder="1012"></div>
        <div class="field"><label>الوحدة</label><input id="unit" list="units" value="${esc(it ? it.unit || '' : 'كرتونة')}">
          <datalist id="units"><option>كرتونة</option><option>شيكارة</option><option>علبة</option><option>جوال</option><option>دستة</option><option>كيلو</option><option>لتر</option></datalist>
        </div>
      </div>
      <div class="grid2">
        <div class="field"><label>الوحدات في الكرتونة</label><input id="packSize" type="number" inputmode="numeric" step="1" value="${it ? (it.packSize || 1) : 1}">
          <div class="hint">لو الصنف بيتوزع بالكرتونة: الكرتونة فيها كام ${esc(it ? it.unit || 'وحدة' : 'وحدة')}؟</div>
        </div>
      </div>
      <div class="grid2">
        <div class="field"><label>سعر الشراء (للوحدة الأساسية)</label><input id="cost" type="number" inputmode="decimal" step="0.01" value="${it ? it.cost : ''}"></div>
        <div class="field"><label>سعر البيع</label><input id="price" type="number" inputmode="decimal" step="0.01" value="${it ? it.price : ''}"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>${it ? 'الرصيد الافتتاحي' : 'الرصيد الافتتاحي'}</label><input id="opening" type="number" inputmode="decimal" step="1" value="${it ? it.opening : 0}">
          <div class="hint">${it ? 'الكمية الحالية = الافتتاحي + المشتريات − المبيعات ± الجرد' : 'الكمية اللي عندك دلوقتي'}</div>
        </div>
        <div class="field"><label>حد التنبيه</label><input id="minQty" type="number" inputmode="decimal" step="1" value="${it ? it.minQty : 0}">
          <div class="hint">نبهني لما الكمية توصل له</div>
        </div>
      </div>
      <div id="live" class="notice ok" style="margin-top:4px"></div>
      <div class="btn-row" style="margin-top:6px">
        <button class="btn primary" style="flex:1" id="save">${it ? 'حفظ التعديل' : 'إضافة الصنف'}</button>
        ${it ? '<button class="btn danger" id="del">حذف</button>' : ''}
      </div>
    </div>`;

  const live = root.querySelector('#live');
  const upd = () => {
    const c = num(root.querySelector('#cost').value), p = num(root.querySelector('#price').value);
    if (c > 0 && p > 0) {
      const m = round2(((p - c) / c) * 100);
      const profit = round2(p - c);
      live.className = 'notice ' + (profit > 0 ? 'ok' : 'bad');
      live.textContent = `هامش الربح ${profit.toFixed(2)} ج.م للوحدة (${m}%)`;
    } else live.textContent = '';
  };
  ['#cost', '#price'].forEach((sel) => root.querySelector(sel).addEventListener('input', upd));
  upd();

  root.querySelector('#save').onclick = () => {
    const name = root.querySelector('#name').value.trim();
    if (!name) { toast('اكتب اسم الصنف', 'bad'); return; }
    const data = {
      name,
      code: root.querySelector('#code').value.trim(),
      unit: root.querySelector('#unit').value.trim() || 'كرتونة',
      cost: num(root.querySelector('#cost').value),
      price: num(root.querySelector('#price').value),
      opening: num(root.querySelector('#opening').value),
      minQty: num(root.querySelector('#minQty').value),
      packSize: Math.max(1, Math.round(num(root.querySelector('#packSize').value, 1)) || 1),
      cat: 'بقالة',
    };
    if (it) {
      Object.assign(it, data);
    } else {
      store.items.push(Object.assign({ id: 'itm_' + Date.now().toString(36), qty: data.opening }, data));
    }
    recomputeStock(store);
    commit();
    toast(it ? 'اتعدّل' : 'اتضاف الصنف');
    go('#/items');
  };

  if (it) {
    root.querySelector('#del').onclick = async () => {
      const used = [...store.purchases, ...store.sales].some((inv) => inv.lines.some((l) => l.itemId === it.id));
      if (used) { toast('الصنف ده مستخدم في فواتير — مش هينفع يتحذف', 'bad'); return; }
      if (await confirmDialog('تحذف الصنف ده؟', { okLabel: 'حذف', danger: true })) {
        store.items = store.items.filter((x) => x.id !== it.id);
        commit();
        go('#/items');
      }
    };
  }
}
