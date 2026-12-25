"use strict";
// «أبلغني عند التوفر» — pure helpers for the server-side restock notification.
// A colour counts as orderable only when ALL of these hold (same as the app):
//   - the product exists and is not switched to «نفد المخزون» (inStock === false)
//   - the colour exists and is not switched off by hand (available === false)
//   - while the bridge is fresh and the product has a fabric code: the colour
//     has a colour code known to Al-Muhtaseb, and what is left after the
//     15 kg reserve covers the smallest orderable amount (minimum weight, or
//     one bolt when that is smaller). No bridge / stale data / no fabric code
//     → no stock limit.

const STOCK_KEEP = 15;
const STALE_MS = 15 * 60 * 1000;

const norm = (s) => String(s ?? "").trim().toLocaleLowerCase();
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const round3 = (v) => Math.round(v * 1000) / 1000;

function restockKey(productId, colorName) {
  return `${productId}::${colorName}`;
}

function colorCodeOf(config, colorName) {
  const c = ((config && config.globalColors) || []).find((g) => g && norm(g.name) === norm(colorName));
  return String((c && c.code) || "").trim();
}

function productColorCode(product, config, colorName) {
  const f = String((product && product.muhtasebCode) || "").trim();
  const c = colorCodeOf(config, colorName);
  return f && c ? f + c : null;
}

function isStockFresh(meta, now) {
  if (!meta || meta.enabled === false || !meta.lastStockSyncAt) return false;
  const t = Date.parse(meta.lastStockSyncAt);
  return Number.isFinite(t) && now - t < STALE_MS;
}

// Same as the app's sellableOf(): kilos the app may still sell.
function sellable(doc) {
  return round3(Math.max(0, num(doc && doc.availableKg) - STOCK_KEEP));
}

// Stock doc says this code is sold out (only meaningful for found codes).
function isOut(doc) {
  return !!(doc && doc.found === true && sellable(doc) <= 0);
}

// Same as the app's minOrderOf().
function minOrderOf(product) {
  const bolt = product && product.unit === "meter" ? 100 : 20;
  const m = Number(product && product.minimumOrderQuantity != null ? product.minimumOrderQuantity : bolt);
  return Number.isFinite(m) && m > 0 ? Math.min(m, bolt) : bolt;
}

// A stock doc lets the app sell this colour.
function docAllows(doc, minOrder) {
  return !!(doc && doc.found === true && sellable(doc) >= minOrder);
}

function manualOrderable(product, colorName) {
  if (!product || product.inStock === false) return false;
  const col = (product.colors || []).find((c) => c && c.name === colorName);
  return !!col && col.available !== false;
}

// stockDoc may be null (code unknown to the bridge).
function stockAllows(product, config, colorName, meta, stockDoc, now) {
  if (!isStockFresh(meta, now)) return true;
  if (!String((product && product.muhtasebCode) || "").trim()) return true;
  const code = productColorCode(product, config, colorName);
  if (!code) return false; // no colour code → «غير متوفر» in the app
  return docAllows(stockDoc, minOrderOf(product));
}

// Colours a product edit has just reopened by hand (off → on).
function reopenedColors(before, after) {
  if (!before || !after) return [];
  const out = [];
  for (const col of after.colors || []) {
    if (!col || !col.name) continue;
    if (manualOrderable(after, col.name) && !manualOrderable(before, col.name)) out.push(col.name);
  }
  return out;
}

// Stock went from not orderable to orderable for a product with this
// minimum. The bridge's very first write (no before) never notifies.
function stockReopened(before, after, minOrder = 0.001) {
  return !!before && !docAllows(before, minOrder) && docAllows(after, minOrder);
}

// Product colours that use a given Al-Muhtaseb material code.
function colorsForCode(products, config, code) {
  const out = [];
  for (const p of products || []) {
    if (!p || !p.id) continue;
    for (const col of p.colors || []) {
      if (col && col.name && productColorCode(p, config, col.name) === code) {
        out.push({ product: p, colorName: col.name });
      }
    }
  }
  return out;
}

// Mirrors lib/phoneUtils.ts (Egypt default).
function migrateLocalToE164(stored) {
  if (!stored) return stored;
  const trimmed = String(stored).trim();
  if (trimmed.startsWith("+")) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return trimmed;
  if (/^0{8,}\d{1,2}$/.test(digits)) return digits;
  return "+20" + digits.replace(/^0+/, "");
}

function canonicalPhone(p) {
  if (!p) return "";
  const trimmed = String(p).trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (/^0{6,}\d{0,4}$/.test(digits)) return digits;
  if (trimmed.startsWith("+")) return digits;
  const e164 = migrateLocalToE164(trimmed);
  if (e164.startsWith("+")) return e164.replace(/\D/g, "");
  return digits;
}

function message(productName, colorName) {
  return {
    title: "توفر اللون الذي طلبته",
    body: `اللون ${colorName} من ${productName} أصبح متوفراً الآن، يمكنك طلبه من التطبيق`,
  };
}

module.exports = {
  STOCK_KEEP, STALE_MS, restockKey, colorCodeOf, productColorCode, isStockFresh, sellable, isOut,
  manualOrderable, stockAllows, minOrderOf, docAllows, reopenedColors, stockReopened, colorsForCode,
  migrateLocalToE164, canonicalPhone, message,
};
