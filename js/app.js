import * as db from './db.js';
import { rebuildStock } from './logic.js';
import { ICON, setTopbar, closeSheet } from './ui.js';
import * as home from './views/home.js';
import * as products from './views/items.js';
import * as parties from './views/parties.js';
import * as receipts from './views/receipts.js';
import * as sales from './views/sales.js';
import * as accounts from './views/accounts.js';
import * as cash from './views/cash.js';
import * as count from './views/count.js';
import * as settings from './views/settings.js';
import * as customers from './views/customers.js';
import * as returns from './views/returns.js';
import * as reports from './views/reports.js';
import * as expiry from './views/expiry.js';
import * as live from './views/live.js';
import * as more from './views/more.js';

const root = document.getElementById('view');
const store = db.load();
rebuildStock(store);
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
  { h: '#/receipts', label: 'الفواتير', icon: ICON.invoice, match: ['receipts', 'sales', 'returns'] },
  { h: '#/customers', label: 'التجار', icon: ICON.box, match: ['customers'] },
  { h: '#/accounts', label: 'الحسابات', icon: ICON.wallet, match: ['accounts', 'parties', 'cash'] },
  { h: '#/more', label: 'المزيد', icon: ICON.count, match: ['more', 'products', 'count', 'reports', 'expiry', 'live', 'settings'] },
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
  const lock = db.isLocked();
  if (lock) {
    paintTabs('');
    setTopbar({ title: 'البيانات مقفولة' });
    root.innerHTML = `<div class="card"><div class="empty"><div class="big" style="color:var(--red)">${ICON.alert}</div>
      <p>${lock.message || 'البيانات دي مش من النسخة دي من التطبيق.'}</p>
      <p class="s">البيانات اللي على الجهاز زي ما هي — مفيش حاجة اتمسحت. متسجلش حركات جديدة لحد ما تتأكد من النسخة.</p></div></div>`;
    return;
  }
  const { parts, params } = parse();
  const [p0, p1, p2, p3] = parts;
  window.scrollTo(0, 0);
  try {
    if (!p0) { paintTabs(''); home.render(root, ctx); return; }

    if (p0 === 'products') {
      paintTabs('products');
      if (p1 === 'new') products.form(root, ctx, null);
      else if (p1 && p2 === 'card') products.card(root, ctx, p1);
      else if (p1 && p2 === 'edit') products.form(root, ctx, p1);
      else if (p1) products.form(root, ctx, p1);
      else products.list(root, ctx);
      return;
    }

    if (p0 === 'parties') {
      paintTabs('parties');
      if (p1 === 'new') parties.form(root, ctx, null, params);
      else if (p1 === 'customer') { go('#/customers/' + p2); return; }
      else if (p1 === 'supplier') {
        if (p3 === 'edit' || p2 === 'edit') parties.form(root, ctx, p2, new URLSearchParams('type=supplier'));
        else parties.detail(root, ctx, p1, p2);
      } else parties.list(root, ctx, params);
      return;
    }

    if (p0 === 'receipts') {
      paintTabs('receipts');
      if (p1 === 'new') receipts.form(root, ctx, null);
      else if (p1 && p2 === 'edit') receipts.form(root, ctx, p1);
      else if (p1) receipts.detail(root, ctx, p1);
      else receipts.list(root, ctx);
      return;
    }

    if (p0 === 'sales') {
      paintTabs('sales');
      if (p1 === 'new') sales.form(root, ctx, null);
      else if (p1 && p2 === 'edit') sales.form(root, ctx, p1);
      else if (p1) sales.detail(root, ctx, p1);
      else sales.list(root, ctx);
      return;
    }

    if (p0 === 'customers') {
      paintTabs('customers');
      if (p1 === 'new') customers.form(root, ctx, null);
      else if (p1 && p2 === 'edit') customers.form(root, ctx, p1);
      else if (p1) customers.account(root, ctx, p1);
      else customers.list(root, ctx);
      return;
    }

    if (p0 === 'returns') {
      paintTabs('returns');
      if (p1 === 'new') returns.form(root, ctx, null, params);
      else if (p1 && p2 === 'edit') returns.form(root, ctx, p1, params);
      else if (p1) returns.detail(root, ctx, p1);
      else returns.list(root, ctx, params);
      return;
    }

    if (p0 === 'reports') { paintTabs('reports'); reports.render(root, ctx); return; }
    if (p0 === 'expiry') { paintTabs('expiry'); expiry.render(root, ctx); return; }
    if (p0 === 'live') { paintTabs('live'); live.render(root, ctx); return; }
    if (p0 === 'more') { paintTabs('more'); more.render(root, ctx); return; }

    if (p0 === 'accounts') { paintTabs('accounts'); accounts.render(root, ctx); return; }
    if (p0 === 'cash') { paintTabs('cash'); cash.render(root, ctx); return; }

    if (p0 === 'count') {
      paintTabs('count');
      if (p1 && p1 !== 'new') count.view(root, ctx, p1);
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
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
document.addEventListener('visibilitychange', () => { if (document.hidden) db.save(); });
