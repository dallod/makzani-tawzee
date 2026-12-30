// أدوات مساعدة عامة
export function round2(n) {
  n = Number(n) || 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function num(v, dflt = 0) {
  if (v === '' || v === null || v === undefined) return dflt;
  if (typeof v === 'number') return isFinite(v) ? v : dflt;
  const t = String(v).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[,\s]/g, '').replace(/٫/g, '.');
  const n = parseFloat(t);
  return isFinite(n) ? n : dflt;
}

export function money(n) {
  const v = round2(n || 0);
  const neg = v < 0;
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (neg ? '-' : '') + s;
}

export function money0(n) {
  const v = round2(n || 0);
  return (v < 0 ? '-' : '') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function qty(n) {
  const v = round2(n || 0);
  return Number.isInteger(v) ? String(v) : v.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

// جمع عربي: 1 كرتونة · كرتونتين · 3 كراتين · 11 كرتونة
const UNIT_FORMS = {
  'كرتونة': ['كرتونة', 'كرتونتين', 'كراتين'],
  'كرتون': ['كرتون', 'كرتونين', 'كراتين'],
  'شيكارة': ['شيكارة', 'شيكارتين', 'شكاير'],
  'علبة': ['علبة', 'علبتين', 'علب'],
  'قطعة': ['قطعة', 'قطعتين', 'قطع'],
  'جوال': ['جوال', 'جوالين', 'جوالات'],
  'دستة': ['دستة', 'دستتين', 'دستات'],
  'كيلو': ['كيلو', 'كيلوين', 'كيلوات'],
  'لتر': ['لتر', 'لترين', 'لترات'],
  'شريط': ['شريط', 'شريطين', 'شرايط'],
  'عبوة': ['عبوة', 'عبوتين', 'عبوات'],
  'كرتونة كبيرة': ['كرتونة كبيرة', 'كرتونتين كبار', 'كراتين كبيرة'],
};

export function unitWord(n, unit) {
  const u = String(unit || '').trim();
  if (!u) return '';
  const forms = UNIT_FORMS[u];
  const a = Math.abs(Number(n) || 0);
  const i = Math.round(a);
  if (!forms) return u;
  if (Math.abs(a - i) > 1e-9) return forms[0];   // 2.5 كرتونة
  if (i === 2) return forms[1];                  // كرتونتين
  if (i >= 3 && i <= 10) return forms[2];        // 3 كراتين
  return forms[0];                               // 0 · 1 · 11+
}

export function withUnit(n, unit) {
  const u = String(unit || '').trim();
  const forms = UNIT_FORMS[u];
  const w = unitWord(n, unit);
  const a = Math.abs(Number(n) || 0);
  const i = Math.round(a);
  const isTwo = !!forms && Math.abs(a - i) < 1e-9 && i === 2;
  if (!w) return qty(n);
  return isTwo ? w : `${qty(n)} ${w}`;
}

export function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  if (!y || !m || !d) return String(iso);
  return `${d}/${m}/${y}`;
}

export function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} - ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function daysBetween(a, b) {
  const d1 = new Date(String(a).slice(0, 10) + 'T00:00:00');
  const d2 = new Date(String(b).slice(0, 10) + 'T00:00:00');
  return Math.round((d2 - d1) / 86400000);
}

export function uid(prefix = 'id') {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${rnd}`;
}

export function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function monthKey(iso) { return String(iso || '').slice(0, 7); }

export function arabicMonth(iso) {
  const names = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const m = Number(String(iso).slice(5, 7));
  return names[m - 1] || '';
}

export function download(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type: type + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
}

export function toast(msg, kind = 'ok') {
  const host = document.getElementById('toast-host');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 300); }, 2600);
}
