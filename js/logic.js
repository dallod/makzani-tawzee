// منطق العمل: الأرصدة، الحسابات، تشخيص العجز، الجرد
import { round2, daysBetween, todayISO, withUnit } from './util.js';

export const KIND = { purchase: 'purchase', sale: 'sale' };

export function lineValue(line, kind) {
  const q = Number(line.qty) || 0;
  const p = kind === 'purchase' ? Number(line.cost) || 0 : Number(line.price) || 0;
  const d = Number(line.disc) || 0;
  // حساب بالقروش كأرقام صحيحة: (كمية × سعر − خصم) بالقرش
  return Math.round(q * Math.round(p * 100) - Math.round(d * 100)) / 100;
}

// رصيد المورد قبل فاتورة معينة (ج سابق على الفاتورة المطبوعة)
export function supplierBalanceBefore(store, supplierId, inv) {
  const before = (x) => String(x.date) < String(inv.date)
    || (String(x.date) === String(inv.date) && String(x.createdAt || '') < String(inv.createdAt || ''));
  const invs = (store.purchases || []).filter((p) => p.supplierId === supplierId && p.id !== inv.id && before(p));
  const pays = (store.payments || []).filter((p) => p.partyType === 'supplier' && p.partyId === supplierId && before(p));
  const sup = (store.suppliers || []).find((s) => s.id === supplierId);
  const opening = Number(sup && sup.opening) || 0;
  const totalIn = invs.reduce((a, p) => a + invoiceTotalField(p, 'purchase'), 0);
  const totalPaid = pays.reduce((a, p) => a + (Number(p.amount) || 0), 0);
  return round2(opening + totalIn - totalPaid);
}

export function lineFactor(line) {
  const f = Number(line.factor);
  return f > 0 ? f : 1;
}

// الكمية بالوحدة الأساسية — عشان المخزون
export function lineBaseQty(line) {
  return round2((Number(line.qty) || 0) * lineFactor(line));
}

export function linesTotal(inv, kind) {
  return round2((inv.lines || []).reduce((s, l) => s + lineValue(l, kind), 0));
}

export function invoiceNet(inv, kind) {
  return round2(linesTotal(inv, kind) - (Number(inv.discount) || 0));
}

export function invoiceTotalField(inv, kind) {
  // الإجمالي المعتمد: لو المستخدم كتب إجمالي الفاتورة المطبوعة نستخدمه، وإلا مجموع السطور
  const net = invoiceNet(inv, kind);
  const printed = inv.printedTotal;
  if (printed !== null && printed !== undefined && printed !== '' && Number(printed) > 0) return round2(Number(printed));
  return net;
}

// ---------- المخزون ----------
export function recomputeStock(store) {
  const byItem = new Map();
  store.items.forEach((it) => {
    byItem.set(it.id, Number(it.opening) || 0);
  });
  const add = (itemId, d) => {
    if (!byItem.has(itemId)) return;
    byItem.set(itemId, round2(byItem.get(itemId) + d));
  };
  (store.purchases || []).forEach((p) => (p.lines || []).forEach((l) => add(l.itemId, lineBaseQty(l))));
  (store.sales || []).forEach((s) => (s.lines || []).forEach((l) => add(l.itemId, -lineBaseQty(l))));
  (store.counts || []).forEach((c) => {
    if (!c.applied) return;
    (c.lines || []).forEach((l) => add(l.itemId, Number(l.diff) || 0));
  });
  store.items.forEach((it) => { it.qty = byItem.get(it.id) || 0; });
  return store;
}

export function stockValue(store) {
  return round2((store.items || []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.cost) || 0), 0));
}

export function lowStockItems(store) {
  return (store.items || []).filter((it) => Number(it.qty) <= Number(it.minQty || 0) && Number(it.minQty || 0) >= 0)
    .filter((it) => Number(it.qty) <= Number(it.minQty || 0))
    .sort((a, b) => (a.qty - a.minQty) - (b.qty - b.minQty));
}

export function itemById(store, id) { return (store.items || []).find((x) => x.id === id); }
export function partyById(store, type, id) {
  const arr = type === 'customer' ? store.customers : store.suppliers;
  return (arr || []).find((x) => x.id === id);
}

export function findItemByCodeOrName(store, text) {
  const t = String(text || '').trim();
  if (!t) return null;
  const low = t.toLowerCase();
  return (store.items || []).find((it) => String(it.code || '').trim() === t)
    || (store.items || []).find((it) => String(it.name || '').toLowerCase() === low)
    || null;
}

// ---------- الحسابات ----------
export function partyInvoices(store, partyType, partyId) {
  const list = partyType === 'customer' ? store.sales : store.purchases;
  return (list || []).filter((inv) => (partyType === 'customer' ? inv.customerId : inv.supplierId) === partyId)
    .slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

export function partyPayments(store, partyType, partyId) {
  return (store.payments || []).filter((p) => p.partyType === partyType && p.partyId === partyId)
    .slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

// تخصيص المدفوعات على أقدم الفواتير أولاً
export function partyLedger(store, partyType, partyId, refDate = todayISO()) {
  const party = partyById(store, partyType, partyId);
  const invoices = partyInvoices(store, partyType, partyId).map((inv) => ({
    id: inv.id, no: inv.no, date: inv.date, total: invoiceTotalField(inv, partyType === 'customer' ? 'sale' : 'purchase'),
    paid: 0, remaining: 0, days: daysBetween(inv.date, refDate),
  }));
  const payments = partyPayments(store, partyType, partyId);
  const paidTotal = round2(payments.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const opening = Number(party && party.opening) || 0;
  const openingSigned = partyType === 'customer' ? opening : -opening; // رصيد افتتاحي: موجب = له/علينا
  let pool = round2(paidTotal + Math.max(0, partyType === 'customer' ? -opening : opening) * 0);
  // الرصيد الافتتاحي للمحل (مديونية قديمة) بيتسدد الأول لو موجب
  let remainingPool = paidTotal;
  const openDebt = partyType === 'customer' ? opening : opening;
  if (openDebt > 0) {
    const used = Math.min(remainingPool, openDebt);
    remainingPool = round2(remainingPool - used);
  }
  invoices.forEach((inv) => {
    const used = Math.min(remainingPool, inv.total);
    inv.paid = round2(used);
    inv.remaining = round2(inv.total - used);
    remainingPool = round2(remainingPool - used);
  });
  const totalInvoices = round2(invoices.reduce((s, i) => s + i.total, 0));
  const balance = round2((partyType === 'customer' ? 1 : -1) * (opening + totalInvoices - paidTotal));
  // balance > 0 يعني مستحق ليّ (محل)، أو مستحق عليّا (موزع) لو بالسالب
  const aging = { d0: 0, d30: 0, d60: 0, d90: 0 };
  invoices.forEach((inv) => {
    if (inv.remaining <= 0.009) return;
    if (inv.days <= 30) aging.d0 = round2(aging.d0 + inv.remaining);
    else if (inv.days <= 60) aging.d30 = round2(aging.d30 + inv.remaining);
    else if (inv.days <= 90) aging.d60 = round2(aging.d60 + inv.remaining);
    else aging.d90 = round2(aging.d90 + inv.remaining);
  });
  return { party, invoices, payments, paidTotal, totalInvoices, opening, balance, aging, overpaid: round2(Math.max(0, paidTotal + 0 - (opening + totalInvoices))) };
}

export function receivables(store) {
  let total = 0; const rows = [];
  (store.customers || []).forEach((c) => {
    const l = partyLedger(store, 'customer', c.id);
    if (l.balance > 0.009) { total = round2(total + l.balance); rows.push({ party: c, balance: l.balance, aging: l.aging }); }
  });
  rows.sort((a, b) => b.balance - a.balance);
  return { total, rows };
}

export function payables(store) {
  let total = 0; const rows = [];
  (store.suppliers || []).forEach((s) => {
    const l = partyLedger(store, 'supplier', s.id);
    const owed = round2(-l.balance);
    if (owed > 0.009) { total = round2(total + owed); rows.push({ party: s, balance: owed, aging: l.aging }); }
  });
  rows.sort((a, b) => b.balance - a.balance);
  return { total, rows };
}

export function cashState(store, upto = null) {
  const s = store.settings || {};
  const inRange = (d) => !upto || String(d) <= String(upto);
  const collections = round2((store.payments || []).filter((p) => p.partyType === 'customer' && (p.method || 'cash') === 'cash' && inRange(p.date))
    .reduce((a, p) => a + (Number(p.amount) || 0), 0));
  const supplierPaid = round2((store.payments || []).filter((p) => p.partyType === 'supplier' && (p.method || 'cash') === 'cash' && inRange(p.date))
    .reduce((a, p) => a + (Number(p.amount) || 0), 0));
  const expenses = round2((store.expenses || []).filter((e) => inRange(e.date)).reduce((a, e) => a + (Number(e.amount) || 0), 0));
  const opening = round2(Number(s.openingCash) || 0);
  return { opening, collections, supplierPaid, expenses, expected: round2(opening + collections - supplierPaid - expenses) };
}

export function summary(store) {
  const today = todayISO();
  const month = today.slice(0, 7);
  const salesToday = round2((store.sales || []).filter((s) => s.date === today).reduce((a, s) => a + invoiceTotalField(s, 'sale'), 0));
  const salesMonth = round2((store.sales || []).filter((s) => String(s.date).slice(0, 7) === month).reduce((a, s) => a + invoiceTotalField(s, 'sale'), 0));
  const purchasesMonth = round2((store.purchases || []).filter((p) => String(p.date).slice(0, 7) === month).reduce((a, p) => a + invoiceTotalField(p, 'purchase'), 0));
  const rec = receivables(store);
  const pay = payables(store);
  const cash = cashState(store);
  return {
    salesToday, salesMonth, purchasesMonth,
    receivables: rec.total, payables: pay.total,
    stockValue: stockValue(store),
    cashExpected: cash.expected,
    lowStock: lowStockItems(store),
    draftCounts: (store.counts || []).filter((c) => !c.applied).length,
  };
}

// ---------- تشخيص العجز ----------
function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function diagnose(store, opts = {}) {
  const findings = [];
  const push = (f) => {
    if (!f.amount || Math.abs(f.amount) < 0.5) return;
    findings.push(Object.assign({ affects: 'stock', severity: 'med', refs: [] }, f));
  };
  const invName = (type, inv) => {
    const party = partyById(store, type === 'sale' ? 'customer' : 'supplier', type === 'sale' ? inv.customerId : inv.supplierId);
    return `${type === 'sale' ? 'فاتورة بيع' : 'فاتورة شراء'} ${inv.no || ''} — ${party ? party.name : 'طرف محذوف'}`;
  };

  // 1) إجمالي الفاتورة مش مطابق لمجموع السطور
  ['purchases', 'sales'].forEach((coll) => {
    const kind = coll === 'purchases' ? 'purchase' : 'sale';
    (store[coll] || []).forEach((inv) => {
      const net = invoiceNet(inv, kind);
      const printed = Number(inv.printedTotal);
      if (inv.printedTotal !== null && inv.printedTotal !== undefined && inv.printedTotal !== '' && printed > 0) {
        const diff = round2(printed - net);
        if (Math.abs(diff) >= 0.5) {
          push({
            key: 'total_mismatch', kind: 'total_mismatch', affects: 'balance', severity: 'high', amount: Math.abs(diff),
            title: 'إجمالي الفاتورة مش مطابق لسطورها',
            detail: `${invName(kind, inv)}: السطور بتجمع ${net.toFixed(2)} والمسجل على الفاتورة ${printed.toFixed(2)} — فرق ${diff.toFixed(2)}.`,
            refs: [{ type: kind, id: inv.id, label: invName(kind, inv) }],
          });
        }
      }
    });
  });

  // 2) فواتير مكررة (نفس الطرف + نفس رقم الفاتورة)
  ['purchases', 'sales'].forEach((coll) => {
    const kind = coll === 'purchases' ? 'purchase' : 'sale';
    const seen = new Map();
    (store[coll] || []).forEach((inv) => {
      const no = String(inv.no || '').trim();
      if (!no) return;
      const pid = kind === 'sale' ? inv.customerId : inv.supplierId;
      const k = pid + '|' + no;
      if (seen.has(k)) {
        push({
          key: 'dup_' + inv.id, kind: 'duplicate', affects: 'stock+balance', severity: 'high', amount: invoiceTotalField(inv, kind),
          title: 'فاتورة مسجلة مرتين',
          detail: `${invName(kind, inv)}: نفس رقم الفاتورة مسجل قبل كده (${inv.date}). لو دي نسخة مكررة امسحها.`,
          refs: [{ type: kind, id: inv.id, label: invName(kind, inv) }, { type: kind, id: seen.get(k), label: invName(kind, seen.get(k)) }],
        });
      } else seen.set(k, inv.id);
    });
  });

  // 3) سعر شراء أعلى من المعتاد لنفس الصنف
  const purchaseCostsByItem = new Map();
  (store.purchases || []).forEach((p) => (p.lines || []).forEach((l) => {
    if (!purchaseCostsByItem.has(l.itemId)) purchaseCostsByItem.set(l.itemId, []);
    purchaseCostsByItem.get(l.itemId).push({ cost: Number(l.cost) || 0, inv: p });
  }));
  purchaseCostsByItem.forEach((rows, itemId) => {
    if (rows.length < 3) return;
    rows.forEach((r) => {
      const others = rows.filter((x) => x !== r).map((x) => x.cost);
      const med = median(others);
      if (med > 0 && r.cost > med * 1.1) {
        const it = itemById(store, itemId);
        const line = (r.inv.lines || []).find((l) => l.itemId === itemId && Number(l.cost) === r.cost) || {};
        const q = Number(line.qty) || 0;
        const diff = round2((r.cost - med) * q);
        if (diff >= 1) push({
          key: 'spike_' + r.inv.id + itemId, kind: 'price_spike', affects: 'stock', severity: 'med', amount: diff,
          title: 'سعر شراء أعلى من المعتاد',
          detail: `${invName('purchase', r.inv)}: ${it ? it.name : 'صنف'}: اشتريت بـ ${r.cost} والمعتاد ${med} — زيادة ${diff.toFixed(2)} على ${q}.`,
          refs: [{ type: 'purchase', id: r.inv.id, label: invName('purchase', r.inv) }],
        });
      }
    });
  });

  // 4) بيع بأقل من التكلفة
  (store.sales || []).forEach((s) => (s.lines || []).forEach((l) => {
    const it = itemById(store, l.itemId);
    if (!it) return;
    const cost = Number(it.cost) || 0;
    const price = Number(l.price) || 0;
    if (cost > 0 && price > 0 && price < cost) {
      const loss = round2((cost - price) * (Number(l.qty) || 0));
      if (loss >= 1) push({
        key: 'below_' + s.id + l.itemId, kind: 'below_cost', affects: 'stock', severity: 'med', amount: loss,
        title: 'بيع بأقل من التكلفة',
        detail: `${invName('sale', s)}: ${it.name}: بعت بـ ${price} والتكلفة ${cost} — خسارة ${loss.toFixed(2)}.`,
        refs: [{ type: 'sale', id: s.id, label: invName('sale', s) }],
      });
    }
  }));

  // 5) بيع أكبر من المتاح (شراء مش متسجل)
  const chron = [];
  (store.purchases || []).forEach((p) => chron.push({ t: 'p', date: p.date, created: p.createdAt || '', inv: p }));
  (store.sales || []).forEach((s) => chron.push({ t: 's', date: s.date, created: s.createdAt || '', inv: s }));
  (store.counts || []).forEach((c) => { if (c.applied) chron.push({ t: 'c', date: c.date, created: c.createdAt || '', inv: c }); });
  chron.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.created).localeCompare(String(b.created)));
  const avail = new Map();
  (store.items || []).forEach((it) => avail.set(it.id, Number(it.opening) || 0));
  const oversold = new Map();
  chron.forEach((ev) => {
    if (ev.t === 'p') (ev.inv.lines || []).forEach((l) => avail.set(l.itemId, (avail.get(l.itemId) || 0) + (Number(l.qty) || 0)));
    else if (ev.t === 'c') (ev.inv.lines || []).forEach((l) => avail.set(l.itemId, (avail.get(l.itemId) || 0) + (Number(l.diff) || 0)));
    else (ev.inv.lines || []).forEach((l) => {
      const a = avail.get(l.itemId) || 0;
      const q = lineBaseQty(l);
      if (q > a + 0.001) {
        const short = round2(q - Math.max(0, a));
        const k = ev.inv.id + l.itemId;
        if (!oversold.has(k)) oversold.set(k, { inv: ev.inv, itemId: l.itemId, qty: q, avail: Math.max(0, a), short });
      }
      avail.set(l.itemId, a - q);
    });
  });
  oversold.forEach((o) => {
    const it = itemById(store, o.itemId);
    const val = round2(o.short * (Number(it && it.cost) || 0));
    push({
      key: 'over_' + o.inv.id + o.itemId, kind: 'oversold', affects: 'stock', severity: 'high', amount: val,
      title: 'بيع أكتر من المتاح',
      detail: `${invName('sale', o.inv)}: ${it ? it.name : 'صنف'}: بعت ${withUnit(o.qty, it ? it.unit : '')} والمتاح كان ${o.avail} — يعني ${o.short} مش مسجل شراؤها. القيمة بالتكلفة ${val.toFixed(2)}.`,
      refs: [{ type: 'sale', id: o.inv.id, label: invName('sale', o.inv) }],
    });
  });

  // 6) دفع لمورد أكبر من فواتيره / تحصيل من محل أكبر من مستحقه
  (store.suppliers || []).forEach((sup) => {
    const l = partyLedger(store, 'supplier', sup.id);
    const excess = round2(l.paidTotal - (l.opening + l.totalInvoices));
    if (excess > 0.5) push({
      key: 'overpay_' + sup.id, kind: 'overpaid_supplier', affects: 'cash', severity: 'high', amount: excess,
      title: 'دفعت للموزع أكتر من فواتيره',
      detail: `${sup.name}: مدفوع ${l.paidTotal.toFixed(2)} وفواتيره ${round2(l.opening + l.totalInvoices).toFixed(2)} — زيادة ${excess.toFixed(2)}.`,
      refs: [{ type: 'supplier', id: sup.id, label: sup.name }],
    });
  });
  (store.customers || []).forEach((c) => {
    const l = partyLedger(store, 'customer', c.id);
    const excess = round2(l.paidTotal - (l.opening + l.totalInvoices));
    if (excess > 0.5) push({
      key: 'overcollect_' + c.id, kind: 'overcollected', affects: 'cash', severity: 'med', amount: excess,
      title: 'حصّلت من المحل أكتر من فواتيره',
      detail: `${c.name}: محصّل ${l.paidTotal.toFixed(2)} وفواتيره ${round2(l.opening + l.totalInvoices).toFixed(2)} — زيادة ${excess.toFixed(2)} (دفعة مسجلة مرتين؟).`,
      refs: [{ type: 'customer', id: c.id, label: c.name }],
    });
  });

  // 7) مصاريف مكررة
  const expSeen = new Map();
  (store.expenses || []).forEach((e) => {
    const k = `${e.date}|${e.amount}|${e.cat || ''}`;
    if (expSeen.has(k)) push({
      key: 'expdup_' + e.id, kind: 'duplicate_expense', affects: 'cash', severity: 'med', amount: Number(e.amount) || 0,
      title: 'مصروف مسجل مرتين',
      detail: `مصروف ${e.cat || ''} بمبلغ ${e.amount} في ${e.date} مسجل مرتين.`,
      refs: [{ type: 'expense', id: e.id, label: 'مصروف ' + (e.cat || '') }],
    });
    else expSeen.set(k, e.id);
  });

  // 8) فروق آخر جرد
  const lastCount = (store.counts || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  if (lastCount) {
    (lastCount.lines || []).forEach((l) => {
      if ((Number(l.diff) || 0) < -0.001) {
        const it = itemById(store, l.itemId);
        const val = round2(Math.abs(Number(l.diff)) * (Number(l.cost) || Number(it && it.cost) || 0));
        const lastPur = (store.purchases || []).filter((p) => (p.lines || []).some((x) => x.itemId === l.itemId))
          .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
        push({
          key: 'cnt_' + lastCount.id + l.itemId, kind: 'count_diff', affects: 'stock', severity: 'high', amount: val,
          title: 'نقص في الجرد',
          detail: `${it ? it.name : 'صنف'}: الدفتر ${l.bookQty} والعد ${l.countedQty} — ناقص ${Math.abs(l.diff)} بقيمة ${val.toFixed(2)}.`
            + (lastPur ? ` آخر استلام للصنف ده: فاتورة ${lastPur.no || ''} بتاريخ ${lastPur.date}.` : ''),
          refs: [{ type: 'count', id: lastCount.id, label: 'جرد ' + lastCount.date }],
        });
      }
    });
  }

  findings.sort((a, b) => b.amount - a.amount);
  const total = round2(findings.reduce((s, f) => s + f.amount, 0));

  let cashGap = null;
  if (opts.countedCash !== null && opts.countedCash !== undefined && opts.countedCash !== '') {
    const cash = cashState(store);
    const counted = Number(opts.countedCash) || 0;
    cashGap = { expected: cash.expected, counted, diff: round2(counted - cash.expected), cash };
    const cashFindings = findings.filter((f) => String(f.affects).split('+').includes('cash'));
    cashGap.explained = round2(cashFindings.reduce((s, f) => s + f.amount, 0));
    cashGap.unexplained = round2(Math.abs(cashGap.diff) - Math.min(cashGap.explained, Math.abs(cashGap.diff)));
  }

  return { findings, total, cashGap };
}

// ---------- الجرد ----------
export function buildCountDraft(store, filter = {}) {
  let items = store.items.slice();
  if (filter.cat) items = items.filter((i) => i.cat === filter.cat);
  if (filter.onlyLow) items = items.filter((i) => Number(i.qty) <= Number(i.minQty || 0));
  return {
    id: 'draft',
    date: todayISO(),
    applied: false,
    note: '',
    lines: items.map((it) => ({
      itemId: it.id, name: it.name, code: it.code, unit: it.unit,
      bookQty: Number(it.qty) || 0, countedQty: null, cost: Number(it.cost) || 0, diff: 0,
    })),
  };
}

export function countStats(count) {
  let counted = 0, diffCount = 0, shortageQty = 0, surplusQty = 0, shortageValue = 0, surplusValue = 0;
  (count.lines || []).forEach((l) => {
    if (l.countedQty === null || l.countedQty === undefined || l.countedQty === '') return;
    counted++;
    const d = round2((Number(l.countedQty) || 0) - (Number(l.bookQty) || 0));
    if (Math.abs(d) > 0.001) {
      diffCount++;
      if (d < 0) { shortageQty = round2(shortageQty + Math.abs(d)); shortageValue = round2(shortageValue + Math.abs(d) * (Number(l.cost) || 0)); }
      else { surplusQty = round2(surplusQty + d); surplusValue = round2(surplusValue + d * (Number(l.cost) || 0)); }
    }
  });
  return { total: (count.lines || []).length, counted, diffCount, shortageQty, surplusQty, shortageValue, surplusValue, net: round2(surplusValue - shortageValue) };
}

export function compareCounts(prev, cur) {
  if (!prev || !cur) return [];
  const prevMap = new Map((prev.lines || []).map((l) => [l.itemId, l]));
  const rows = [];
  (cur.lines || []).forEach((l) => {
    const p = prevMap.get(l.itemId);
    if (!p) return;
    const curDiff = l.countedQty === null || l.countedQty === undefined || l.countedQty === '' ? null : round2((Number(l.countedQty) || 0) - (Number(l.bookQty) || 0));
    const prevDiff = round2((Number(p.countedQty) || 0) - (Number(p.bookQty) || 0));
    if (curDiff === null) return;
    if (Math.abs(curDiff) > 0.001 || Math.abs(prevDiff) > 0.001) {
      rows.push({ name: l.name, unit: l.unit, prevDiff, curDiff, value: round2(curDiff * (Number(l.cost) || 0)), repeat: Math.abs(prevDiff) > 0.001 && Math.abs(curDiff) > 0.001 });
    }
  });
  rows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  return rows;
}
