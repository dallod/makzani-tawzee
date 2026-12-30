// التخزين والعمليات — نسخة 2
import { uid, todayISO, round2 } from './util.js';
import { partyDocs, partyLedger, allocateFIFO, cashBalance, DEFAULT_WAREHOUSE } from './logic.js';

const KEY = 'makzani_dist_v1';       // نفس المفتاح: بنرحّل البيانات القديمة بدل ما نضيعها
const SCHEMA = 2;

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

export function load() {
  if (cache) return cache;
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      cache = parsed && parsed.v === SCHEMA ? normalize(parsed) : migrate(parsed);
      save();
      return cache;
    } catch (e) {
      console.error('load failed', e);
    }
  }
  cache = emptyStore();
  save();
  return cache;
}

function normalize(s) {
  const base = emptyStore();
  const out = Object.assign(base, s);
  out.settings = Object.assign(base.settings, s.settings || {});
  ['warehouses', 'products', 'customers', 'suppliers', 'customerPrices', 'receipts', 'sales', 'payments', 'returns', 'cashMovements', 'cashCounts', 'stockCounts']
    .forEach((k) => { if (!Array.isArray(out[k])) out[k] = []; });
  if (!out.warehouses.length) out.warehouses = base.warehouses;
  return out;
}

export function save() {
  if (!cache) return;
  try { localStorage.setItem(KEY, JSON.stringify(cache)); }
  catch (e) { console.error('save failed', e); alert('مقدرتش أحفظ — المساحة ممكن تكون مليانة.'); }
}

export function setStore(next) { cache = normalize(next); save(); return cache; }
export function getStore() { return cache || load(); }
export function resetStore() { cache = emptyStore(); save(); return cache; }

// ---------- ترحيل نسخة 1 ----------
function migrate(old) {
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
export function exportJSON() { return JSON.stringify(getStore(), null, 2); }

export function importJSON(text) {
  const parsed = JSON.parse(text);
  if (!parsed || (!Array.isArray(parsed.products) && !Array.isArray(parsed.items))) throw new Error('الملف مش نسخة احتياطية للتطبيق');
  cache = parsed.v === SCHEMA ? normalize(parsed) : migrate(parsed);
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
