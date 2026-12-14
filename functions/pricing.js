"use strict";
// Pure pricing logic for the server-side order price check.
// The formulas below mirror the app exactly (lib/pricing.ts, lib/companion.ts,
// lib/editOrder.ts, app/cart.tsx) so a correct order is never changed.

const EPS = 0.005;
const ITEM_ARRAYS = [
  ["items", "total"],
  ["initialItems", "initialTotal"],
  ["pendingStaffItems", "pendingStaffTotal"],
  ["pendingStaffOriginalItems", "pendingStaffOriginalTotal"],
];

const perBolt = (unit) => (unit === "meter" ? 100 : 20);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const same = (a, b) => a != null && b != null && Math.abs(a - b) <= EPS;

// ---------- formulas copied from the app ----------
function companionAmount(c) {
  if (c.manualWeight && c.actualWeight != null) return c.actualWeight;
  if (c.orderType === "weight") return c.weight ?? 0;
  return c.actualWeight ?? c.quantity * perBolt(c.unit);
}
function companionTotal(item) {
  return (item.companions ?? []).reduce((s, c) => s + companionAmount(c) * c.unitPrice, 0);
}
// lib/editOrder.ts computeItemsTotal
function computeItemsTotal(items) {
  const weightTotal = items
    .filter((i) => i.orderType === "weight")
    .reduce((a, b) => a + b.unitPrice * (b.weight ?? 1), 0);
  const piecesTotal = items
    .filter((i) => i.orderType === "pieces")
    .reduce((a, b) => a + (b.actualWeight ?? b.quantity * perBolt(b.unit)) * b.unitPrice, 0);
  const companionsTotal = items.reduce((t, item) => t + companionTotal(item), 0);
  return weightTotal + piecesTotal + companionsTotal;
}
// app/cart.tsx totalPrice (used for a brand-new order's total / initialTotal)
function cartTotal(cart) {
  const live = cart.filter((i) => i.stockStatus !== "unavailable");
  const weightTotal = live
    .filter((i) => i.orderType === "weight")
    .reduce((a, b) => a + b.unitPrice * (b.weight ?? 1), 0);
  const piecesTotal = live
    .filter((i) => i.orderType === "pieces")
    .reduce((a, b) => {
      const cap = b.stockStatus === "partial" && b.availableQuantity != null ? b.availableQuantity : undefined;
      const raw = b.actualWeight ?? b.quantity * perBolt(b.unit);
      const eff = cap != null ? Math.min(raw, cap) : raw;
      return a + eff * b.unitPrice;
    }, 0);
  const comp = live.reduce(
    (s, item) => s + companionTotal({ companions: item.companions?.filter((c) => c.stockStatus !== "unavailable") }),
    0
  );
  return weightTotal + piecesTotal + comp;
}
function feeFor(method, total, pct) {
  return method === "ewallet" ? Math.ceil((total * pct) / 100) : 0;
}

// ---------- catalogue prices ----------
function isOnOffer(p) {
  return p.offerPrice != null && p.offerPrice > 0 && p.offerPrice < p.retailPrice;
}
function productPrice(product, mode) {
  if (!product) return null;
  return num(mode === "wholesale" ? product.wholesalePrice : isOnOffer(product) ? product.offerPrice : product.retailPrice);
}
function companionPrice(material, mode) {
  if (!material) return null;
  return num(mode === "wholesale" ? material.wholesalePrice : material.retailPrice);
}

// ---------- trusted price lock ----------
// lock = { entries: [{ t: "p"|"c", pid, color, mid?, price }] }
const pKey = (pid, color) => `p|${pid}|${color ?? ""}`;
const cKey = (pid, color, mid) => `c|${pid}|${color ?? ""}|${mid}`;

function lockFromEntries(entries) {
  const byKey = new Map(); // exact line → last trusted price
  const byProduct = new Map(); // productId / materialId → set of trusted prices
  for (const e of entries ?? []) {
    const price = num(e.price);
    if (price == null) continue;
    const k = e.t === "c" ? cKey(e.pid, e.color, e.mid) : pKey(e.pid, e.color);
    byKey.set(k, price);
    const g = e.t === "c" ? `c|${e.mid}` : `p|${e.pid}`;
    if (!byProduct.has(g)) byProduct.set(g, []);
    if (!byProduct.get(g).some((x) => same(x, price))) byProduct.get(g).push(price);
  }
  return { byKey, byProduct };
}
function entriesFromOrder(order) {
  const out = [];
  for (const [field] of ITEM_ARRAYS) {
    for (const it of Array.isArray(order?.[field]) ? order[field] : []) {
      if (!it || !it.productId) continue;
      out.push({ t: "p", pid: it.productId, color: it.colorName ?? "", price: it.unitPrice });
      for (const c of it.companions ?? []) {
        if (c && c.materialId) out.push({ t: "c", pid: it.productId, color: it.colorName ?? "", mid: c.materialId, price: c.unitPrice });
      }
    }
  }
  return out.filter((e) => num(e.price) != null);
}
function mergeEntries(a, b) {
  const seen = new Set();
  const out = [];
  for (const e of [...(a ?? []), ...(b ?? [])]) {
    const k = `${e.t}|${e.pid}|${e.color}|${e.mid ?? ""}|${e.price}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
}

// Decide the correct price of one line. Accepted: any price already trusted for
// this product in this order (snapshot — old orders keep their price) or the
// current catalogue price. Otherwise the trusted price of the same line, else the
// catalogue price. Returns { price, verified }.
function resolvePrice(clientPrice, lineKey, groupKey, catalog, lock) {
  const allowed = [...(lock.byProduct.get(groupKey) ?? [])];
  if (catalog != null) allowed.push(catalog);
  if (allowed.length === 0) return { price: clientPrice, verified: false };
  const cp = num(clientPrice);
  if (cp != null && allowed.some((p) => same(p, cp))) return { price: clientPrice, verified: true };
  const fallback = lock.byKey.get(lineKey) ?? catalog ?? allowed[allowed.length - 1];
  return { price: fallback, verified: true };
}

function fixItems(items, ctx, field, changes, unverified, trusted) {
  let changed = false;
  const fixed = items.map((it, idx) => {
    if (!it || typeof it !== "object") return it;
    let next = it;
    const r = resolvePrice(
      it.unitPrice,
      pKey(it.productId, it.colorName),
      `p|${it.productId}`,
      productPrice(ctx.products.get(it.productId), ctx.mode),
      ctx.lock
    );
    if (!r.verified) unverified.push({ field, idx, productId: it.productId ?? null });
    else trusted.push({ t: "p", pid: it.productId, color: it.colorName ?? "", price: r.price });
    if (r.verified && r.price !== it.unitPrice) {
      next = { ...next, unitPrice: r.price };
      changes.push({ field, idx, productId: it.productId, colorName: it.colorName ?? "", from: it.unitPrice ?? null, to: r.price });
    }
    if (Array.isArray(it.companions) && it.companions.length) {
      let compChanged = false;
      const comps = it.companions.map((c, ci) => {
        if (!c || !c.materialId) return c;
        const rc = resolvePrice(
          c.unitPrice,
          cKey(it.productId, it.colorName, c.materialId),
          `c|${c.materialId}`,
          companionPrice(ctx.materials.get(c.materialId), ctx.mode),
          ctx.lock
        );
        if (!rc.verified) {
          unverified.push({ field, idx, companion: ci, materialId: c.materialId });
          return c;
        }
        trusted.push({ t: "c", pid: it.productId, color: it.colorName ?? "", mid: c.materialId, price: rc.price });
        if (rc.price === c.unitPrice) return c;
        compChanged = true;
        changes.push({ field, idx, companion: ci, materialId: c.materialId, from: c.unitPrice ?? null, to: rc.price });
        return { ...c, unitPrice: rc.price };
      });
      if (compChanged) next = { ...next, companions: comps };
    }
    if (next !== it) changed = true;
    return next;
  });
  return { fixed, changed };
}

const RELEVANT = [
  "items", "initialItems", "pendingStaffItems", "pendingStaffOriginalItems",
  "total", "initialTotal", "pendingStaffTotal", "pendingStaffOriginalTotal",
  "paymentMethod", "paymentFee", "totalWithFee",
];
function relevantChanged(before, after) {
  if (!before) return true;
  return RELEVANT.some((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
}

// Main entry. Returns { patch, changes, unverified, lockEntries }.
// ctx = { mode: "retail"|"wholesale"|null, products: Map, materials: Map,
//         lockEntries: [] , ewalletPct: number, isCreate: boolean }
function reviewOrder(order, ctx) {
  const lock = lockFromEntries(ctx.lockEntries);
  const full = { ...ctx, lock, mode: ctx.mode };
  // Without a known pricing mode the catalogue can't be used; only the lock.
  if (!ctx.mode) {
    full.products = new Map();
    full.materials = new Map();
  }
  const patch = {};
  const changes = [];
  const unverified = [];
  const trusted = [];

  for (const [field, totalField] of ITEM_ARRAYS) {
    if (!Array.isArray(order[field])) continue;
    const { fixed, changed } = fixItems(order[field], full, field, changes, unverified, trusted);
    if (changed) patch[field] = fixed;
    if (num(order[totalField]) == null) continue;
    const useCart = ctx.isCreate && (field === "items" || field === "initialItems");
    const expected = useCart ? cartTotal(fixed) : computeItemsTotal(fixed);
    if (!same(order[totalField], expected)) patch[totalField] = expected;
  }

  const total = patch.total ?? order.total;
  if (num(total) != null) {
    const expectedFee = feeFor(order.paymentMethod, total, ctx.ewalletPct);
    const hasFeeField = order.paymentFee !== undefined;
    if (ctx.isCreate || hasFeeField) {
      if (!hasFeeField || !same(order.paymentFee, expectedFee)) patch.paymentFee = expectedFee;
    }
    if (ctx.isCreate || order.totalWithFee !== undefined) {
      const fee = patch.paymentFee ?? order.paymentFee ?? expectedFee;
      if (!same(order.totalWithFee, total + fee)) patch.totalWithFee = total + fee;
    }
  }

  const lockEntries = mergeEntries(ctx.lockEntries, trusted);
  return { patch, changes, unverified, lockEntries };
}

module.exports = {
  EPS, perBolt, computeItemsTotal, cartTotal, feeFor, productPrice, companionPrice,
  entriesFromOrder, mergeEntries, relevantChanged, reviewOrder,
};
