// منطق العمل — نسخة 2: وحدات متعددة، حركات مخزون مربوطة بالمستندات، خزنة، عجز
import { round2, daysBetween, todayISO, withUnit } from './util.js';

export const DEFAULT_WAREHOUSE = 'wh_main';

// ---------- الوحدات ----------
export function unitOf(product, unitName) {
  if (!product) return { name: '', factor: 1, price: 0, cost: 0 };
  const units = product.units || [];
  const u = units.find((x) => x.name === unitName);
  if (u) return u;
  const base = units.find((x) => Number(x.factor) === 1) || units[0];
  return base || { name: product.baseUnit || 'وحدة', factor: 1, price: product.price || 0, cost: product.cost || 0 };
}

export function factorOf(line, product) {
  const f = Number(line && line.factor);
  if (f > 0) return f;
  return Number(unitOf(product, line && line.unit).factor) || 1;
}

// الكمية بأصغر وحدة (عدد صحيح)
export function baseQty(line, product) {
  const q = Number(line && line.qty) || 0;
  return Math.round(q * factorOf(line, product));
}

export function unitPriceOf(line, product) {
  const p = Number(line && line.unitPrice);
  if (p > 0) return p;
  return Number(unitOf(product, line && line.unit).price) || 0;
}

export function unitCostOf(line, product) {
  const c = Number(line && line.unitCost);
  if (c > 0) return c;
  return Number(unitOf(product, line && line.unit).cost) || 0;
}

// قيمة السطر بالقرش (سعر الوحدة × الكمية − خصم السطر)
export function lineValue(line, product) {
  const q = Number(line && line.qty) || 0;
  const price = unitPriceOf(line, product);
  const disc = Number(line && line.disc) || 0;
  return Math.round(q * Math.round(price * 100) - Math.round(disc * 100)) / 100;
}

export function lineCostValue(line, product) {
  const q = Number(line && line.qty) || 0;
  return Math.round(q * Math.round(unitCostOf(line, product) * 100)) / 100;
}

export function productById(store, id) { return (store.products || []).find((p) => p.id === id); }
export function partyById(store, type, id) {
  const arr = type === 'customer' ? store.customers : store.suppliers;
  return (arr || []).find((x) => x.id === id);
}

// ---------- حركات المخزون ----------
// كل حركة مربوطة بمستندها: refType / refId / refLineId
export function buildMoves(store) {
  const moves = [];
  const push = (m) => moves.push(m);

  (store.products || []).forEach((p) => {
    const opening = Number(p.opening) || 0;
    if (opening) push({
      id: 'mv_open_' + p.id, date: p.openingDate || store.createdAt || todayISO(),
      productId: p.id, warehouseId: p.warehouseId || DEFAULT_WAREHOUSE,
      qty: Math.round(opening), refType: 'opening', refId: p.id, refLineId: null,
      unitCost: Number(p.cost) || 0, label: 'رصيد افتتاحي',
    });
  });

  (store.receipts || []).forEach((r) => {
    (r.lines || []).forEach((l) => {
      const p = productById(store, l.productId);
      const qty = Math.round((Number(l.acceptedQty) || 0) * factorOf(l, p));
      if (!qty) return;
      push({
        id: 'mv_rec_' + r.id + '_' + l.id, date: r.date,
        productId: l.productId, warehouseId: r.warehouseId || DEFAULT_WAREHOUSE,
        qty, refType: 'receipt', refId: r.id, refLineId: l.id,
        unitCost: unitCostOf(l, p), label: 'استلام ' + (r.invoiceNo || r.no || ''),
      });
    });
  });

  (store.sales || []).forEach((s) => {
    (s.lines || []).forEach((l) => {
      const p = productById(store, l.productId);
      const qty = Math.round((Number(l.qty) || 0) * factorOf(l, p));
      if (!qty) return;
      push({
        id: 'mv_sal_' + s.id + '_' + l.id, date: s.date,
        productId: l.productId, warehouseId: s.warehouseId || DEFAULT_WAREHOUSE,
        qty: -qty, refType: 'sale', refId: s.id, refLineId: l.id,
        unitCost: unitCostOf(l, p), label: 'بيع ' + (s.no || ''),
      });
    });
  });

  (store.returns || []).forEach((r) => {
    (r.lines || []).forEach((l) => {
      const p = productById(store, l.productId);
      const qty = Math.round((Number(l.qty) || 0) * factorOf(l, p));
      if (!qty) return;
      push({
        id: 'mv_ret_' + r.id + '_' + l.id, date: r.date,
        productId: l.productId, warehouseId: r.warehouseId || DEFAULT_WAREHOUSE,
        qty, refType: r.type === 'expiry' ? 'return_expiry' : 'return',
        refId: r.id, refLineId: l.id,
        unitCost: Number(unitCostOf(l, p)) || 0,
        label: (r.type === 'expiry' ? 'مرتجع صلاحية ' : 'مرتجع ') + (r.no || ''),
      });
    });
  });

  (store.stockCounts || []).forEach((c) => {
    if (!c.applied) return;
    (c.lines || []).forEach((l) => {
      const d = Math.round(Number(l.diff) || 0);
      if (!d) return;
      push({
        id: 'mv_cnt_' + c.id + '_' + l.productId, date: c.date,
        productId: l.productId, warehouseId: c.warehouseId || DEFAULT_WAREHOUSE,
        qty: d, refType: 'stock_count', refId: c.id, refLineId: l.productId,
        unitCost: Number(l.cost) || 0, label: 'تسوية جرد',
      });
    });
  });

  return moves.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
}

export function rebuildStock(store) {
  const moves = buildMoves(store);
  const byProduct = new Map();
  (store.products || []).forEach((p) => byProduct.set(p.id, 0));
  moves.forEach((m) => {
    if (m.refType === 'return_expiry') return;   // التالف/المنتهي مش مخزون قابل للبيع
    if (byProduct.has(m.productId)) byProduct.set(m.productId, byProduct.get(m.productId) + m.qty);
  });
  (store.products || []).forEach((p) => { p.qty = byProduct.get(p.id) || 0; });
  return store;
}

export function stockOf(store, productId) {
  return (productById(store, productId) || {}).qty || 0;
}

export function damagedQty(store, productId) {
  return buildMoves(store).filter((m) => m.productId === productId && m.refType === 'return_expiry')
    .reduce((a, m) => a + m.qty, 0);
}

// كارت الصنف: حركات صنف واحد برصيد متحرك (مرتجع الصلاحية ظاهر لكن مش بيغير الرصيد القابل للبيع)
export function productCard(store, productId) {
  const product = productById(store, productId) || null;
  const moves = buildMoves(store).filter((m) => m.productId === productId);
  let balance = 0;
  let inQty = 0;
  let outQty = 0;
  let damagedQtyTotal = 0;
  const rows = moves.map((m) => {
    const qty = Number(m.qty) || 0;
    const damaged = m.refType === 'return_expiry';
    if (damaged) {
      damagedQtyTotal += qty;
    } else {
      balance += qty;
      if (qty > 0) inQty += qty;
      else if (qty < 0) outQty += Math.abs(qty);
    }
    return {
      date: m.date,
      label: m.label || '',
      refType: m.refType,
      refId: m.refId,
      qty,
      balance,
      unitCost: Number(m.unitCost) || 0,
      value: round2(qty * (Number(m.unitCost) || 0)),
      damaged,
    };
  });
  const closing = balance;
  const closingValue = round2(closing * (Number(product && product.cost) || 0));
  return {
    product,
    rows,
    totals: { inQty, outQty, damagedQty: damagedQtyTotal, closing, closingValue },
  };
}

export function damagedValue(store) {
  return round2((store.products || []).reduce((s, p) => s + damagedQty(store, p.id) * (Number(p.cost) || 0), 0));
}

export function stockValue(store) {
  return round2((store.products || []).reduce((s, p) => s + (Number(p.qty) || 0) * (Number(p.cost) || 0), 0));
}

export function lowStock(store) {
  return (store.products || [])
    .filter((p) => Number(p.minQty || 0) > 0 && Number(p.qty) <= Number(p.minQty))
    .sort((a, b) => (a.qty - a.minQty) - (b.qty - b.minQty));
}

// رصيد الصنف قبل تاريخ معين (لاختبارات البيع والجرد)
export function stockBefore(store, productId, dateISO) {
  return buildMoves(store).filter((m) => m.productId === productId && String(m.date) < String(dateISO))
    .reduce((a, m) => a + m.qty, 0);
}

// ---------- المستندات ----------
// قيمة فاتورة المورد: المستلم × تكلفة الوحدة − خصم
export function receiptValue(r) {
  const gross = (r.lines || []).reduce((s, l) => {
    const q = Number(l.receivedQty);
    const qty = isFinite(q) && q !== null ? q : Number(l.acceptedQty) || 0;
    return s + Math.round(qty * Math.round((Number(l.unitCost) || 0) * 100));
  }, 0);
  const disc = Math.round((Number(r.discount) || 0) * 100);
  return round2((gross - disc) / 100);
}

export function receiptTotal(r) {
  const printed = Number(r.printedTotal);
  if (r.printedTotal !== null && r.printedTotal !== undefined && r.printedTotal !== '' && printed > 0) return round2(printed);
  return receiptValue(r);
}

export function receiptStockValue(r, store) {
  return round2((r.lines || []).reduce((s, l) => {
    const p = productById(store, l.productId);
    return s + (Number(l.acceptedQty) || 0) * Math.round((Number(unitCostOf(l, p)) || 0) * 100) / 100;
  }, 0));
}

export function returnTotal(r, store) {
  const gross = (r.lines || []).reduce((s, l) => {
    const p = productById(store, l.productId);
    const q = Number(l.qty) || 0;
    return s + Math.round(q * Math.round(unitPriceOf(l, p) * 100) - Math.round((Number(l.disc) || 0) * 100));
  }, 0);
  return round2(gross / 100);
}

export function saleLinesTotal(s, store) {
  return round2((s.lines || []).reduce((sum, l) => sum + lineValue(l, productById(store, l.productId)), 0));
}

export function saleTotal(s, store) {
  const printed = Number(s.printedTotal);
  if (s.printedTotal !== null && s.printedTotal !== undefined && s.printedTotal !== '' && printed > 0) return round2(printed);
  return round2(saleLinesTotal(s, store) - (Number(s.discount) || 0));
}

export function receiptDiff(r) {
  return round2((r.lines || []).reduce((s, l) => {
    const loaded = Number(l.loadedQty);
    const received = Number(l.receivedQty);
    const accepted = Number(l.acceptedQty);
    const base = isFinite(received) && l.receivedQty !== null && l.receivedQty !== '' ? received : (Number(l.acceptedQty) || 0);
    const short = isFinite(loaded) && l.loadedQty !== null && l.loadedQty !== '' ? loaded - base : 0;
    return s + short;
  }, 0));
}

// ---------- الأطراف والحسابات ----------
export function partyDocs(store, partyType, partyId) {
  if (partyType === 'customer') {
    return (store.sales || []).filter((s) => s.customerId === partyId).map((s) => ({
      docType: 'sale', id: s.id, no: s.no, date: s.date, total: saleTotal(s, store),
    })).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
  }
  return (store.receipts || []).filter((r) => r.supplierId === partyId).map((r) => ({
    docType: 'receipt', id: r.id, no: r.invoiceNo || r.no, date: r.date, total: receiptTotal(r),
  })).sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
}

export function partyPayments(store, partyType, partyId) {
  return (store.payments || []).filter((p) => p.partyType === partyType && p.partyId === partyId)
    .slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

// توزيع مبلغ على أقدم المستندات (FIFO) — بيرجّع التخصيص
export function allocateFIFO(docs, amount, alreadyAllocated) {
  let pool = Math.round(amount * 100);
  const out = [];
  docs.forEach((d) => {
    if (pool <= 0) return;
    const paid = Math.round(((alreadyAllocated && alreadyAllocated[d.docType + ':' + d.id]) || 0) * 100);
    const remaining = Math.round(d.total * 100) - paid;
    if (remaining <= 0) return;
    const take = Math.min(pool, remaining);
    out.push({ docType: d.docType, docId: d.id, amount: take / 100 });
    pool -= take;
  });
  return { allocations: out, unallocated: pool / 100 };
}

export function partyLedger(store, partyType, partyId, refDate = todayISO()) {
  const party = partyById(store, partyType, partyId);
  const docs = partyDocs(store, partyType, partyId).map((d) => ({
    ...d, paid: 0, remaining: 0, days: daysBetween(d.date, refDate),
  }));
  const payments = partyPayments(store, partyType, partyId);
  const paidByDoc = {};
  let unallocatedPool = 0;
  payments.forEach((p) => {
    const allocs = p.allocations || [];
    if (!allocs.length) { unallocatedPool += Number(p.amount) || 0; return; }
    allocs.forEach((a) => {
      const k = a.docType + ':' + a.docId;
      paidByDoc[k] = round2((paidByDoc[k] || 0) + (Number(a.amount) || 0));
    });
  });
  // المدفوعات من غير تخصيص تتوزع FIFO
  if (unallocatedPool > 0) {
    const extra = allocateFIFO(docs, unallocatedPool, paidByDoc);
    extra.allocations.forEach((a) => {
      const k = a.docType + ':' + a.docId;
      paidByDoc[k] = round2((paidByDoc[k] || 0) + a.amount);
    });
  }
  docs.forEach((d) => {
    d.paid = round2(paidByDoc[d.docType + ':' + d.id] || 0);
    d.remaining = round2(Math.max(0, d.total - d.paid));
  });
  const paidTotal = round2(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const opening = Number(party && party.opening) || 0;
  const totalDocs = round2(docs.reduce((s, d) => s + d.total, 0));
  const returns = (store.returns || []).filter((r) => r.customerId === partyId && partyType === 'customer')
    .map((r) => ({ id: r.id, no: r.no, date: r.date, type: r.type, total: returnTotal(r, store), refunded: Number(r.refunded) || 0 }))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const totalReturns = round2(returns.reduce((s, r) => s + r.total, 0));
  const refundedTotal = round2(returns.reduce((s, r) => s + r.refunded, 0));
  // موجب = مستحق على الطرف (محل عليه / موزع ليّ)
  const balance = round2(opening + totalDocs - totalReturns - paidTotal + refundedTotal);
  const aging = { d0: 0, d30: 0, d60: 0, d90: 0 };
  docs.forEach((d) => {
    if (d.remaining <= 0.009) return;
    if (d.days <= 30) aging.d0 = round2(aging.d0 + d.remaining);
    else if (d.days <= 60) aging.d30 = round2(aging.d30 + d.remaining);
    else if (d.days <= 90) aging.d60 = round2(aging.d60 + d.remaining);
    else aging.d90 = round2(aging.d90 + d.remaining);
  });
  return { party, docs, returns, payments, paidTotal, totalDocs, totalReturns, refundedTotal, opening, balance, aging, overpaid: round2(Math.max(0, paidTotal - (opening + totalDocs - totalReturns))) };
}

export function receivables(store) {
  let total = 0, positive = 0, credits = 0; const rows = [];
  (store.customers || []).forEach((c) => {
    const l = partyLedger(store, 'customer', c.id);
    if (Math.abs(l.balance) > 0.009) {
      rows.push({ party: c, balance: l.balance, aging: l.aging });
      total = round2(total + l.balance);
      if (l.balance > 0) positive = round2(positive + l.balance);
      else credits = round2(credits - l.balance);
    }
  });
  rows.sort((a, b) => b.balance - a.balance);
  return { total, positive, credits, rows };
}

export function payables(store) {
  let total = 0, positive = 0, credits = 0; const rows = [];
  (store.suppliers || []).forEach((s) => {
    const l = partyLedger(store, 'supplier', s.id);
    if (Math.abs(l.balance) > 0.009) {
      rows.push({ party: s, balance: l.balance, aging: l.aging });
      total = round2(total + l.balance);
      if (l.balance > 0) positive = round2(positive + l.balance);
      else credits = round2(credits - l.balance);
    }
  });
  rows.sort((a, b) => b.balance - a.balance);
  return { total, positive, credits, rows };
}

// ---------- الخزنة ----------
export function cashBalance(store) {
  const moves = store.cashMovements || [];
  const inn = round2(moves.filter((m) => m.type === 'in').reduce((s, m) => s + (Number(m.amount) || 0), 0));
  const out = round2(moves.filter((m) => m.type === 'out').reduce((s, m) => s + (Number(m.amount) || 0), 0));
  return { inn, out, expected: round2(inn - out) };
}

export function lastCashCount(store) {
  return (store.cashCounts || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null;
}

// ---------- الجرد ----------
export function countStats(count) {
  let counted = 0, diffCount = 0, shortageQty = 0, surplusQty = 0, shortageValue = 0, surplusValue = 0;
  (count.lines || []).forEach((l) => {
    if (l.countedQty === null || l.countedQty === undefined || l.countedQty === '') return;
    counted++;
    const d = Math.round((Number(l.countedQty) || 0) - (Number(l.bookQty) || 0));
    if (d !== 0) {
      diffCount++;
      if (d < 0) { shortageQty += Math.abs(d); shortageValue = round2(shortageValue + Math.abs(d) * (Number(l.cost) || 0)); }
      else { surplusQty += d; surplusValue = round2(surplusValue + d * (Number(l.cost) || 0)); }
    }
  });
  return { total: (count.lines || []).length, counted, diffCount, shortageQty, surplusQty, shortageValue, surplusValue, net: round2(surplusValue - shortageValue) };
}

export function compareCounts(prev, cur) {
  if (!prev || !cur) return [];
  const prevMap = new Map((prev.lines || []).map((l) => [l.productId, l]));
  const rows = [];
  (cur.lines || []).forEach((l) => {
    const p = prevMap.get(l.productId);
    if (!p) return;
    if (l.countedQty === null || l.countedQty === undefined || l.countedQty === '') return;
    const curDiff = Math.round((Number(l.countedQty) || 0) - (Number(l.bookQty) || 0));
    const prevDiff = Math.round((Number(p.countedQty) || 0) - (Number(p.bookQty) || 0));
    if (curDiff !== 0 || prevDiff !== 0) {
      rows.push({
        productId: l.productId, name: l.name, unit: l.unit,
        prevDiff, curDiff, value: round2(curDiff * (Number(l.cost) || 0)),
        repeat: prevDiff !== 0 && curDiff !== 0,
      });
    }
  });
  rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return rows;
}

// ---------- العجز: رقمين بس ----------
export function stockDeficit(store) {
  const applied = (store.stockCounts || []).filter((c) => c.applied)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const last = applied[0] || null;
  if (!last) return { value: 0, qty: 0, count: null };
  const st = countStats(last);
  return { value: round2(-st.shortageValue), qty: st.shortageQty, count: last };
}

export function deficitReport(store, opts = {}) {
  const cash = cashBalance(store);
  const cashCount = opts.cashCount || lastCashCount(store);
  const cashDeficit = cashCount
    ? { expected: Number(cashCount.expected) || 0, counted: Number(cashCount.counted) || 0, value: round2((Number(cashCount.counted) || 0) - (Number(cashCount.expected) || 0)), at: cashCount.date, id: cashCount.id }
    : { expected: cash.expected, counted: null, value: null, at: null, id: null };
  const sd = stockDeficit(store);
  return {
    cash: cashDeficit,
    stock: { value: sd.value, qty: sd.qty, at: sd.count ? sd.count.date : null, id: sd.count ? sd.count.id : null },
  };
}

// مراجعة المستندات والحسابات — مش جزء من رقمي العجز
export function reviewFindings(store) {
  const out = [];
  const push = (f) => { if (Math.abs(f.amount) >= 0.5) out.push(f); };
  const supName = (id) => (partyById(store, 'supplier', id) || {}).name || 'موزع محذوف';
  const cusName = (id) => (partyById(store, 'customer', id) || {}).name || 'محل محذوف';

  // فرق بين الإجمالي المطبوع ومجموع السطور
  (store.receipts || []).forEach((r) => {
    const printed = Number(r.printedTotal) || 0;
    if (printed > 0) {
      const diff = round2(printed - receiptValue(r));
      if (Math.abs(diff) >= 0.5) push({
        kind: 'receipt_total', amount: Math.abs(diff),
        title: 'إجمالي فاتورة المورد مش مطابق لسطورها',
        detail: `فاتورة ${r.invoiceNo || r.no || ''} — ${supName(r.supplierId)}: السطور ${receiptValue(r).toFixed(2)} والمطبوع ${printed.toFixed(2)}.`,
        refs: [{ type: 'receipt', id: r.id, label: 'فاتورة ' + (r.invoiceNo || '') }],
      });
    }
  });
  (store.sales || []).forEach((s) => {
    const printed = Number(s.printedTotal) || 0;
    if (printed > 0) {
      const net = round2(saleLinesTotal(s, store) - (Number(s.discount) || 0));
      const diff = round2(printed - net);
      if (Math.abs(diff) >= 0.5) push({
        kind: 'sale_total', amount: Math.abs(diff),
        title: 'إجمالي فاتورة بيع مش مطابق لسطورها',
        detail: `فاتورة ${s.no || ''} — ${cusName(s.customerId)}: السطور ${net.toFixed(2)} والمطبوع ${printed.toFixed(2)}.`,
        refs: [{ type: 'sale', id: s.id, label: 'فاتورة ' + (s.no || '') }],
      });
    }
  });

  // فواتير مكررة (نفس الطرف + نفس الرقم)
  ['receipts', 'sales'].forEach((coll) => {
    const seen = new Map();
    (store[coll] || []).forEach((d) => {
      const no = String(coll === 'receipts' ? d.invoiceNo || d.no : d.no || '').trim();
      if (!no) return;
      const pid = coll === 'receipts' ? d.supplierId : d.customerId;
      const k = pid + '|' + no;
      if (seen.has(k)) push({
        kind: 'duplicate', amount: coll === 'receipts' ? receiptTotal(d) : saleTotal(d, store),
        title: 'مستند مسجل مرتين',
        detail: `${coll === 'receipts' ? 'فاتورة مورد' : 'فاتورة بيع'} رقم ${no} مسجلة أكتر من مرة لنفس الطرف.`,
        refs: [{ type: coll === 'receipts' ? 'receipt' : 'sale', id: d.id, label: 'رقم ' + no }],
      });
      else seen.set(k, d.id);
    });
  });

  // فرق استلام
  (store.receipts || []).forEach((r) => {
    (r.lines || []).forEach((l) => {
      const p = productById(store, l.productId);
      const loaded = Number(l.loadedQty), received = Number(l.receivedQty), accepted = Number(l.acceptedQty);
      if (isFinite(loaded) && loaded > 0 && isFinite(received) && received < loaded) {
        const short = round2(loaded - received);
        push({
          kind: 'receipt_short', amount: round2(short * (Number(unitCostOf(l, p)) || 0)),
          title: 'نقص في الاستلام عن المحمّل',
          detail: `فاتورة ${r.invoiceNo || ''}: ${p ? p.name : 'صنف'} — محمّل ${loaded} ومستلم ${received} (فرق ${short}).`,
          refs: [{ type: 'receipt', id: r.id, label: 'فاتورة ' + (r.invoiceNo || '') }],
        });
      }
      if (isFinite(received) && isFinite(accepted) && accepted < received) {
        const rej = round2(received - accepted);
        push({
          kind: 'receipt_rejected', amount: round2(rej * (Number(unitCostOf(l, p)) || 0)),
          title: 'بضاعة مرفوضة عند الاستلام',
          detail: `فاتورة ${r.invoiceNo || ''}: ${p ? p.name : 'صنف'} — مستلم ${received} ومقبول ${accepted} (مرفوض ${rej}).`,
          refs: [{ type: 'receipt', id: r.id, label: 'فاتورة ' + (r.invoiceNo || '') }],
        });
      }
    });
  });

  // بيع بأكتر من المتاح
  const moves = buildMoves(store);
  const sales = (store.sales || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  const avail = new Map();
  (store.products || []).forEach((p) => avail.set(p.id, 0));
  moves.filter((m) => m.refType !== 'sale').forEach((m) => avail.set(m.productId, (avail.get(m.productId) || 0) + m.qty));
  sales.forEach((s) => {
    (s.lines || []).forEach((l) => {
      const p = productById(store, l.productId);
      const need = Math.round((Number(l.qty) || 0) * factorOf(l, p));
      const have = avail.get(l.productId) || 0;
      if (need > have) push({
        kind: 'oversold', amount: round2((need - have) * (Number(unitCostOf(l, p)) || 0)),
        title: 'بيع أكتر من المتاح',
        detail: `فاتورة ${s.no || ''}: ${p ? p.name : 'صنف'} — مطلوب ${need} والمتاح ${have} (${need - have} مش مسجل استلامها).`,
        refs: [{ type: 'sale', id: s.id, label: 'فاتورة ' + (s.no || '') }],
      });
      avail.set(l.productId, have - need);
    });
  });

  // بيع بأقل من التكلفة
  (store.sales || []).forEach((s) => (s.lines || []).forEach((l) => {
    const p = productById(store, l.productId);
    if (!p) return;
    const price = unitPriceOf(l, p), cost = unitCostOf(l, p);
    if (price > 0 && cost > 0 && price < cost) {
      push({
        kind: 'below_cost', amount: round2((cost - price) * (Number(l.qty) || 0)),
        title: 'بيع بأقل من التكلفة',
        detail: `فاتورة ${s.no || ''}: ${p.name} — بيع ${price} والتكلفة ${cost}.`,
        refs: [{ type: 'sale', id: s.id, label: 'فاتورة ' + (s.no || '') }],
      });
    }
  }));

  // دفعات أكبر من المستحق
  (store.suppliers || []).forEach((sup) => {
    const l = partyLedger(store, 'supplier', sup.id);
    if (l.overpaid > 0.5) push({
      kind: 'overpaid_supplier', amount: l.overpaid, title: 'مدفوع للمورد أكتر من مستحقه',
      detail: `${sup.name}: مدفوع ${l.paidTotal.toFixed(2)} ومستحق ${round2(l.opening + l.totalDocs).toFixed(2)}.`,
      refs: [{ type: 'supplier', id: sup.id, label: sup.name }],
    });
  });
  (store.customers || []).forEach((c) => {
    const l = partyLedger(store, 'customer', c.id);
    if (l.overpaid > 0.5) push({
      kind: 'overcollected', amount: l.overpaid, title: 'محصّل من المحل أكتر من مستحقه',
      detail: `${c.name}: محصّل ${l.paidTotal.toFixed(2)} ومستحق ${round2(l.opening + l.totalDocs).toFixed(2)}.`,
      refs: [{ type: 'customer', id: c.id, label: c.name }],
    });
  });

  out.sort((a, b) => b.amount - a.amount);
  return out;
}

export function summary(store) {
  const today = todayISO();
  const month = today.slice(0, 7);
  const salesToday = round2((store.sales || []).filter((s) => s.date === today).reduce((a, s) => a + saleTotal(s, store), 0));
  const salesMonth = round2((store.sales || []).filter((s) => String(s.date).slice(0, 7) === month).reduce((a, s) => a + saleTotal(s, store), 0));
  const rec = receivables(store);
  const pay = payables(store);
  const cash = cashBalance(store);
  return {
    salesToday, salesMonth,
    receivables: rec.total, payables: pay.total,
    stockValue: stockValue(store),
    cashExpected: cash.expected,
    lowStock: lowStock(store),
    draftCounts: (store.stockCounts || []).filter((c) => !c.applied).length,
    products: (store.products || []).length,
  };
}

// ---------- تقارير ----------
export function expenseBreakdown(store) {
  const map = new Map();
  (store.cashMovements || []).filter((m) => m.source === 'expense').forEach((m) => {
    const k = m.category || 'مصاريف متنوعة';
    map.set(k, round2((map.get(k) || 0) + (Number(m.amount) || 0)));
  });
  return [...map.entries()].map(([cat, amount]) => ({ cat, amount })).sort((a, b) => b.amount - a.amount);
}

export function capitalTotal(store) {
  return round2((store.cashMovements || [])
    .filter((m) => m.type === 'in' && (m.source === 'capital' || m.source === 'opening'))
    .reduce((s, m) => s + (Number(m.amount) || 0), 0));
}

export function customerReport(store, customerId) {
  const sales = (store.sales || []).filter((s) => s.customerId === customerId)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const returns = (store.returns || []).filter((r) => r.customerId === customerId)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const payments = (store.payments || []).filter((p) => p.partyType === 'customer' && p.partyId === customerId)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const months = new Set(sales.map((s) => String(s.date).slice(0, 7)));
  const ordersPerMonth = months.size ? round2(sales.length / months.size) : 0;
  const gaps = [];
  for (let i = 1; i < sales.length; i++) gaps.push(daysBetween(sales[i - 1].date, sales[i].date));
  const avgGap = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null;
  const expiryReturns = returns.filter((r) => r.type === 'expiry');
  return {
    sales, returns, payments, ordersPerMonth, avgGap,
    lastOrder: sales.length ? sales[sales.length - 1] : null,
    lastPayment: payments.length ? payments[payments.length - 1] : null,
    expiryReturns, normalReturns: returns.filter((r) => r.type !== 'expiry'),
  };
}

export function expiryReport(store, daysAhead = 30) {
  const today = todayISO();
  const rows = [];
  (store.receipts || []).forEach((r) => (r.lines || []).forEach((l) => {
    if (!l.expiry) return;
    const p = productById(store, l.productId);
    rows.push({
      productId: l.productId, name: p ? p.name : '', unit: l.unit,
      qty: Number(l.acceptedQty) || 0, expiry: l.expiry, date: r.date,
      supplierId: r.supplierId, days: daysBetween(today, l.expiry),
    });
  }));
  rows.sort((a, b) => String(a.expiry).localeCompare(String(b.expiry)));
  return {
    rows,
    expired: rows.filter((x) => x.days < 0),
    soon: rows.filter((x) => x.days >= 0 && x.days <= daysAhead),
  };
}

export function liveSnapshot(store) {
  const cash = cashBalance(store);
  const rec = receivables(store);
  const pay = payables(store);
  return {
    cash, rec, pay,
    stockValue: stockValue(store),
    damaged: damagedValue(store),
    products: (store.products || []).length,
    low: lowStock(store),
  };
}
