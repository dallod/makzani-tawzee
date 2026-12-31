import { esc, money, num, download, toast, fmtDateTime } from '../util.js';
import { exportJSON, importJSON, seedDemo, resetStore, SCHEMA, getStorageStatus, listBackups, restoreBackup } from '../db.js';
import { setTopbar, confirmDialog, sectionTitle, ICON } from '../ui.js';
import { rebuildStock } from '../logic.js';

export function render(root, ctx) {
  const { store, commit, go } = ctx;
  const s = store.settings;
  const daysSince = s.lastBackup ? Math.floor((Date.now() - new Date(s.lastBackup).getTime()) / 86400000) : null;
  const st = getStorageStatus();
  const backups = listBackups();

  setTopbar({ title: 'الإعدادات', back: false });

  root.innerHTML = `
    <div class="card">
      <div class="field"><label>اسم النشاط</label><input id="bname" value="${esc(s.businessName || '')}"></div>
      <div class="field"><label>رصيد الصندوق الافتتاحي (الكاش اللي بدأت بيه)</label><input id="opening" type="number" inputmode="decimal" step="0.01" value="${s.openingCash || 0}">
        <div class="hint">ده أساس مطابقة الصندوق في الحسابات.</div>
      </div>
      <button class="btn primary block" id="save">حفظ</button>
    </div>

    ${sectionTitle('إصدار البيانات')}
    <div class="card">
      <div class="row"><div class="grow s">إصدار شكل البيانات</div><div class="amount">v${SCHEMA}</div></div>
      <div class="row"><div class="grow s">آخر ترحيل</div><div class="amount">${(store.meta && store.meta.migratedFrom ? `v${store.meta.migratedFrom} → v${SCHEMA}` : (st.report && st.report.ok && st.report.from !== st.report.to ? `v${st.report.from} → v${st.report.to}` : '—'))}</div></div>
      ${backups.length ? `<div class="hint">نسخة خام محفوظة قبل الترقية — لو أي رقم طلع غلط، استرجعها وترجع زي ما كانت:</div>
        ${backups.map((b) => `<div class="row"><div class="grow s">${esc(b.version ? 'نسخة v' + b.version + ' قبل الترقية' : 'بيانات محفوظة')} · ${Math.max(1, Math.round(b.size / 1024))} ك.ب</div><button class="btn sm" data-restore="${esc(b.key)}">استرجاع</button></div>`).join('')}` : ''}
    </div>

    ${sectionTitle('النسخة الاحتياطية')}
    <div class="card">
      ${daysSince === null ? `<div class="notice">${ICON.alert}<div>ما عملتش نسخة احتياطية لسه. بياناتك على المتصفح ده بس — لو مسحت التطبيق أو غيّرت التليفون هتضيع.</div></div>`
        : (daysSince >= 7 ? `<div class="notice bad">${ICON.alert}<div>آخر نسخة كانت من ${daysSince} يوم (${fmtDateTime(s.lastBackup)}). اعمل واحدة دلوقتي.</div></div>`
          : `<div class="notice ok">${ICON.check}<div>آخر نسخة: ${fmtDateTime(s.lastBackup)}</div></div>`)}
      <div class="btn-row">
        <button class="btn primary" style="flex:1" id="exp">تنزيل نسخة</button>
        <button class="btn" style="flex:1" id="imp">استيراد نسخة</button>
      </div>
      <input type="file" id="file" accept="application/json,.json" style="display:none">
      <div class="hint" style="margin-top:8px">النسخة ملف واحد فيه كل حاجة: الأصناف، الفواتير، الحسابات، الجرد. صور الفواتير مش جوّه الملف.</div>
    </div>

    ${sectionTitle('بيانات')}
    <div class="card">
      <div class="row"><div class="grow s">أصناف</div><div class="amount">${store.products.length}</div></div>
      <div class="row"><div class="grow s">فواتير موزعين</div><div class="amount">${store.receipts.length}</div></div>
      <div class="row"><div class="grow s">فواتير بيع</div><div class="amount">${store.sales.length}</div></div>
      <div class="row"><div class="grow s">محلات / موزعين</div><div class="amount">${store.customers.length} / ${store.suppliers.length}</div></div>
      <div class="row"><div class="grow s">جرد</div><div class="amount">${store.stockCounts.length}</div></div>
    </div>

    ${sectionTitle('أدوات')}
    <div class="card">
      <div class="btn-row">
        <button class="btn" style="flex:1" id="demo">بيانات تجريبية</button>
        <button class="btn danger" style="flex:1" id="wipe">مسح كل البيانات</button>
      </div>
    </div>

    <div class="muted" style="text-align:center; margin-top:14px; line-height:1.7">
      اختبار العالمية — نسخة 3.0<br>
      بيفتح من غير نت، وكل البيانات على تليفونك.
    </div>
  `;

  root.querySelector('#save').onclick = () => {
    s.businessName = root.querySelector('#bname').value.trim() || 'مخزني للتوزيع';
    s.openingCash = num(root.querySelector('#opening').value);
    commit(); toast('اتحفظ');
  };

  root.querySelector('#exp').onclick = () => {
    s.lastBackup = new Date().toISOString();
    commit();
    download(`makzani-tawzee-${new Date().toISOString().slice(0, 10)}.json`, exportJSON());
    toast('النسخة اتنزّلت');
    render(root, ctx);
  };

  root.querySelector('#imp').onclick = () => root.querySelector('#file').click();

  root.querySelectorAll('[data-restore]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmDialog('الاسترجاع هيستبدل البيانات الحالية بالنسخة القديمة. تحب تكمل؟', { okLabel: 'استرجع', danger: true }))) return;
    try {
      const next = restoreBackup(b.getAttribute('data-restore'));
      rebuildStock(next);
      commit();
      toast('اترجع');
      go('#/');
    } catch (err) { toast(err.message || 'مقدرتش أرجع النسخة', 'bad'); }
  }));
  root.querySelector('#file').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const text = await f.text();
    if (!(await confirmDialog('الاستيراد هيستبدل كل البيانات الحالية باللي في الملف. تحب تكمل؟', { okLabel: 'استيراد', danger: true }))) return;
    try {
      const next = importJSON(text);
      rebuildStock(next);
      commit();
      toast('اتستوردت');
      go('#/');
    } catch (err) {
      toast('الملف مش سليم', 'bad');
    }
  };

  root.querySelector('#demo').onclick = async () => {
    if (!(await confirmDialog('هيتم استبدال البيانات الحالية ببيانات تجريبية للشرح. تحب تكمل؟', { okLabel: 'تجريبي', danger: true }))) return;
    seedDemo();
    ctx.reload();
    toast('اتحمّلت بيانات تجريبية');
    go('#/');
  };

  root.querySelector('#wipe').onclick = async () => {
    if (!(await confirmDialog('هيتم مسح كل حاجة نهائيًا. اعمل نسخة احتياطية الأول لو محتاج.', { okLabel: 'امسح الكل', danger: true }))) return;
    resetStore();
    ctx.reload();
    go('#/');
  };
}
