"use strict";
// Pure functions: turn an app order into Al-Muhtaseb order lines, and work out
// how many kilos each material code has reserved by orders not yet sent.
// Mirrors the app's quantity formulas (lib/companion.ts, lib/editOrder.ts).

const perBolt = (unit) => (unit === "meter" ? 100 : 20);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v));
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

function baseAmount(item) {
  if (item.orderType === "weight") return num(item.weight ?? 0) || 0;
  if (item.actualWeight != null) return num(item.actualWeight) || 0;
  return (num(item.quantity) || 0) * perBolt(item.unit);
}

function companionAmount(c) {
  if (c.manualWeight && c.actualWeight != null) return num(c.actualWeight) || 0;
  if (c.orderType === "weight") return num(c.weight ?? 0) || 0;
  if (c.actualWeight != null) return num(c.actualWeight) || 0;
  return (num(c.quantity) || 0) * perBolt(c.unit);
}

// Amount that will actually be delivered for an item / companion.
function deliveredAmount(entry, base) {
  if (entry.stockStatus === "unavailable") return 0;
  if (entry.stockStatus === "partial" && entry.availableQuantity != null) {
    return num(entry.availableQuantity) || 0;
  }
  return base;
}

const norm = (s) => String(s ?? "").trim().toLocaleLowerCase();

// Lookup tables built from Firestore: products by id, companion materials by
// id, colour codes by colour name (global palette).
function buildCatalog(products, settings) {
  const productsById = new Map();
  for (const p of products || []) if (p && p.id) productsById.set(String(p.id), p);
  const companionsById = new Map();
  for (const m of (settings && settings.companionMaterials) || []) if (m && m.id) companionsById.set(String(m.id), m);
  const colorCodes = new Map();
  for (const c of (settings && settings.globalColors) || []) {
    const code = String(c && c.code ? c.code : "").trim();
    if (c && c.name && code) colorCodes.set(norm(c.name), code);
  }
  return { productsById, companionsById, colorCodes };
}

// Returns { lines: [{code, qty, price, unit, label}], missing: [text] }.
function orderLines(order, catalog) {
  const lines = [];
  const missing = [];
  for (const item of order.items || []) {
    const product = catalog.productsById.get(String(item.productId));
    const label = `${item.productName || (product && product.name) || item.productId} - ${item.colorName || ""}`.trim();
    const qty = deliveredAmount(item, baseAmount(item));
    if (qty > 0) {
      const fabric = String((product && product.muhtasebCode) || "").trim();
      const color = catalog.colorCodes.get(norm(item.colorName));
      if (!product) missing.push(`المنتج غير موجود: ${label}`);
      else if (!fabric) missing.push(`لا يوجد كود محتسب للخامة: ${product.name}`);
      else if (!color) missing.push(`لا يوجد كود محتسب للون: ${item.colorName}`);
      else {
        lines.push({
          code: fabric + color,
          qty: round(qty, 3),
          price: num(item.unitPrice) || 0,
          unit: item.unit || (product && product.unit) || "kilo",
          label,
        });
      }
    }
    for (const c of item.companions || []) {
      const cqty = deliveredAmount(c, companionAmount(c));
      if (!(cqty > 0)) continue;
      const material = catalog.companionsById.get(String(c.materialId));
      const clabel = `${c.materialName || (material && material.name) || c.materialId} - ${c.colorName || ""} (مرافقة)`;
      const fabric = String((material && material.muhtasebCode) || "").trim();
      const color = catalog.colorCodes.get(norm(c.colorName));
      if (!material) missing.push(`الخامة المرافقة غير موجودة: ${clabel}`);
      else if (!fabric) missing.push(`لا يوجد كود محتسب للخامة المرافقة: ${material.name}`);
      else if (!color) missing.push(`لا يوجد كود محتسب للون: ${c.colorName}`);
      else {
        lines.push({
          code: fabric + color,
          qty: round(cqty, 3),
          price: num(c.unitPrice) || 0,
          unit: c.unit || material.unit || "kilo",
          label: clabel,
        });
      }
    }
  }
  return { lines, missing: [...new Set(missing)] };
}

const ORDER_MARK = (orderId) => `[APP:${orderId}]`;

function orderNotation(order) {
  const parts = [`طلب التطبيق ${ORDER_MARK(order.id)}`];
  if (order.userName) parts.push(`العميل: ${order.userName}`);
  if (order.userPhone) parts.push(`الهاتف: ${order.userPhone}`);
  if (order.fulfillmentType === "shipping") {
    parts.push(`شحن${order.shippingProviderName ? `: ${order.shippingProviderName}` : ""}`);
  } else if (order.branchName) {
    parts.push(`استلام من: ${order.branchName}`);
  }
  const pay = { cash: "كاش", bank_transfer: "تحويل بنكي", ewallet: "محفظة إلكترونية", instapay: "انستاباي" }[order.paymentMethod];
  if (pay) parts.push(`الدفع: ${pay}`);
  if (num(order.paymentFee) > 0) parts.push(`رسوم المحفظة: ${round(num(order.paymentFee), 2)}`);
  if (order.notes) parts.push(`ملاحظات: ${String(order.notes).replace(/\s+/g, " ").slice(0, 120)}`);
  return parts.join(" - ");
}

// Order date for Al-Muhtaseb as MM-DD-YYYY (server local time): the day the
// customer placed the order, so edits (PUT) keep the same date.
function orderDate(order, now = Date.now()) {
  const t = Date.parse(order && order.createdAt);
  const d = new Date(Number.isFinite(t) ? t : now);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())}-${d.getFullYear()}`;
}

// Builds the JSON body for POST /ORDERS (and PUT, with guid).
function buildOrderBody(order, lines, cfg, guid) {
  const m = cfg.muhtaseb;
  const details = lines.map((l) => {
    const unit = (m.units && m.units[l.unit]) || (m.units && m.units.kilo) || { id: 0, equal: 1 };
    const total = round(l.qty * l.price, 2);
    return {
      ID_MATERIAL: Number(l.code),
      QUANTITY: l.qty,
      ID_UNIT: Number(unit.id),
      EQUAL_UNIT: Number(unit.equal ?? 1),
      SINGLE_PRICE: l.price,
      PERCENT_DISCOUNT: 0,
      NOTATION: l.label.slice(0, 200),
      IS_BONUS: 0,
      QTY_BONUS: 0,
      ID_MATERIAL_BONUS: Number(l.code),
      ACTIVE_INDICATOR: 1,
      DATE_CREATED: "",
      ID_USER: Number(m.userId),
      Order_Detail_Net: total,
      Order_Detail_Total: total,
      Order_Detail_Sales_Tax_Percent: 0,
      Order_Single_Tax_Value: 0,
      Order_Detail_Sales_Tax_Value: 0,
      Order_DETAIL_UNLINK_QTY: 0,
    };
  });
  const total = round(details.reduce((s, d) => s + d.Order_Detail_Total, 0), 2);
  const body = {};
  if (guid) body.ORDER_Guid = guid;
  Object.assign(body, {
    BOOK_NO_ORDER: 0,
    DOCUMENT_NO_ORDER: 0,
    ID_ACCOUNT: Number(m.accountId),
    DATE_ORDER: orderDate(order),
    NOTATION_ORDER: orderNotation(order).slice(0, 400),
    ID_CURRENCY_ORDER: Number(m.currencyId ?? 1),
    PRICE_CURRENCY_ORDER: Number(m.currencyRate ?? 1),
    PERCENT_DISCOUNT_ORDER: 0,
    VALUE_DISCOUNT_ORDER: 0,
    TOTAL_ORDER: total,
    FLYING_CLIENT_NAME: "",
    DATE_HIJRI: "",
    DUE_DATE: "",
    ID_AGENT: 0,
    ID_USER: Number(m.userId),
    Order_Net: total,
    Sales_Tax_Percent: 0,
    Sales_Tax_Value: 0,
    Discount_Tax_Percent: 0,
    Discount_Tax_Value: 0,
    Use_Sales_Tax_In_Bills: 1,
    Use_Detailed_Sales_Tax_In_Bills: 1,
    Use_Sales_Tax_After_Discount: 1,
    Use_Bonus_In_Detailed_Sales_Tax: 0,
    Use_Discount_Tax_In_Bills: 0,
    Use_Discount_Tax_After_Discount: 0,
    Branch_GUID: m.branchGuid,
  });
  if (guid) body.ACTIVE_INDICATOR = 1;
  body.ORDER_DETAIL = details;
  return body;
}

// Stable fingerprint of what we send, to detect edits that need a PUT.
function linesHash(order, lines) {
  const key = JSON.stringify({
    l: lines.map((l) => [l.code, l.qty, l.price, l.unit]),
    n: orderNotation(order),
  });
  let h = 5381;
  for (let i = 0; i < key.length; i++) h = ((h * 33) ^ key.charCodeAt(i)) >>> 0;
  return h.toString(16) + ":" + key.length;
}

// Kilos held by orders that are not yet sent to Al-Muhtaseb, per material code.
function reservedByCode(orders, catalog, unsentStatuses) {
  const out = new Map();
  for (const o of orders) {
    if (!unsentStatuses.includes(o.status)) continue;
    const { lines } = orderLines(o, catalog);
    for (const l of lines) out.set(l.code, round((out.get(l.code) || 0) + l.qty, 3));
  }
  return out;
}

// Every material code the app can sell: product fabric code x its colours,
// companion material code x its colours.
function sellableCodes(products, settings, catalog) {
  const codes = new Map(); // code -> label
  const add = (fabric, colorName, label) => {
    const f = String(fabric || "").trim();
    const c = catalog.colorCodes.get(norm(colorName));
    if (f && c) codes.set(f + c, label);
  };
  for (const p of products || []) {
    for (const color of p.colors || []) add(p.muhtasebCode, color.name, `${p.name} - ${color.name}`);
  }
  for (const m of (settings && settings.companionMaterials) || []) {
    const colors = m.colors && m.colors.length ? m.colors : (settings.globalColors || []);
    for (const color of colors) add(m.muhtasebCode, color.name, `${m.name} - ${color.name}`);
  }
  return codes;
}

module.exports = {
  baseAmount,
  companionAmount,
  buildCatalog,
  orderLines,
  orderNotation,
  buildOrderBody,
  orderDate,
  linesHash,
  reservedByCode,
  sellableCodes,
  ORDER_MARK,
};
