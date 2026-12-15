"use strict";
const { DEFAULTS } = require("../src/config");
const cfg = (over = {}) => JSON.parse(JSON.stringify({
  ...DEFAULTS,
  dryRun: false,
  muhtaseb: { ...DEFAULTS.muhtaseb, username: "A", password: "1", databaseName: "DB", accountId: 1610059, userId: 4, units: { kilo: { id: 233, equal: 1 }, meter: { id: 234, equal: 1 } } },
  ...over,
}));
const settings = {
  globalColors: [{ name: "أبيض", hex: "#fff", quantity: 1, code: "002" }, { name: "أسود", hex: "#000", quantity: 1, code: "001" }, { name: "أحمر", hex: "#f00", quantity: 1 }],
  companionMaterials: [{ id: "c1", name: "ليكرا", unit: "kilo", retailPrice: 50, wholesalePrice: 40, inStock: true, muhtasebCode: "900" }],
};
const products = [
  { id: "p1", name: "قطن", unit: "kilo", muhtasebCode: "1354", colors: [{ name: "أبيض" }, { name: "أسود" }, { name: "أحمر" }] },
  { id: "p2", name: "حرير", unit: "kilo", colors: [{ name: "أبيض" }] },
];
const order = (over = {}) => ({
  id: "o1",
  userName: "أحمد",
  userPhone: "+201000000000",
  status: "preparing",
  createdAt: "2026-12-20T10:00:00.000Z",
  paymentMethod: "cash",
  items: [
    { productId: "p1", productName: "قطن", colorName: "أبيض", quantity: 1, orderType: "weight", weight: 25, unitPrice: 100, unit: "kilo",
      companions: [{ materialId: "c1", materialName: "ليكرا", colorName: "أبيض", percentage: 10, orderType: "weight", unit: "kilo", unitPrice: 50, quantity: 1, weight: 2.5 }] },
    { productId: "p1", productName: "قطن", colorName: "أسود", quantity: 2, orderType: "pieces", unitPrice: 90, unit: "kilo" },
  ],
  ...over,
});
module.exports = { cfg, settings, products, order };
