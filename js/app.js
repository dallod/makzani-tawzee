import * as db from './db.js';
import { recomputeStock } from './logic.js';
import { ICON, setTopbar, closeSheet } from './ui.js';
import * as home from './views/home.js';
import * as items from './views/items.js';
import * as parties from './views/parties.js';
import * as invoices from './views/invoices.js';
import * as accounts from './views/accounts.js';
import * as count from './views/count.js';
import * as settings from './views/settings.js';

const root = document.getElementById('view');
const store = db.load();
recomputeStock(store);
db.save();

const ctx = {
  store,
  go,
  commit() { db.save(); },
  reload() { location.reload(); },
};

function go(hash) {
  if (location.hash === hash) { render(); return; }
  location.hash = hash;
}

const TABS = [
  { h: '#/', label: 'الرئيسية', icon: ICON.home, match: [''] },
  { h: '#/purchases', label: 'الفواتير', icon: ICON.invoice, match: ['purchases', 'sales'] },
  { h: '#/items', label: 'الأصناف', icon: ICON.box, match: ['items'] },
  { h: '#/accounts', label: 'الحسابات', icon: ICON.wallet, match: ['accounts', 'parties'] },
  { h: '#/count', label: 'الجرد', icon: ICON.count, match: ['count'] },
];

function paintTabs(active) {
  const bar = document.getElementById('tabbar');
  bar.innerHTML = TABS.map((t) => `<a href="${t.h}" class="${t.match.includes(active) ? 'on' : ''}">${t.icon}<span>${t.label}</span></a>`).join('');
  bar.querySelectorAll('a').forEach((a) => {
    a.onclick = (e) => { e.preventDefault(); go(a.getAttribute('href')); };
  });
}

function parse() {
  const raw = (location.hash || '#/').slice(1);
  const [pathPart, queryPart] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  return { parts, params: new URLSearchParams(queryPart || '') };
}

function render() {
  closeSheet(true);
  const { parts, params } = parse();
  const [p0, p1, p2, p3] = parts;
  window.scrollTo(0, 0);

  try {
    if (!p0) { paintTabs(''); home.render(root, ctx); return; }

    if (p0 === 'items') {
      paintTabs('items');
      if (p1 === 'new') items.form(root, ctx, null);
      else if (p1 && p2 === 'edit') items.form(root, ctx, p1);
      else if (p1) items.form(root, ctx, p1);
      else items.list(root, ctx);
      return;
    }

    if (p0 === 'parties') {
      paintTabs('parties');
      if (p1 === 'new') parties.form(root, ctx, null, params);
      else if (p1 === 'customer' || p1 === 'supplier') {
        if (p3 === 'edit' || p2 === 'edit') parties.form(root, ctx, p2, new URLSearchParams('type=' + p1));
        else parties.detail(root, ctx, p1, p2);
      } else parties.list(root, ctx, params);
      return;
    }

    if (p0 === 'purchases' || p0 === 'sales') {
      const kind = p0 === 'purchases' ? 'purchase' : 'sale';
      paintTabs(p0);
      if (p1 === 'new') invoices.form(root, ctx, kind, null);
      else if (p1 && p2 === 'edit') invoices.form(root, ctx, kind, p1);
      else if (p1) invoices.detail(root, ctx, kind, p1);
      else invoices.list(root, ctx, kind);
      return;
    }

    if (p0 === 'accounts') { paintTabs('accounts'); accounts.render(root, ctx); return; }

    if (p0 === 'count') {
      paintTabs('count');
      if (p1 === 'new') count.list(root, ctx); // الاختيار من نفس الشاشة
      else if (p1) count.view(root, ctx, p1);
      else count.list(root, ctx);
      return;
    }

    if (p0 === 'settings') { paintTabs('settings'); settings.render(root, ctx); return; }

    go('#/');
  } catch (e) {
    console.error(e);
    setTopbar({ title: 'حصل خطأ', back: true, onBack: () => go('#/') });
    root.innerHTML = `<div class="card"><div class="empty"><div class="big">⚠️</div><p>حصل خطأ غير متوقع. جرّب ترجع للرئيسية.</p></div></div>`;
  }
}

window.addEventListener('hashchange', render);
render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

// حفظ قبل ما التطبيق يقفل
document.addEventListener('visibilitychange', () => { if (document.hidden) db.save(); });
