"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../restock");

const config = { globalColors: [{ name: "أبيض", code: "002" }, { name: "أسود", code: "001" }, { name: "أحمر" }] };
const product = (colors, extra = {}) => ({ id: "p1", name: "قطن", muhtasebCode: "1354", inStock: true, colors, ...extra });
const now = Date.parse("2026-12-18T10:00:00Z");
const fresh = { enabled: true, lastStockSyncAt: "2026-12-18T09:58:00Z" };
const stale = { enabled: true, lastStockSyncAt: "2026-12-18T09:00:00Z" };
const doc = (availableKg, found = true) => ({ found, availableKg });

test("material code = fabric + colour", () => {
  assert.equal(R.productColorCode(product([]), config, "أبيض"), "1354002");
  assert.equal(R.productColorCode(product([]), config, " أبيض "), "1354002");
  assert.equal(R.productColorCode(product([]), config, "أحمر"), null);
  assert.equal(R.productColorCode(product([], { muhtasebCode: "" }), config, "أبيض"), null);
});

test("sold out = 15 kg reserve", () => {
  assert.equal(R.isOut(doc(15)), true);
  assert.equal(R.isOut(doc(15.0004)), true);
  assert.equal(R.isOut(doc(15.5)), false);
  assert.equal(R.isOut(doc(0, false)), false);
  assert.equal(R.isOut(null), false);
});

test("stock reopened only when it becomes orderable", () => {
  assert.equal(R.stockReopened(doc(10), doc(40), 20), true);
  assert.equal(R.stockReopened(doc(10), doc(30), 20), false); // 15 left < 20
  assert.equal(R.stockReopened(doc(10), doc(30), 10), true);
  assert.equal(R.stockReopened(doc(20), doc(60), 20), true); // 5 left was not orderable
  assert.equal(R.stockReopened(doc(0, false), doc(60), 20), true); // code added to Al-Muhtaseb
  assert.equal(R.stockReopened(doc(40), doc(60), 20), false); // already orderable
  assert.equal(R.stockReopened(null, doc(60), 20), false); // first write by the bridge
  assert.equal(R.stockReopened(doc(10), null, 20), false); // deleted
  assert.equal(R.stockReopened(doc(10), doc(0, false), 20), false); // unknown code = not orderable
  assert.equal(R.stockReopened(doc(40), doc(40), 20), false); // bridge restart rewrite
});

test("minimum orderable amount", () => {
  assert.equal(R.minOrderOf({}), 20);
  assert.equal(R.minOrderOf({ minimumOrderQuantity: 10 }), 10);
  assert.equal(R.minOrderOf({ minimumOrderQuantity: 50 }), 20);
  assert.equal(R.minOrderOf({ unit: "meter" }), 100);
  assert.equal(R.minOrderOf({ minimumOrderQuantity: 0 }), 20);
});

test("stock limit only with fresh data and a fabric code", () => {
  const p = product([{ name: "أبيض" }, { name: "أحمر" }]);
  assert.equal(R.stockAllows(p, config, "أبيض", fresh, doc(10), now), false);
  assert.equal(R.stockAllows(p, config, "أبيض", fresh, doc(30), now), false); // 15 left < 20
  assert.equal(R.stockAllows(p, config, "أبيض", fresh, doc(35), now), true);
  assert.equal(R.stockAllows({ ...p, minimumOrderQuantity: 1 }, config, "أبيض", fresh, doc(16), now), true);
  assert.equal(R.stockAllows(p, config, "أبيض", stale, doc(10), now), true);
  assert.equal(R.stockAllows(p, config, "أبيض", { ...fresh, enabled: false }, doc(10), now), true);
  assert.equal(R.stockAllows(p, config, "أبيض", null, doc(10), now), true);
  assert.equal(R.stockAllows(p, config, "أبيض", fresh, null, now), false); // unknown to the bridge
  assert.equal(R.stockAllows(p, config, "أبيض", fresh, doc(10, false), now), false); // not in Al-Muhtaseb
  assert.equal(R.stockAllows(p, config, "أحمر", fresh, doc(10), now), false); // no colour code
  assert.equal(R.stockAllows({ ...p, muhtasebCode: "" }, config, "أحمر", fresh, null, now), true); // no fabric code
});

test("manual state", () => {
  assert.equal(R.manualOrderable(product([{ name: "أبيض" }]), "أبيض"), true);
  assert.equal(R.manualOrderable(product([{ name: "أبيض", available: false }]), "أبيض"), false);
  assert.equal(R.manualOrderable(product([{ name: "أبيض" }], { inStock: false }), "أبيض"), false);
  assert.equal(R.manualOrderable(product([{ name: "أبيض" }]), "أسود"), false);
  assert.equal(R.manualOrderable(null, "أبيض"), false);
});

test("reopened colours by hand", () => {
  const before = product([{ name: "أبيض", available: false }, { name: "أسود" }, { name: "أحمر", available: false }]);
  const after = product([{ name: "أبيض" }, { name: "أسود" }, { name: "أحمر", available: false }]);
  assert.deepEqual(R.reopenedColors(before, after), ["أبيض"]);
  assert.deepEqual(R.reopenedColors(after, before), []);
  // whole product back in stock reopens every colour that is on
  const b2 = product([{ name: "أبيض" }, { name: "أحمر", available: false }], { inStock: false });
  const a2 = product([{ name: "أبيض" }, { name: "أحمر", available: false }]);
  assert.deepEqual(R.reopenedColors(b2, a2), ["أبيض"]);
  assert.deepEqual(R.reopenedColors(after, after), []); // price edit etc.
});

test("colours for a code", () => {
  const p1 = product([{ name: "أبيض" }, { name: "أسود" }]);
  const p2 = { id: "p2", muhtasebCode: "1354", colors: [{ name: "أبيض" }] };
  const p3 = { id: "p3", muhtasebCode: "9999", colors: [{ name: "أبيض" }] };
  const r = R.colorsForCode([p1, p2, p3], config, "1354002").map((x) => `${x.product.id}:${x.colorName}`);
  assert.deepEqual(r, ["p1:أبيض", "p2:أبيض"]);
});

test("phones match the app", () => {
  assert.equal(R.migrateLocalToE164("01221131138"), "+201221131138");
  assert.equal(R.migrateLocalToE164("+201221131138"), "+201221131138");
  assert.equal(R.canonicalPhone("01221131138"), R.canonicalPhone("+201221131138"));
  assert.equal(R.restockKey("p1", "أبيض"), "p1::أبيض");
});

test("message text unchanged", () => {
  const m = R.message("قطن", "أبيض");
  assert.equal(m.title, "توفر اللون الذي طلبته");
  assert.equal(m.body, "اللون أبيض من قطن أصبح متوفراً الآن، يمكنك طلبه من التطبيق");
});
