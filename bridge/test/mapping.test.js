"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../src/mapping");
const F = require("./fixtures");

const cat = () => M.buildCatalog(F.products, F.settings);

test("lines: fabric code + colour code, weight, pieces estimate and companion", () => {
  const { lines, missing } = M.orderLines(F.order(), cat());
  assert.deepEqual(missing, []);
  assert.deepEqual(lines.map((l) => [l.code, l.qty, l.price]), [["1354002", 25, 100], ["900002", 2.5, 50], ["1354001", 40, 90]]);
});

test("pieces with actual weight uses actual weight", () => {
  const o = F.order({ items: [{ productId: "p1", colorName: "أسود", quantity: 2, orderType: "pieces", actualWeight: 37.4, unitPrice: 90, unit: "kilo" }] });
  assert.equal(M.orderLines(o, cat()).lines[0].qty, 37.4);
});

test("unavailable skipped, partial uses available quantity", () => {
  const o = F.order({ items: [
    { productId: "p1", colorName: "أبيض", orderType: "weight", weight: 30, unitPrice: 100, stockStatus: "unavailable" },
    { productId: "p1", colorName: "أسود", orderType: "weight", weight: 30, unitPrice: 100, stockStatus: "partial", availableQuantity: 12 },
  ] });
  const { lines } = M.orderLines(o, cat());
  assert.deepEqual(lines.map((l) => [l.code, l.qty]), [["1354001", 12]]);
});

test("missing codes are reported, colour lookup ignores spaces/case", () => {
  const o = F.order({ items: [
    { productId: "p2", colorName: "أبيض", orderType: "weight", weight: 20, unitPrice: 1 },
    { productId: "p1", colorName: "أحمر", orderType: "weight", weight: 20, unitPrice: 1 },
    { productId: "p1", colorName: " أبيض ", orderType: "weight", weight: 20, unitPrice: 1 },
    { productId: "zz", colorName: "أبيض", orderType: "weight", weight: 20, unitPrice: 1 },
  ] });
  const { lines, missing } = M.orderLines(o, cat());
  assert.equal(lines.length, 1);
  assert.equal(missing.length, 3);
  assert.match(missing[0], /حرير/);
  assert.match(missing[1], /أحمر/);
});

test("order body: totals, unit ids, account, notation with marker", () => {
  const c = F.cfg();
  const o = F.order({ paymentMethod: "ewallet", paymentFee: 50.5, branchName: "فرع 1" });
  const { lines } = M.orderLines(o, cat());
  const b = M.buildOrderBody(o, lines, c, null);
  assert.equal(b.ID_ACCOUNT, 1610059);
  assert.equal(b.ORDER_DETAIL.length, 3);
  assert.equal(b.ORDER_DETAIL[0].ID_MATERIAL, 1354002);
  assert.equal(b.ORDER_DETAIL[0].ID_UNIT, 233);
  assert.equal(b.TOTAL_ORDER, 25 * 100 + 2.5 * 50 + 40 * 90);
  assert.equal(b.Order_Net, b.TOTAL_ORDER);
  assert.match(b.NOTATION_ORDER, /\[APP:o1\]/);
  assert.match(b.NOTATION_ORDER, /أحمد/);
  assert.match(b.NOTATION_ORDER, /\+201000000000/);
  assert.match(b.NOTATION_ORDER, /رسوم المحفظة: 50.5/);
  assert.equal(b.ORDER_Guid, undefined);
  const put = M.buildOrderBody(o, lines, c, "g-1");
  assert.equal(put.ORDER_Guid, "g-1");
  assert.equal(put.ACTIVE_INDICATOR, 1);
  assert.equal(put.DATE_ORDER, b.DATE_ORDER);
});

test("order date is MM-DD-YYYY of the order's creation day", () => {
  assert.match(M.buildOrderBody(F.order(), [], F.cfg(), null).DATE_ORDER, /^\d{2}-\d{2}-\d{4}$/);
  assert.equal(M.orderDate({ createdAt: "2026-12-28T10:00:00" }), "12-28-2026");
  assert.equal(M.orderDate({ createdAt: "2026-03-05T10:00:00" }), "03-05-2026");
  assert.equal(M.orderDate({}, new Date(2026, 11, 30, 12).getTime()), "12-30-2026");
});

test("hash changes on quantity edit only", () => {
  const c = cat();
  const a = M.linesHash(F.order(), M.orderLines(F.order(), c).lines);
  const b = M.linesHash(F.order({ status: "ready" }), M.orderLines(F.order({ status: "ready" }), c).lines);
  assert.equal(a, b);
  const o2 = F.order();
  o2.items[0].weight = 26;
  assert.notEqual(a, M.linesHash(o2, M.orderLines(o2, c).lines));
});

test("reserved sums only chosen statuses; sellable codes", () => {
  const c = cat();
  const orders = [F.order({ id: "a", status: "pending" }), F.order({ id: "b", status: "delivered" }), F.order({ id: "c", status: "received" })];
  const r = M.reservedByCode(orders, c, ["pending", "received"]);
  assert.equal(r.get("1354002"), 50);
  assert.equal(r.get("1354001"), 80);
  const codes = M.sellableCodes(F.products, F.settings, c);
  assert.deepEqual([...codes.keys()].sort(), ["1354001", "1354002", "900001", "900002"]);
});
