"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../pricing");

const products = new Map([
  ["cotton", { retailPrice: 300, wholesalePrice: 250 }],
  ["silk", { retailPrice: 500, wholesalePrice: 420, offerPrice: 450 }],
]);
const materials = new Map([["rib", { id: "rib", retailPrice: 200, wholesalePrice: 170 }]]);
const base = { mode: "retail", products, materials, lockEntries: [], ewalletPct: 1 };

const w = (pid, price, weight, extra = {}) => ({ productId: pid, productName: pid, colorName: "أبيض", colorHex: "#fff", quantity: 1, unitPrice: price, orderType: "weight", weight, ...extra });
const pc = (pid, price, qty, extra = {}) => ({ productId: pid, productName: pid, colorName: "أسود", colorHex: "#000", quantity: qty, unitPrice: price, orderType: "pieces", ...extra });
const order = (items, extra = {}) => {
  const total = P.cartTotal(items);
  const method = extra.paymentMethod ?? "cash";
  const fee = P.feeFor(method, total, 1);
  return { items, initialItems: items, total, initialTotal: total, paymentMethod: method, paymentFee: fee, totalWithFee: total + fee, ...extra };
};

test("correct retail order is untouched", () => {
  const r = P.reviewOrder(order([w("cotton", 300, 25), pc("silk", 450, 2)]), { ...base, isCreate: true });
  assert.deepEqual(r.patch, {});
  assert.equal(r.unverified.length, 0);
});

test("correct merchant (wholesale) order is untouched; offers never apply to wholesale", () => {
  const r = P.reviewOrder(order([w("cotton", 250, 25), w("silk", 420, 30)]), { ...base, mode: "wholesale", isCreate: true });
  assert.deepEqual(r.patch, {});
});

test("tampered unit price on create is corrected with totals and e-wallet fee", () => {
  const o = order([w("cotton", 1, 25)], { paymentMethod: "ewallet" });
  const r = P.reviewOrder(o, { ...base, isCreate: true });
  assert.equal(r.patch.items[0].unitPrice, 300);
  assert.equal(r.patch.initialItems[0].unitPrice, 300);
  assert.equal(r.patch.total, 7500);
  assert.equal(r.patch.initialTotal, 7500);
  assert.equal(r.patch.paymentFee, 75);
  assert.equal(r.patch.totalWithFee, 7575);
});

test("retail customer cannot pay wholesale price", () => {
  const r = P.reviewOrder(order([w("cotton", 250, 20)]), { ...base, isCreate: true });
  assert.equal(r.patch.items[0].unitPrice, 300);
  assert.equal(r.patch.total, 6000);
});

test("companion price tampering is corrected", () => {
  const it = w("cotton", 300, 20, { companions: [{ materialId: "rib", materialName: "ريب", colorName: "أبيض", colorHex: "#fff", percentage: 10, orderType: "weight", unit: "kg", unitPrice: 5, quantity: 1, weight: 2 }] });
  const r = P.reviewOrder(order([it]), { ...base, isCreate: true });
  assert.equal(r.patch.items[0].companions[0].unitPrice, 200);
  assert.equal(r.patch.total, 6000 + 400);
});

test("existing order keeps its locked price after a catalogue price change", () => {
  const created = order([w("cotton", 300, 25)]);
  const lock = P.reviewOrder(created, { ...base, isCreate: true }).lockEntries;
  const newCatalog = new Map([["cotton", { retailPrice: 350, wholesalePrice: 290 }]]);
  const edited = { ...created, items: [w("cotton", 300, 30)], total: 9000, paymentFee: 0, totalWithFee: 9000 };
  const r = P.reviewOrder(edited, { ...base, products: newCatalog, lockEntries: lock, isCreate: false });
  assert.deepEqual(r.patch, {});
});

test("item added later at a fake price gets the current catalogue price", () => {
  const created = order([w("cotton", 300, 25)]);
  const lock = P.reviewOrder(created, { ...base, isCreate: true }).lockEntries;
  const items = [w("cotton", 300, 25), w("silk", 10, 20)];
  const edited = { ...created, items, total: P.computeItemsTotal(items), totalWithFee: P.computeItemsTotal(items) };
  const r = P.reviewOrder(edited, { ...base, lockEntries: lock, isCreate: false });
  assert.equal(r.patch.items[1].unitPrice, 450);
  assert.equal(r.patch.total, 7500 + 9000);
});

test("locked price cannot be lowered on an update", () => {
  const created = order([w("cotton", 300, 25)]);
  const lock = P.reviewOrder(created, { ...base, isCreate: true }).lockEntries;
  const items = [w("cotton", 100, 25)];
  const r = P.reviewOrder({ ...created, items, total: 2500, totalWithFee: 2500 }, { ...base, lockEntries: lock, isCreate: false });
  assert.equal(r.patch.items[0].unitPrice, 300);
  assert.equal(r.patch.total, 7500);
});

test("total-only tampering is corrected", () => {
  const o = { ...order([w("cotton", 300, 25)]), total: 10, totalWithFee: 10 };
  const r = P.reviewOrder(o, { ...base, isCreate: false });
  assert.equal(r.patch.total, 7500);
  assert.equal(r.patch.totalWithFee, 7500);
});

test("e-wallet fee removed by the client is restored", () => {
  const o = { ...order([w("cotton", 300, 20)], { paymentMethod: "ewallet" }), paymentFee: 0, totalWithFee: 6000 };
  const r = P.reviewOrder(o, { ...base, isCreate: false });
  assert.equal(r.patch.paymentFee, 60);
  assert.equal(r.patch.totalWithFee, 6060);
});

test("pieces with actual weight and pending staff items use the app formula", () => {
  const items = [pc("cotton", 300, 2, { actualWeight: 37.5 })];
  const staff = [pc("cotton", 300, 2, { actualWeight: 30, stockStatus: "partial", availableQuantity: 30 })];
  const o = { ...order(items), pendingStaffItems: staff, pendingStaffTotal: P.computeItemsTotal(staff) };
  const r = P.reviewOrder(o, { ...base, isCreate: false });
  assert.deepEqual(r.patch, {});
});

test("unknown product / unknown customer role are left unchanged and reported", () => {
  const r1 = P.reviewOrder(order([w("ghost", 5, 20)]), { ...base, isCreate: true });
  assert.equal(r1.patch.items, undefined);
  assert.equal(r1.unverified.length, 2); // items + initialItems
  const r2 = P.reviewOrder(order([w("cotton", 5, 20)]), { ...base, mode: null, isCreate: true });
  assert.equal(r2.patch.items, undefined);
});

test("legacy order without fee fields is not given new fields", () => {
  const items = [w("cotton", 280, 20)];
  const o = { items, total: P.computeItemsTotal(items), paymentMethod: "cash" };
  const lock = P.entriesFromOrder(o); // legacy snapshot from previous state
  const r = P.reviewOrder(o, { ...base, lockEntries: lock, isCreate: false });
  assert.deepEqual(r.patch, {});
});

test("second run after a correction changes nothing (no loops)", () => {
  const o = order([w("cotton", 1, 25)], { paymentMethod: "ewallet" });
  const r1 = P.reviewOrder(o, { ...base, isCreate: true });
  const fixed = { ...o, ...r1.patch };
  const r2 = P.reviewOrder(fixed, { ...base, lockEntries: r1.lockEntries, isCreate: false });
  assert.deepEqual(r2.patch, {});
  assert.deepEqual(P.mergeEntries(r1.lockEntries, r2.lockEntries), r1.lockEntries);
});
