import { esc } from '../util.js';
import { setTopbar, ICON } from '../ui.js';

export function render(root, ctx) {
  const { store, go } = ctx;
  setTopbar({ title: 'المزيد' });
  const items = [
    { h: '#/customers', t: 'التجار', s: store.customers.length + ' تاجر', ic: '🏪' },
    { h: '#/returns', t: 'المرتجعات', s: store.returns.length + ' مرتجع', ic: '↩️' },
    { h: '#/count', t: 'الجرد الأسبوعي', s: store.stockCounts.length + ' جرد محفوظ', ic: '📋' },
    { h: '#/cash', t: 'الخزنة', s: 'حركات ومصاريف وجرد خزنة', ic: '💵' },
    { h: '#/reports', t: 'التقارير', s: 'أرقام + نسخة احتياطية', ic: '📊' },
    { h: '#/expiry', t: 'تواريخ الصلاحية', s: 'اللي خلص واللي قرب', ic: '📅' },
    { h: '#/live', t: 'الجرد اللحظي', s: 'الحال دلوقتي', ic: '⚡' },
    { h: '#/products', t: 'الأصناف', s: store.products.length + ' صنف', ic: '📦' },
    { h: '#/settings', t: 'الإعدادات', s: 'اسم النشاط ونسخة احتياطية', ic: '⚙️' },
  ];
  root.innerHTML = `<div class="card tight">${items.map((x) => `<div class="row link" data-go="${x.h}">
    <div class="grow"><div class="t">${esc(x.t)}</div><div class="s">${esc(x.s)}</div></div>
    <div style="font-size:20px">${x.ic}</div>
  </div>`).join('')}</div>`;
  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
}
