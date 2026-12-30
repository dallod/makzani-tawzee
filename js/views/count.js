import { esc, money, num, fmtDate, todayISO, round2, uid, withUnit } from '../util.js';
import { countStats, compareCounts, recomputeStock, itemById } from '../logic.js';
import { setTopbar, emptyState, confirmDialog, toast, badge, sectionTitle, openSheet, closeSheet, ICON } from '../ui.js';

export function list(root, ctx) {
  const { store, go, commit } = ctx;
  const counts = store.counts.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  setTopbar({ title: 'الجرد', sub: 'عدّ وقارن واعرف العجز فين', actions: [{ act: 'new', label: '+ جرد', onClick: start }] });

  root.innerHTML = counts.length ? counts.map((c) => {
    const st = countStats(c);
    return `<div class="card link" data-go="#/count/${c.id}">
      <div class="card-h"><h2>${fmtDate(c.date)}</h2>${c.applied ? badge('معتمد', 'ok') : badge('مفتوح', 'warn')}</div>
      <div class="row" style="border:0; padding:4px 0"><div class="grow s">اتعدّ ${st.counted} من ${st.total} صنف</div><div class="s">${st.diffCount} صنف فيه فرق</div></div>
      <div class="row" style="border:0; padding:4px 0">
        <div class="grow s">نقص</div><div class="amount amount-neg">${money(st.shortageValue)}</div>
      </div>
      <div class="row" style="border:0; padding:4px 0">
        <div class="grow s">زيادة</div><div class="amount amount-pos">${money(st.surplusValue)}</div>
      </div>
    </div>`;
  }).join('') : `<div class="card">${emptyState('📋', 'لسه مفيش جرد', 'الجرد بيقارن اللي في الدفتر باللي في المخزن فعلًا، ويقولك العجز بكام وفي أنهي صنف.', `<button class="btn primary" data-new>جرد جديد</button>`)}</div>`;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  const nb = root.querySelector('[data-new]');
  if (nb) nb.onclick = start;

  function start() {
    const sheet = openSheet(`
      <h2>جرد جديد</h2>
      <p class="muted" style="margin:0 0 10px">اختار نطاق الجرد. الأفضل تبدأ بكل الأصناف، وتقدر تعدّ على مراحل — البيانات بتتحفظ أول بأول.</p>
      <div class="field"><label>النطاق</label>
        <select id="scope">
          <option value="all">كل الأصناف (${store.items.length})</option>
          <option value="low">اللي تحت الحد بس (${store.items.filter((i) => Number(i.qty) <= Number(i.minQty || 0)).length})</option>
        </select>
      </div>
      <button class="btn primary block" id="ok">ابدأ</button>`);
    sheet.querySelector('#ok').onclick = () => {
      const scope = sheet.querySelector('#scope').value;
      const items = scope === 'low' ? store.items.filter((i) => Number(i.qty) <= Number(i.minQty || 0)) : store.items.slice();
      if (!items.length) { toast('مفيش أصناف', 'bad'); return; }
      const count = {
        id: uid('cnt'), date: todayISO(), applied: false, note: '', scope,
        createdAt: new Date().toISOString(),
        lines: items.map((it) => ({
          itemId: it.id, name: it.name, code: it.code, unit: it.unit,
          bookQty: Number(it.qty) || 0, countedQty: null, cost: Number(it.cost) || 0, diff: 0,
        })),
      };
      store.counts.push(count);
      commit(); closeSheet();
      go('#/count/' + count.id);
    };
  }
}

export function view(root, ctx, id) {
  const { store, go, commit } = ctx;
  const count = store.counts.find((c) => c.id === id);
  if (!count) { go('#/count'); return; }

  if (count.applied) return summary(root, ctx, count);

  let filterDiff = false;
  const paint = () => {
    const st = countStats(count);
    const visible = count.lines.filter((l) => !filterDiff || (l.countedQty !== null && l.countedQty !== '' && Math.abs((Number(l.countedQty) || 0) - (Number(l.bookQty) || 0)) > 0.001));

    root.innerHTML = `
      <div class="notice">${ICON.alert}<div>اكتب الكمية اللي عدّيتها. اللي متعدّهوش بيتحسب لسه على الدفتر — سيب الخانة فاضية لو لسه.</div></div>
      <div class="seg" id="fseg">
        <button class="${filterDiff ? '' : 'on'}" data-f="all">كل الأصناف (${st.total})</button>
        <button class="${filterDiff ? 'on' : ''}" data-f="diff">اللي فيه فرق (${st.diffCount})</button>
      </div>
      <div id="rows"></div>
      <div class="totals-bar ${st.shortageValue > 0 ? 'warn' : ''}" id="cbar">
        <div><div class="b">اتعدّ</div><div class="v">${st.counted}/${st.total}</div></div>
        <div class="mid"><div class="b">قيمة النقص</div><div class="v">${money(st.shortageValue)}</div></div>
        <div style="text-align:left"><div class="b">قيمة الزيادة</div><div class="v">${money(st.surplusValue)}</div></div>
      </div>
      <div class="btn-row" style="margin-bottom:14px">
        <button class="btn primary" style="flex:1" id="apply">اعتماد الجرد</button>
        <button class="btn" id="exit">حفظ وخروج</button>
      </div>`;

    const rowsHost = root.querySelector('#rows');
    rowsHost.innerHTML = visible.length ? `<div class="card tight">${visible.map((l) => {
      const d = l.countedQty === null || l.countedQty === '' ? null : round2((Number(l.countedQty) || 0) - (Number(l.bookQty) || 0));
      const val = d === null ? 0 : round2(d * (Number(l.cost) || 0));
      return `<div class="row" data-line="${l.itemId}" style="align-items:center">
        <div class="grow">
          <div class="t">${esc(l.name)}</div>
          <div class="s">الدفتر ${esc(withUnit(l.bookQty, l.unit))}${d !== null && Math.abs(d) > 0.001 ? ` · فرق ${d > 0 ? '+' : '−'}${esc(withUnit(Math.abs(d), l.unit))} (${money(val)})` : ''}</div>
        </div>
        <div style="display:flex; gap:4px; align-items:center">
          <input data-count="${l.itemId}" type="number" inputmode="decimal" step="1" value="${l.countedQty ?? ''}" style="width:82px; text-align:center; padding:8px" placeholder="—">
          <button class="btn sm" data-same="${l.itemId}" title="مطابق">✓</button>
        </div>
      </div>`;
    }).join('')}</div>` : '<div class="card"><div class="muted" style="text-align:center; padding:14px">مفيش فروق لحد دلوقتي 👍</div></div>';

    rowsHost.querySelectorAll('[data-count]').forEach((inp) => {
      inp.oninput = () => {
        const l = count.lines.find((x) => x.itemId === inp.dataset.count);
        l.countedQty = inp.value === '' ? null : num(inp.value);
        l.diff = l.countedQty === null ? 0 : round2(l.countedQty - l.bookQty);
        // تحديث الأرقام بدون إعادة رسم كامل (عشان المؤشر ميضيعش)
        const row = inp.closest('.row');
        const d = l.diff;
        const val = round2(d * (Number(l.cost) || 0));
        row.querySelector('.s').innerHTML = `الدفتر ${esc(withUnit(l.bookQty, l.unit))}${l.countedQty !== null && Math.abs(d) > 0.001 ? ` · فرق ${d > 0 ? '+' : '−'}${esc(withUnit(Math.abs(d), l.unit))} (${money(val)})` : ''}`;
        row.querySelector('.s').style.color = l.countedQty !== null && Math.abs(d) > 0.001 ? (d < 0 ? 'var(--red)' : 'var(--green)') : '';
        updateBar();
      };
      inp.onblur = () => { commit(); };
    });
    rowsHost.querySelectorAll('[data-same]').forEach((b) => {
      b.onclick = () => {
        const l = count.lines.find((x) => x.itemId === b.dataset.same);
        l.countedQty = l.bookQty; l.diff = 0;
        const inp = rowsHost.querySelector(`[data-count="${l.itemId}"]`);
        inp.value = l.bookQty;
        inp.closest('.row').querySelector('.s').innerHTML = `الدفتر ${esc(withUnit(l.bookQty, l.unit))}`;
        inp.closest('.row').querySelector('.s').style.color = '';
        updateBar(); commit();
      };
    });
    root.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { filterDiff = b.dataset.f === 'diff'; commit(); paint(); }));

    function updateBar() {
      const s2 = countStats(count);
      const bar = root.querySelector('#cbar');
      bar.querySelector('.v').textContent = `${s2.counted}/${s2.total}`;
      bar.querySelectorAll('.v')[1].textContent = money(s2.shortageValue);
      bar.querySelectorAll('.v')[2].textContent = money(s2.surplusValue);
    }

    root.querySelector('#exit').onclick = () => { commit(); toast('الجرد محفوظ كمسودة'); go('#/count'); };
    root.querySelector('#apply').onclick = async () => {
      const s2 = countStats(count);
      if (!s2.counted) { toast('مفيش أي صنف اتعد', 'bad'); return; }
      const ok = await confirmDialog(
        `هيتم تظبيط أرصدة ${s2.diffCount} صنف على العد الفعلي. النقص بقيمة ${money(s2.shortageValue)} والزيادة ${money(s2.surplusValue)}. تحب تعتمده؟`,
        { okLabel: 'اعتماد الجرد' });
      if (!ok) return;
      count.lines.forEach((l) => {
        if (l.countedQty === null || l.countedQty === '') { l.diff = 0; return; }
        l.diff = round2((Number(l.countedQty) || 0) - (Number(l.bookQty) || 0));
      });
      count.applied = true;
      count.appliedAt = new Date().toISOString();
      recomputeStock(store);
      commit();
      go('#/count/' + count.id);
    };
  };

  setTopbar({
    title: 'جرد ' + fmtDate(count.date),
    sub: 'عدّ الأصناف',
    back: true,
    onBack: () => { commit(); go('#/count'); },
  });
  paint();
}

function summary(root, ctx, count) {
  const { store, go } = ctx;
  const st = countStats(count);
  const prev = store.counts.filter((c) => c.applied && c.id !== count.id && String(c.date) <= String(count.date))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  const cmp = compareCounts(prev, count);
  const diffs = count.lines.filter((l) => Math.abs(Number(l.diff) || 0) > 0.001)
    .sort((a, b) => Math.abs(b.diff) * (b.cost || 0) - Math.abs(a.diff) * (a.cost || 0));

  setTopbar({
    title: 'جرد ' + fmtDate(count.date),
    sub: 'معتمد',
    back: true,
    onBack: () => go('#/count'),
  });

  root.innerHTML = `
    <div class="kpis">
      <div class="kpi red"><div class="lab">قيمة النقص</div><div class="val">${money(st.shortageValue)}</div></div>
      <div class="kpi green"><div class="lab">قيمة الزيادة</div><div class="val">${money(st.surplusValue)}</div></div>
      <div class="kpi"><div class="lab">أصناف اتعدّت</div><div class="val">${st.counted}/${st.total}</div></div>
      <div class="kpi"><div class="lab">صافي الفرق</div><div class="val ${st.net < 0 ? 'amount-neg' : 'amount-pos'}">${money(st.net)}</div></div>
    </div>

    <div class="card">
      <div class="card-h"><h2>العجز فين بالظبط</h2><span class="muted">${diffs.length} صنف</span></div>
      ${diffs.length ? diffs.map((l) => {
        const it = itemById(store, l.itemId);
        const lastPur = store.purchases.filter((p) => p.lines.some((x) => x.itemId === l.itemId)).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
        const lastSale = store.sales.filter((s) => s.lines.some((x) => x.itemId === l.itemId)).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
        const val = round2(l.diff * (Number(l.cost) || 0));
        return `<div class="row link" data-go="#/items/${l.itemId}" style="align-items:flex-start">
          <div class="grow">
            <div class="t">${esc(l.name)}</div>
            <div class="s" style="white-space:normal">الدفتر ${esc(withUnit(l.bookQty, l.unit))} · العد ${esc(withUnit(l.countedQty, l.unit))} · فرق ${l.diff > 0 ? '+' : '−'}${esc(withUnit(Math.abs(l.diff), l.unit))}
            ${lastPur ? `<br>آخر استلام: فاتورة ${esc(lastPur.no || '')} في ${fmtDate(lastPur.date)}` : ''}
            ${lastSale ? ` · آخر بيع: ${fmtDate(lastSale.date)}` : ''}</div>
          </div>
          <div class="amount ${val < 0 ? 'amount-neg' : 'amount-pos'}">${money(val)}</div>
        </div>`;
      }).join('') : '<div class="muted">مفيش فروق — المخزون مطابق للدفتر.</div>'}
    </div>

    ${prev ? `<div class="card">
      <div class="card-h"><h2>مقارنة بالجرد اللي قبله</h2><span class="muted">${fmtDate(prev.date)}</span></div>
      ${cmp.length ? cmp.slice(0, 8).map((r) => `<div class="row">
        <div class="grow"><div class="t">${esc(r.name || '')}</div><div class="s">قبل ${r.prevDiff > 0 ? '+' : ''}${r.prevDiff} · دلوقتي ${r.curDiff > 0 ? '+' : ''}${r.curDiff}${r.repeat ? ' · متكرر' : ''}</div></div>
        <div class="amount ${r.value < 0 ? 'amount-neg' : 'amount-pos'}">${money(r.value)}</div>
      </div>`).join('') : '<div class="muted">مفيش فروق في الجردين.</div>'}
      ${cmp.some((r) => r.repeat) ? `<div class="notice" style="margin-top:10px">${ICON.alert}<div>فيه أصناف بتتكرر فيها الفروق في الجردين — دي أول حاجة تستاهل مراجعة (سرقة، تالف، أو خطأ في العد).</div></div>` : ''}
    </div>` : ''}

    <div class="btn-row">
      <button class="btn" style="flex:1" id="print">طباعة الجرد</button>
      <button class="btn" style="flex:1" id="unapply">إلغاء الاعتماد</button>
    </div>
    <button class="btn danger block" id="del" style="margin-bottom:14px">حذف الجرد</button>
  `;

  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelector('#print').onclick = () => {
    const rows = count.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td>${l.bookQty}</td><td>${l.countedQty ?? ''}</td><td>${l.diff || 0}</td><td>${money((Number(l.cost) || 0) * (Number(l.diff) || 0))}</td></tr>`).join('');
    const w = window.open('', '_blank');
    w.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>جرد ${count.date}</title>
    <style>body{font-family:"Noto Naskh Arabic",Tahoma,Arial;padding:20px} table{width:100%;border-collapse:collapse;font-size:12.5px}
    th,td{border:1px solid #999;padding:5px;text-align:center} th{background:#eee}</style></head><body>
    <h2>جرد ${fmtDate(count.date)}</h2>
    <table><thead><tr><th>#</th><th>الصنف</th><th>الدفتر</th><th>العد</th><th>الفرق</th><th>القيمة</th></tr></thead><tbody>${rows}</tbody></table>
    <p>قيمة النقص: ${money(st.shortageValue)} · قيمة الزيادة: ${money(st.surplusValue)}</p></body></html>`);
    w.document.close(); setTimeout(() => w.print(), 400);
  };
  root.querySelector('#unapply').onclick = async () => {
    const ok = await confirmDialog('هيتم إلغاء الاعتماد: أرصدة الأصناف ترجع زي ما كانت قبل الجرد، والجرد يرجع مسودة تقدر تعدّلها وتعتمده تاني.', { okLabel: 'إلغاء الاعتماد' });
    if (!ok) return;
    count.applied = false;
    count.appliedAt = null;
    count.lines.forEach((l) => { l.diff = 0; });
    recomputeStock(store);
    // تحديث رصيد الدفتر على الوضع الحالي بعد الرجوع
    count.lines.forEach((l) => {
      const it = itemById(store, l.itemId);
      l.bookQty = it ? Number(it.qty) || 0 : l.bookQty;
    });
    ctx.commit();
    toast('اتلغى الاعتماد — الجرد رجع مسودة');
    go('#/count/' + count.id);
  };
  root.querySelector('#del').onclick = async () => {
    if (!(await confirmDialog('تحذف الجرد نهائيًا؟ أرصدة الأصناف هتفضل زي ما هي دلوقتي — الحذف بيمسح سجل الجرد بس.', { okLabel: 'حذف', danger: true }))) return;
    store.counts = store.counts.filter((c) => c.id !== count.id);
    ctx.commit();
    go('#/count');
  };
}
