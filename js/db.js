// التخزين والعمليات — نسخة 2
import { uid, todayISO, round2 } from './util.js';
import { partyDocs, partyLedger, allocateFIFO, cashBalance, DEFAULT_WAREHOUSE } from './logic.js';

const KEY = 'makzani_dist_v1';       // نفس المفتاح: بنرحّل البيانات القديمة بدل ما نضيعها
export const SCHEMA = 3;             // إصدار شكل البيانات المخزّنة — بيتزوّد بخطوة ترحيل لكل نسخة
export const APP_VERSION = '3.0';
const BACKUP_PREFIX = KEY + '__premigration_v';   // نسخة خام من البيانات قبل أي ترحيل
const LASTGOOD_KEY = KEY + '__lastgood';          // آخر نسخة سليمة اتقرأت
const CORRUPT_PREFIX = KEY + '__corrupt_';        // بيانات مش سليمة — بتتحفظ مش بتتمسح

export function emptyStore() {
  return {
    v: SCHEMA,
    createdAt: new Date().toISOString(),
    settings: {
      businessName: 'اختبار العالمية',
      currency: 'ج.م',
      openingCash: 0,
      backupEveryDays: 7,
      lastBackup: null,
    },
    warehouses: [{ id: DEFAULT_WAREHOUSE, name: 'المخزن الرئيسي', isDefault: true }],
    products: [],
    customers: [],
    suppliers: [],
    customerPrices: [],
    receipts: [],
    sales: [],
    payments: [],
    returns: [],
    cashMovements: [],
    cashCounts: [],
    stockCounts: [],
  };
}

let cache = null;
let lock = null;         // {reason, storedVersion, message} — بنمنع الكتابة فوق بيانات مش بتاعتنا
let lastReport = null;   // نتيجة آخر قراءة/ترحيل/استيراد

export function detectVersion(parsed) {
  if (!parsed || typeof parsed !== 'object') return 0;
  const v = Number(parsed.v);
  if (Number.isInteger(v) && v >= 1) return v;
  if (Array.isArray(parsed.products)) return 2;   // نسخة 2 من غير رقم إصدار
  if (Array.isArray(parsed.items)) return 1;      // النسخة الأولى القديمة
  return 0;
}

function backupRaw(from, raw) {
  try {
    localStorage.setItem(BACKUP_PREFIX + from, raw);
    localStorage.setItem(LASTGOOD_KEY, raw);
  } catch (e) { console.warn('مقدرتش أحفظ نسخة قبل الترحيل', e); }
}

function setLocked(reason, message, extra = {}) {
  lock = Object.assign({ reason, message }, extra);
  return lock;
}

export function load() {
  if (cache) return cache;
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
  if (!raw) { cache = emptyStore(); lock = null; save(); return cache; }

  let parsed = null;
  try { parsed = JSON.parse(raw); }
  catch (e) {
    try { localStorage.setItem(CORRUPT_PREFIX + Date.now(), raw); } catch (_) {}
    lastReport = { ok: false, reason: 'corrupt', message: 'البيانات المخزنة مش سليمة — اتحفظت في نسخة منفصلة ومش هتتمسح.' };
    setLocked('corrupt', lastReport.message);
    cache = emptyStore();
    return cache;
  }

  const from = detectVersion(parsed);
  if (!from) {
    try { localStorage.setItem(CORRUPT_PREFIX + Date.now(), raw); } catch (_) {}
    lastReport = { ok: false, reason: 'unknown_shape', message: 'شكل البيانات المخزنة مش معروف — اتحفظت في نسخة منفصلة ومش هتتمسح.' };
    setLocked('unknown_shape', lastReport.message);
    cache = emptyStore();
    return cache;
  }

  if (from > SCHEMA) {
    lastReport = { ok: false, reason: 'future', from, to: SCHEMA, message: `البيانات دي مكتوبة بنسخة أحدث من التطبيق (v${from}). التطبيق ده بيقرا لحد v${SCHEMA}، فمش هيكتب عليها.` };
    setLocked('future', lastReport.message, { storedVersion: from });
    cache = normalize(parsed);
    return cache;
  }

  if (from === SCHEMA) {
    lock = null;
    lastReport = { ok: true, from, to: SCHEMA, steps: [] };
    cache = normalize(parsed);
    return cache;
  }

  backupRaw(from, raw);
  const res = runMigrations(parsed, from);
  lastReport = res;
  if (!res.ok) {
    setLocked('migration_failed', res.message, { storedVersion: from });
    cache = normalize(parsed);      // بنعرض اللي موجود من غير ما نكتب حاجة
    return cache;
  }
  lock = null;
  cache = res.store;
  save();
  return cache;
}

function normalize(s) {
  const base = emptyStore();
  const out = Object.assign({}, s);
  out.v = Number(s && s.v) || SCHEMA;
  out.createdAt = out.createdAt || base.createdAt;
  out.settings = Object.assign({}, base.settings, s.settings || {});
  ['warehouses', 'products', 'customers', 'suppliers', 'customerPrices', 'receipts', 'sales', 'payments', 'returns', 'cashMovements', 'cashCounts', 'stockCounts']
    .forEach((k) => { if (!Array.isArray(out[k])) out[k] = []; });
  if (!out.warehouses.length) out.warehouses = base.warehouses;
  out.meta = Object.assign({ schemaVersion: SCHEMA, appVersion: APP_VERSION }, s.meta || {});
  out.meta.schemaVersion = SCHEMA;
  return out;
}

export function save() {
  if (!cache) return;
  if (lock) { console.warn('الكتابة متوقفة: ' + lock.reason); return; }
  try { localStorage.setItem(KEY, JSON.stringify(cache)); }
  catch (e) { console.error('save failed', e); alert('مقدرتش أحفظ — المساحة ممكن تكون مليانة.'); }
}

export function setStore(next) { lock = null; cache = normalize(next); save(); return cache; }
export function getStore() { return cache || load(); }
export function resetStore() { lock = null; cache = emptyStore(); save(); return cache; }
export function isLocked() { return lock; }

export function getStorageStatus() {
  return {
    version: SCHEMA, appVersion: APP_VERSION,
    storedVersion: cache ? Number(cache.v) : null,
    locked: lock, report: lastReport,
  };
}

// ---------- نسخ ما قبل الترحيل: بتتعرض وتترجع من الإعدادات ----------
export function listBackups() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.indexOf(BACKUP_PREFIX) === 0 || k.indexOf(CORRUPT_PREFIX) === 0) {
        const raw = localStorage.getItem(k) || '';
        out.push({ key: k, version: k.indexOf(BACKUP_PREFIX) === 0 ? k.slice(BACKUP_PREFIX.length) : null, size: raw.length });
      }
    }
  } catch (e) { /* التخزين مش متاح */ }
  return out.sort((a, b) => String(b.key).localeCompare(String(a.key)));
}

export function restoreBackup(key) {
  const raw = localStorage.getItem(key);
  if (!raw) throw new Error('النسخة دي مش موجودة');
  let parsed;
  try { parsed = JSON.parse(raw); } catch (e) { throw new Error('النسخة دي مش مقروءة'); }
  const from = detectVersion(parsed);
  if (!from) throw new Error('النسخة دي مش مقروءة');
  if (from > SCHEMA) throw new Error('النسخة دي من إصدار أحدث من التطبيق');
  const res = from === SCHEMA ? { ok: true, from, to: SCHEMA, steps: [], store: normalize(parsed) } : runMigrations(parsed, from);
  if (!res.ok) throw new Error(res.message);
  lock = null;
  cache = normalize(res.store);
  lastReport = Object.assign({ restored: key }, res);
  save();
  return cache;
}

// ---------- سجل الترحيلات: خطوة واحدة لكل نسخة، وبتتطبق بالترتيب ----------
// لو الشكل اتغير في المستقبل: زوّد SCHEMA واحد واكتب MIGRATIONS[الجديد]، وبس.
const MIGRATIONS = {
  2: (old) => migrateV1toV2(old),
  3: (s) => migrateV2toV3(s),
};

function countsOf(s) {
  return {
    products: ((s.products || s.items) || []).length,
    customers: (s.customers || []).length,
    suppliers: (s.suppliers || []).length,
    receipts: ((s.receipts || s.purchases) || []).length,
    sales: (s.sales || []).length,
    payments: (s.payments || []).length,
    returns: (s.returns || []).length,
    stockCounts: ((s.stockCounts || s.counts) || []).length,
  };
}

function sumOf(arr, field) {
  return Math.round((arr || []).reduce((t, x) => t + (Number(x && x[field]) || 0), 0) * 100) / 100;
}

function totalsOf(s) {
  return {
    openingQty: sumOf(s.products || s.items, 'opening'),
    customerOpening: sumOf(s.customers, 'opening'),
    supplierOpening: sumOf(s.suppliers, 'opening'),
    payments: sumOf(s.payments, 'amount'),
    openingCash: Number((s.settings || {}).openingCash) || 0,
  };
}

// مقارنة قبل/بعد: أي نقص في عدد مستند أو في مبلغ = الترحيل ضيّع بيانات
function verifyPreserved(before, after) {
  const problems = [];
  const a = countsOf(after);
  Object.keys(before.counts).forEach((k) => {
    if ((a[k] || 0) < before.counts[k]) problems.push(`${k}: ${before.counts[k]} → ${a[k] || 0}`);
  });
  const t = totalsOf(after);
  Object.keys(before.totals).forEach((k) => {
    if (Math.abs((t[k] || 0) - before.totals[k]) > 0.009) problems.push(`${k}: ${before.totals[k]} → ${t[k] || 0}`);
  });
  return problems;
}

export function runMigrations(parsed, from) {
  const before = { counts: countsOf(parsed), totals: totalsOf(parsed) };
  let cur;
  const steps = [];
  try {
    cur = JSON.parse(JSON.stringify(parsed));
    for (let v = from + 1; v <= SCHEMA; v++) {
      const fn = MIGRATIONS[v];
      if (!fn) throw new Error('مفيش خطوة ترحيل للنسخة ' + v);
      cur = fn(cur);
      cur.v = v;
      steps.push(v);
    }
  } catch (e) {
    return { ok: false, reason: 'migration_error', from, to: SCHEMA, steps, message: 'الترحيل فشل: ' + (e && e.message) };
  }
  const out = normalize(cur);
  out.meta = Object.assign({}, out.meta, {
    schemaVersion: SCHEMA, appVersion: APP_VERSION,
    migratedAt: new Date().toISOString(), migratedFrom: from, migrations: steps,
  });
  const problems = verifyPreserved(before, out);
  if (problems.length) {
    return { ok: false, reason: 'lost_data', from, to: SCHEMA, steps, problems, message: 'الترحيل ضيّع بيانات (' + problems.join(' · ') + ') — اتوقف والبيانات القديمة زي ما هي.' };
  }
  return { ok: true, from, to: SCHEMA, steps, store: out, checks: { before, after: { counts: countsOf(out), totals: totalsOf(out) } } };
}

// ---------- ترحيل نسخة 2 ← 3: توحيد شكل المستندات + بلوك meta ----------
// مش بيغيّر أي رقم: بيكمّل الحقول الناقصة بس (مخزن، تواريخ، معرّفات سطور).
function migrateV2toV3(old) {
  const s = JSON.parse(JSON.stringify(old || {}));
  const wh = DEFAULT_WAREHOUSE;
  s.settings = Object.assign({ businessName: 'اختبار العالمية', currency: 'ج.م', openingCash: 0, backupEveryDays: 7, lastBackup: null }, s.settings || {});
  s.warehouses = (Array.isArray(s.warehouses) && s.warehouses.length) ? s.warehouses : [{ id: wh, name: 'المخزن الرئيسي', isDefault: true }];
  const stamp = (d) => d.createdAt || (d.date ? String(d.date).slice(0, 10) + 'T00:00:00.000Z' : new Date().toISOString());
  s.products = (s.products || []).map((p) => {
    const baseUnit = p.baseUnit || (p.units && p.units[0] && p.units[0].name) || 'وحدة';
    const units = (Array.isArray(p.units) && p.units.length ? p.units : [{ name: baseUnit, factor: 1, price: p.price, cost: p.cost }])
      .map((u) => ({ name: u.name || baseUnit, factor: Number(u.factor) || 1, price: Number(u.price) || 0, cost: Number(u.cost) || 0 }));
    return Object.assign({}, p, {
      code: p.code || '', baseUnit, units,
      cost: Number(p.cost) || 0, price: Number(p.price) || 0,
      minQty: Number(p.minQty) || 0, opening: Number(p.opening) || 0,
      openingDate: p.openingDate || s.createdAt || todayISO(),
      warehouseId: p.warehouseId || wh, qty: Number(p.qty) || 0,
    });
  });
  s.customers = (s.customers || []).map((c) => Object.assign({}, c, { opening: Number(c.opening) || 0 }));
  s.suppliers = (s.suppliers || []).map((c) => Object.assign({}, c, { opening: Number(c.opening) || 0 }));
  const docs = (arr, prefix) => (arr || []).map((d) => Object.assign({}, d, {
    warehouseId: d.warehouseId || wh, createdAt: stamp(d),
    lines: (d.lines || []).map((l, i) => Object.assign({}, l, { id: l.id || `${prefix}_${d.id}_${i}` })),
  }));
  s.receipts = docs(s.receipts, 'rl');
  s.sales = docs(s.sales, 'sl');
  s.returns = docs(s.returns, 'rl');
  s.payments = (s.payments || []).map((p) => Object.assign({}, p, {
    allocations: Array.isArray(p.allocations) ? p.allocations : [], createdAt: stamp(p),
  }));
  s.cashMovements = (s.cashMovements || []).map((m, i) => Object.assign({}, m, { id: m.id || `cm_${i}` }));
  s.cashCounts = (s.cashCounts || []).map((c) => Object.assign({}, c, { createdAt: stamp(c) }));
  s.stockCounts = (s.stockCounts || []).map((c) => Object.assign({}, c, {
    warehouseId: c.warehouseId || wh, applied: !!c.applied, createdAt: stamp(c),
    lines: (c.lines || []).map((l) => Object.assign({}, l, { diff: Number(l.diff) || 0 })),
  }));
  return s;
}

// ---------- ترحيل نسخة 1 ----------
function migrateV1toV2(old) {
  const s = emptyStore();
  if (!old || typeof old !== 'object') return s;
  s.createdAt = old.createdAt || s.createdAt;
  s.settings = Object.assign(s.settings, old.settings || {});
  const items = old.items || [];
  s.products = items.map((it) => {
    const baseUnit = it.unit || 'وحدة';
    const units = [{ name: baseUnit, factor: 1, price: Number(it.price) || 0, cost: Number(it.cost) || 0 }];
    const pack = Math.max(1, Number(it.packSize) || 1);
    if (pack > 1) units.push({ name: 'كرتونة', factor: pack, price: round2((Number(it.price) || 0) * pack), cost: round2((Number(it.cost) || 0) * pack) });
    return {
      id: it.id, code: it.code || '', name: it.name, baseUnit, units,
      cost: Number(it.cost) || 0, price: Number(it.price) || 0,
      minQty: Number(it.minQty) || 0, opening: Number(it.opening) || 0,
      openingDate: old.createdAt || todayISO(), warehouseId: DEFAULT_WAREHOUSE, qty: 0,
    };
  });
  s.customers = (old.customers || []).map((c) => ({ ...c, opening: Number(c.opening) || 0 }));
  s.suppliers = (old.suppliers || []).map((c) => ({ ...c, opening: Number(c.opening) || 0 }));
  const prodOf = (itemId) => s.products.find((p) => p.id === itemId);
  s.receipts = (old.purchases || []).map((p) => ({
    id: p.id, no: p.no, invoiceNo: p.no, invoiceDate: p.date, date: p.date,
    supplierId: p.supplierId, rep: p.rep || '', note: p.note || '', photoId: p.photoId || null,
    warehouseId: DEFAULT_WAREHOUSE,
    lines: (p.lines || []).map((l) => {
      const prod = prodOf(l.itemId);
      const factor = Number(l.factor) || 1;
      const unit = l.unit || (prod ? prod.baseUnit : '');
      return {
        id: l.id || uid('rl'), productId: l.itemId, unit, factor,
        loadedQty: Number(l.qty) || 0, receivedQty: Number(l.qty) || 0, acceptedQty: Number(l.qty) || 0,
        unitCost: Number(l.cost) || 0, disc: Number(l.disc) || 0, expiry: null,
      };
    }),
    discount: Number(p.discount) || 0, printedTotal: p.printedTotal || null,
    paidNow: Number(p.paidNow) || 0, createdAt: p.createdAt || new Date().toISOString(),
  }));
  s.sales = (old.sales || []).map((x) => ({
    id: x.id, no: x.no, date: x.date, customerId: x.customerId, note: x.note || '',
    warehouseId: DEFAULT_WAREHOUSE,
    lines: (x.lines || []).map((l) => {
      const prod = prodOf(l.itemId);
      return {
        id: l.id || uid('sl'), productId: l.itemId,
        unit: l.unit || (prod ? prod.baseUnit : ''), factor: Number(l.factor) || 1,
        qty: Number(l.qty) || 0, unitPrice: Number(l.price) || 0, disc: Number(l.disc) || 0,
      };
    }),
    discount: Number(x.discount) || 0, printedTotal: x.printedTotal || null,
    paidNow: Number(x.paidNow) || 0, createdAt: x.createdAt || new Date().toISOString(),
  }));
  s.payments = (old.payments || []).map((p) => ({
    id: p.id, date: p.date, partyType: p.partyType, partyId: p.partyId,
    amount: Number(p.amount) || 0, method: p.method || 'cash', note: p.note || '',
    allocations: [], createdAt: p.createdAt || new Date().toISOString(),
  }));
  s.cashMovements = [];
  if (Number(s.settings.openingCash)) {
    s.cashMovements.push({ id: 'cm_open', date: s.createdAt.slice(0, 10), type: 'in', amount: Number(s.settings.openingCash), source: 'opening', refType: 'settings', refId: 'opening', note: 'رصيد افتتاحي' });
  }
  s.payments.filter((p) => (p.method || 'cash') === 'cash').forEach((p) => {
    s.cashMovements.push({
      id: 'cm_' + p.id, date: p.date, type: p.partyType === 'customer' ? 'in' : 'out',
      amount: p.amount, source: 'payment', refType: 'payment', refId: p.id, note: 'ترحيل دفعة',
    });
  });
  (old.expenses || []).forEach((e) => s.cashMovements.push({
    id: 'cm_' + e.id, date: e.date, type: 'out', amount: Number(e.amount) || 0,
    source: 'expense', refType: 'expense', refId: e.id, note: e.cat || 'مصروف',
  }));
  s.stockCounts = (old.counts || []).map((c) => ({
    id: c.id, date: c.date, warehouseId: DEFAULT_WAREHOUSE, applied: !!c.applied,
    createdAt: c.createdAt || new Date().toISOString(), note: c.note || '',
    lines: (c.lines || []).map((l) => ({
      productId: l.itemId, name: l.name, code: l.code, unit: l.unit,
      bookQty: Number(l.bookQty) || 0, countedQty: l.countedQty, cost: Number(l.cost) || 0, diff: Number(l.diff) || 0,
    })),
  }));
  return s;
}

// ---------- خزنة ----------
function addCashMovement(m, opts = {}) {
  const s = getStore();
  if (m.refType && m.refId) {
    const dup = s.cashMovements.find((x) => x.refType === m.refType && x.refId === m.refId && x.source === m.source);
    if (dup) return dup;
  }
  const mv = Object.assign({ id: uid('cm'), date: todayISO(), note: '' }, m);
  s.cashMovements.push(mv);
  save();
  return mv;
}

export function recordExpense({ date, amount, cat, note }) {
  const id = uid('exp');
  return addCashMovement({
    date: date || todayISO(), type: 'out', amount: Number(amount) || 0,
    source: 'expense', category: cat || 'مصاريف متنوعة',
    refType: 'expense', refId: id, note: [cat, note].filter(Boolean).join(' — '),
  });
}

export function addCapital({ date, amount, note }) {
  return addCashMovement({
    date: date || todayISO(), type: 'in', amount: Number(amount) || 0,
    source: 'capital', category: 'رأس المال الأساسي',
    refType: 'capital', refId: uid('cap'), note: note || 'ضخ رأس مال',
  });
}

// ---------- المرتجعات ----------
export function recordReturn({ date, customerId, type, lines, note, refunded }) {
  const s = getStore();
  const id = uid('ret');
  const doc = {
    id, no: String((s.returns || []).length + 1), date: date || todayISO(),
    customerId, type: type === 'expiry' ? 'expiry' : 'normal',
    lines: (lines || []).map((l) => ({ id: l.id || uid('rl'), ...l })),
    note: note || '', refunded: Number(refunded) || 0,
    warehouseId: DEFAULT_WAREHOUSE, createdAt: new Date().toISOString(),
  };
  s.returns.push(doc);
  if (doc.refunded > 0) {
    addCashMovement({
      date: doc.date, type: 'out', amount: doc.refunded, source: 'refund',
      refType: 'return', refId: id, note: 'رد نقدي — مرتجع ' + doc.no,
    });
  }
  save();
  return doc;
}

export function deleteReturn(id) {
  const s = getStore();
  s.returns = (s.returns || []).filter((r) => r.id !== id);
  s.cashMovements = s.cashMovements.filter((m) => !(m.source === 'refund' && m.refId === id));
  save();
}

export function deleteCashMovement(id) {
  const s = getStore();
  s.cashMovements = s.cashMovements.filter((m) => m.id !== id);
  save();
}

// ---------- دفعات مع تخصيص FIFO ----------
export function recordPayment({ date, partyType, partyId, amount, method, note }) {
  const s = getStore();
  const amt = round2(Number(amount) || 0);
  if (amt <= 0) return null;
  const docs = partyDocs(s, partyType, partyId);
  const { allocations } = allocateFIFO(docs, amt, {});
  const pay = {
    id: uid('pay'), date: date || todayISO(), partyType, partyId, amount: amt,
    method: method || 'cash', note: note || '', allocations,
    createdAt: new Date().toISOString(),
  };
  s.payments.push(pay);
  if ((pay.method || 'cash') === 'cash') {
    addCashMovement({
      date: pay.date, type: partyType === 'customer' ? 'in' : 'out', amount: amt,
      source: 'payment', refType: 'payment', refId: pay.id,
      note: (partyType === 'customer' ? 'تحصيل' : 'سداد') + (note ? ' — ' + note : ''),
    });
  }
  save();
  return pay;
}

export function deletePayment(id) {
  const s = getStore();
  s.payments = s.payments.filter((p) => p.id !== id);
  s.cashMovements = s.cashMovements.filter((m) => !(m.source === 'payment' && m.refId === id));
  save();
}

// دفعة مربوطة بمستند (مدفوع مع الفاتورة)
export function upsertDocPayment({ docType, docId, partyType, partyId, date, amount, note }) {
  const s = getStore();
  const id = 'pay_doc_' + docType + '_' + docId;
  const amt = round2(Number(amount) || 0);
  const idx = s.payments.findIndex((p) => p.id === id);
  if (amt <= 0) {
    if (idx >= 0) {
      s.payments.splice(idx, 1);
      s.cashMovements = s.cashMovements.filter((m) => !(m.source === 'payment' && m.refId === id));
      save();
    }
    return null;
  }
  const docs = partyDocs(s, partyType, partyId);
  const target = docs.find((d) => d.id === docId);
  const alloc = [];
  let pool = amt;
  if (target) {
    const take = Math.min(pool, target.total);
    if (take > 0) { alloc.push({ docType, docId, amount: round2(take) }); pool = round2(pool - take); }
  }
  if (pool > 0) {
    const rest = allocateFIFO(docs.filter((d) => d.id !== docId), pool, {});
    rest.allocations.forEach((a) => alloc.push(a));
  }
  const rec = {
    id, date: date || todayISO(), partyType, partyId, amount: amt,
    method: 'cash', note: note || '', allocations: alloc, createdAt: new Date().toISOString(),
  };
  if (idx >= 0) s.payments[idx] = rec; else s.payments.push(rec);
  s.cashMovements = s.cashMovements.filter((m) => !(m.source === 'payment' && m.refId === id));
  s.cashMovements.push({
    id: uid('cm'), date: rec.date, type: partyType === 'customer' ? 'in' : 'out',
    amount: amt, source: 'payment', refType: 'payment', refId: id,
    note: (partyType === 'customer' ? 'تحصيل' : 'سداد') + (note ? ' — ' + note : ''),
  });
  save();
  return rec;
}

export function deleteDocPayment(docType, docId) {
  const s = getStore();
  const id = 'pay_doc_' + docType + '_' + docId;
  s.payments = s.payments.filter((p) => p.id !== id);
  s.cashMovements = s.cashMovements.filter((m) => !(m.source === 'payment' && m.refId === id));
  save();
}

// ---------- جرد ----------
export function approveStockCount(id) {
  const s = getStore();
  const c = s.stockCounts.find((x) => x.id === id);
  if (!c) return { ok: false, reason: 'not_found' };
  if (c.applied) return { ok: false, reason: 'already_applied' };
  (c.lines || []).forEach((l) => {
    if (l.countedQty === null || l.countedQty === undefined || l.countedQty === '') { l.diff = 0; return; }
    l.diff = Math.round((Number(l.countedQty) || 0) - (Number(l.bookQty) || 0));
  });
  c.applied = true;
  c.appliedAt = new Date().toISOString();
  save();
  return { ok: true };
}

export function recordCashCount({ date, counted, note }) {
  const s = getStore();
  const expected = cashBalance(s).expected;
  const c = {
    id: uid('cc'), date: date || todayISO(), expected, counted: round2(Number(counted) || 0),
    diff: round2((Number(counted) || 0) - expected), note: note || '', createdAt: new Date().toISOString(),
  };
  s.cashCounts.push(c);
  save();
  return c;
}

// ---------- نسخة احتياطية ----------
export function exportJSON() {
  const s = getStore();
  const out = Object.assign({}, s, {
    v: SCHEMA,
    meta: Object.assign({}, s.meta, { schemaVersion: SCHEMA, appVersion: APP_VERSION, exportedAt: new Date().toISOString() }),
  });
  return JSON.stringify(out, null, 2);
}

export function importJSON(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch (e) { throw new Error('الملف مش JSON سليم'); }
  const from = detectVersion(parsed);
  if (!from) throw new Error('الملف مش نسخة احتياطية للتطبيق');
  if (from > SCHEMA) throw new Error(`الملف ده من نسخة أحدث (v${from}) من التطبيق اللي معاك (v${SCHEMA}). حدّث التطبيق الأول.`);

  let next;
  let report;
  if (from === SCHEMA) {
    next = normalize(parsed);
    report = { ok: true, from, to: SCHEMA, steps: [] };
  } else {
    report = runMigrations(parsed, from);
    if (!report.ok) throw new Error(report.message);
    next = report.store;
  }

  // بنحفظ نسخة خام من الملف اللي جاي ومن البيانات الحالية قبل ما نستبدلها
  try {
    const cur = localStorage.getItem(KEY);
    if (cur) localStorage.setItem(LASTGOOD_KEY, cur);
    if (from !== SCHEMA) localStorage.setItem(BACKUP_PREFIX + from, text);
  } catch (_) {}

  lock = null;
  cache = normalize(next);
  lastReport = Object.assign({ imported: true }, report);
  save();
  return cache;
}

// ---------- صور الفواتير ----------
const DB_NAME = 'makzani_photos';
const STORE = 'photos';
let dbp = null;
function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
export async function putPhoto(id, blob) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, id);
    tx.oncomplete = () => resolve(id);
    tx.onerror = () => reject(tx.error);
  });
}
export async function getPhoto(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(id);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => reject(r.error);
  });
}
export async function delPhoto(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- بيانات تجريبية ----------
export function seedDemo() {
  const s = emptyStore();
  s.settings.businessName = 'اختبار العالمية';
  s.settings.openingCash = 5000;
  const mk = (name, code, baseUnit, units, cost, price, opening, min) => ({
    id: uid('prd'), code, name, baseUnit, units,
    cost, price, opening, qty: 0, minQty: min, warehouseId: DEFAULT_WAREHOUSE,
    openingDate: todayISO(),
  });
  s.products = [
    mk('أرز مصري فاخر 5 كيلو', '1012', 'شيكارة',
      [{ name: 'شيكارة', factor: 1, price: 185, cost: 175 }, { name: 'كرتونة', factor: 12, price: 2220, cost: 2100 }], 175, 185, 24, 6),
    mk('سكر ناعم معبأ 1 كيلو', '1025', 'كرتونة',
      [{ name: 'كرتونة', factor: 1, price: 320, cost: 305 }], 305, 320, 10, 4),
    mk('شاي العروسة 250 جم', '1078', 'علبة',
      [{ name: 'علبة', factor: 1, price: 25, cost: 22 }, { name: 'كرتونة', factor: 24, price: 570, cost: 528 }], 22, 25, 240, 48),
    mk('مياه معدنية 600 مل', '1150', 'قطعة',
      [{ name: 'قطعة', factor: 1, price: 3.25, cost: 2.9 }, { name: 'كرتونة', factor: 12, price: 39, cost: 34.8 }], 2.9, 3.25, 240, 60),
  ];
  s.customers = [
    { id: uid('cus'), name: 'سوبر ماركت الحرية', phone: '01001234567', area: 'الفيوم', opening: 0 },
    { id: uid('cus'), name: 'بقالة النور', phone: '01109876543', area: 'سنورس', opening: 0 },
  ];
  s.suppliers = [
    { id: uid('sup'), name: 'شركة النور لتوزيع المواد الغذائية', phone: '0842345678', opening: 0 },
    { id: uid('sup'), name: 'أولاد سليمان للتجارة', phone: '01000111222', opening: 0 },
  ];
  s.customerPrices = [{ customerId: s.customers[0].id, productId: s.products[0].id, unit: 'شيكارة', price: 180 }];
  s.receipts = [{
    id: uid('rec'), no: '1', invoiceNo: '2841', invoiceDate: todayISO(), date: todayISO(),
    supplierId: s.suppliers[0].id, rep: 'محمد سيد', note: '', photoId: null, warehouseId: DEFAULT_WAREHOUSE,
    lines: [
      { id: uid('rl'), productId: s.products[0].id, unit: 'شيكارة', factor: 1, loadedQty: 24, receivedQty: 24, acceptedQty: 24, unitCost: 175, disc: 0, expiry: null },
      { id: uid('rl'), productId: s.products[1].id, unit: 'كرتونة', factor: 1, loadedQty: 10, receivedQty: 10, acceptedQty: 10, unitCost: 305, disc: 0, expiry: null },
    ],
    discount: 0, printedTotal: 7250, paidNow: 2000, createdAt: new Date().toISOString(),
  }];
  s.sales = [{
    id: uid('sal'), no: '1', date: todayISO(), customerId: s.customers[0].id, note: '', warehouseId: DEFAULT_WAREHOUSE,
    lines: [
      { id: uid('sl'), productId: s.products[0].id, unit: 'شيكارة', factor: 1, qty: 4, unitPrice: 180, disc: 0 },
      { id: uid('sl'), productId: s.products[2].id, unit: 'علبة', factor: 1, qty: 12, unitPrice: 25, disc: 0 },
    ],
    discount: 0, printedTotal: 1020, paidNow: 0, createdAt: new Date().toISOString(),
  }];
  s.payments = [];
  s.cashMovements = [{ id: 'cm_open', date: todayISO(), type: 'in', amount: 5000, source: 'opening', refType: 'settings', refId: 'opening', note: 'رصيد افتتاحي' }];
  setStore(s);
  // دفعة الاستلام الأولي
  recordPayment({ date: todayISO(), partyType: 'supplier', partyId: s.suppliers[0].id, amount: 2000, method: 'cash', note: 'مع الفاتورة 2841' });
  return getStore();
}
