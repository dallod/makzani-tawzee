// التخزين: بيانات التطبيق في localStorage، وصور الفواتير في IndexedDB
import { uid, todayISO } from './util.js';

const KEY = 'makzani_dist_v1';

export function emptyStore() {
  return {
    v: 1,
    createdAt: new Date().toISOString(),
    settings: {
      businessName: 'مخزني للتوزيع',
      currency: 'ج.م',
      openingCash: 0,
      backupEveryDays: 7,
      lastBackup: null,
    },
    items: [],
    customers: [],
    suppliers: [],
    purchases: [],
    sales: [],
    payments: [],
    expenses: [],
    counts: [],
  };
}

let cache = null;

export function load() {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      cache = Object.assign(emptyStore(), parsed);
      cache.settings = Object.assign(emptyStore().settings, parsed.settings || {});
      ['items', 'customers', 'suppliers', 'purchases', 'sales', 'payments', 'expenses', 'counts']
        .forEach((k) => { if (!Array.isArray(cache[k])) cache[k] = []; });
      return cache;
    }
  } catch (e) {
    console.error('load failed', e);
  }
  cache = emptyStore();
  save();
  return cache;
}

export function save() {
  if (!cache) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch (e) {
    console.error('save failed', e);
    alert('مقدرتش أحفظ. مساحة المتصفح ممكن تكون مليانة — اعمل نسخة احتياطية وامسح صور قديمة.');
  }
}

export function setStore(next) {
  cache = next;
  save();
}

export function resetStore() {
  cache = emptyStore();
  save();
  return cache;
}

export function newId(p = 'id') { return uid(p); }

// ---------- صور الفواتير (IndexedDB) ----------
const DB_NAME = 'makzani_photos';
const STORE = 'photos';
let dbp = null;

function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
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

// ---------- نسخة احتياطية ----------
export function exportJSON() {
  const s = load();
  return JSON.stringify(s, null, 2);
}

export function importJSON(text) {
  const parsed = JSON.parse(text);
  if (!parsed || !Array.isArray(parsed.items)) throw new Error('الملف مش نسخة احتياطية للتطبيق');
  const s = Object.assign(emptyStore(), parsed);
  s.settings = Object.assign(emptyStore().settings, parsed.settings || {});
  setStore(s);
  return s;
}

// ---------- بيانات تجريبية ----------
export function seedDemo() {
  const s = emptyStore();
  s.settings.businessName = 'مخزن دالو للتوزيع';
  const mk = (name, code, unit, cost, price, q, min, packSize = 1) => ({
    id: newId('itm'), code, name, unit, cost, price, opening: q, qty: q, minQty: min, cat: 'بقالة', packSize,
  });
  s.items = [
    mk('أرز مصري فاخر 5 كيلو', '1012', 'شيكارة', 175, 185, 24, 6, 12),
    mk('سكر ناعم معبأ 1 كيلو', '1025', 'كرتونة', 305, 320, 10, 4, 1),
    mk('زيت عافية 1 لتر', '1041', 'كرتونة', 520, 540, 8, 3),
    mk('مكرونة إيطالية 400 جم', '1056', 'كرتونة', 230, 245, 12, 5),
    mk('شاي العروسة 250 جم', '1078', 'كرتونة', 590, 610, 6, 2),
    mk('صلصة طماطم 320 جم', '1088', 'كرتونة', 270, 285, 9, 3),
    mk('لبن جهينة بودرة 400 جم', '1103', 'كرتونة', 715, 740, 5, 2),
    mk('تونة قطع نور 180 جم', '1119', 'كرتونة', 860, 890, 7, 2),
    mk('مياه معدنية 600 مل', '1150', 'كرتونة', 70, 78, 20, 8),
  ];
  s.customers = [
    { id: newId('cus'), name: 'سوبر ماركت الحرية', phone: '01001234567', area: 'الفيوم', opening: 0, notes: '' },
    { id: newId('cus'), name: 'بقالة النور', phone: '01109876543', area: 'سنورس', opening: 0, notes: '' },
    { id: newId('cus'), name: 'محل الأمانة', phone: '01223334444', area: 'إطسا', opening: 0, notes: '' },
  ];
  s.suppliers = [
    { id: newId('sup'), name: 'شركة النور لتوزيع المواد الغذائية', phone: '0842345678', notes: '' },
    { id: newId('sup'), name: 'جهينة — موزع الفيوم', phone: '01000111222', notes: '' },
  ];
  const d = todayISO();
  s.purchases = [{
    id: newId('pur'), no: '2841', supplierId: s.suppliers[0].id, date: d,
    lines: [
      { itemId: s.items[0].id, qty: 24, cost: 175 },
      { itemId: s.items[1].id, qty: 10, cost: 305 },
      { itemId: s.items[2].id, qty: 8, cost: 520 },
    ],
    discount: 0, printedTotal: 11410, note: '', photoId: null, createdAt: new Date().toISOString(),
  }];
  s.sales = [{
    id: newId('sal'), no: '1', customerId: s.customers[0].id, date: d,
    lines: [
      { itemId: s.items[0].id, qty: 4, price: 185 },
      { itemId: s.items[1].id, qty: 2, price: 320 },
    ],
    discount: 0, printedTotal: 1380, note: '', createdAt: new Date().toISOString(),
  }];
  s.payments = [{ id: newId('pay'), date: d, partyType: 'customer', partyId: s.customers[0].id, amount: 500, method: 'cash', note: 'دفعة أولى' }];
  s.expenses = [{ id: newId('exp'), date: d, amount: 150, cat: 'نقل', note: 'أجرة عربية' }];
  setStore(s);
  return s;
}
