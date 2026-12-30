// عناصر واجهة مشتركة
import { esc } from './util.js';
export { toast } from './util.js';

export const ICON = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5"/><path d="M9.5 21v-6h5v6"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5"/><path d="M12 12v9"/></svg>',
  invoice: '<svg viewBox="0 0 24 24"><path d="M6 3h9l3 3v15l-3-1.6-3 1.6-3-1.6L6 21z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  wallet: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.2"/></svg>',
  count: '<svg viewBox="0 0 24 24"><path d="M4 6h10M4 12h7M4 18h5"/><path d="m14 15 2.5 2.5L21 13"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M3 8.5h3.2L8 6h8l1.8 2.5H21v11H3z"/><circle cx="12" cy="13.5" r="3.2"/></svg>',
  print: '<svg viewBox="0 0 24 24"><path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="7" rx="2"/><path d="M7 16h10v4H7z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/></svg>',
  alert: '<svg viewBox="0 0 24 24"><path d="M12 3 2.5 20h19z"/><path d="M12 9v5M12 17h.01"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
};

export function setTopbar({ title, sub, back, actions = [], onBack }) {
  const el = document.getElementById('topbar');
  const acts = actions.map((a) => `<button class="tb-btn ${a.cls || ''}" data-act="${esc(a.act)}">${a.label || ''}</button>`).join('');
  el.innerHTML = `
    ${back ? `<button class="tb-btn ghost" data-act="__back" aria-label="رجوع">${ICON.back}</button>` : ''}
    <div class="tb-title"><h1>${esc(title)}</h1>${sub ? `<small>${esc(sub)}</small>` : ''}</div>
    ${acts}`;
  const b = el.querySelector('[data-act="__back"]');
  if (b) b.onclick = onBack || (() => history.back());
  actions.forEach((a) => {
    const btn = el.querySelector(`[data-act="${a.act}"]`);
    if (btn && a.onClick) btn.onclick = a.onClick;
  });
}

let sheetEls = null;

export function openSheet(html, opts = {}) {
  closeSheet(true);
  const host = document.getElementById('sheet-host');
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.innerHTML = `<div class="grab"></div>${html}`;
  host.appendChild(bg);
  host.appendChild(sheet);
  host.style.pointerEvents = 'auto';
  requestAnimationFrame(() => { bg.classList.add('on'); sheet.classList.add('on'); });
  bg.onclick = () => closeSheet();
  sheetEls = { bg, sheet };
  if (opts.onMount) opts.onMount(sheet);
  return sheet;
}

export function closeSheet(silent = false) {
  const host = document.getElementById('sheet-host');
  if (!sheetEls) { if (!silent) host.style.pointerEvents = 'none'; return; }
  const { bg, sheet } = sheetEls;
  sheetEls = null;
  if (silent) {
    bg.remove(); sheet.remove(); host.style.pointerEvents = 'none'; return;
  }
  bg.classList.remove('on'); sheet.classList.remove('on');
  setTimeout(() => { bg.remove(); sheet.remove(); host.style.pointerEvents = 'none'; }, 200);
}

export function confirmDialog(message, { okLabel = 'تأكيد', danger = false } = {}) {
  return new Promise((resolve) => {
    const sheet = openSheet(`
      <h2>${esc(okLabel)}</h2>
      <p class="small" style="color:var(--ink-2); margin:0 0 14px">${esc(message)}</p>
      <div class="btn-row">
        <button class="btn ${danger ? 'danger' : 'primary'}" style="flex:1" data-yes>${esc(okLabel)}</button>
        <button class="btn" style="flex:1" data-no>إلغاء</button>
      </div>`);
    sheet.querySelector('[data-yes]').onclick = () => { closeSheet(); resolve(true); };
    sheet.querySelector('[data-no]').onclick = () => { closeSheet(); resolve(false); };
  });
}

export function emptyState(icon, title, text, actionHtml = '') {
  return `<div class="empty"><div class="big">${icon}</div><p><b style="color:var(--ink-2); display:block; margin-bottom:4px">${esc(title)}</b>${esc(text)}</p>${actionHtml}</div>`;
}

export function badge(text, kind = 'mute') {
  return `<span class="badge ${kind}">${esc(text)}</span>`;
}

export function sectionTitle(t) { return `<h2 class="sec">${esc(t)}</h2>`; }
