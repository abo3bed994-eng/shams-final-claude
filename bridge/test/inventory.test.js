"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { Muhtaseb } = require("../src/muhtaseb");
const { InventoryPublisher, PART_SIZE } = require("../src/inventory");
const { startMock } = require("./mock-muhtaseb");
const F = require("./fixtures");
const log = { info() {}, warn() {}, error() {} };

function memDb() {
  const docs = new Map();
  const col = { doc: (id) => ({
    get: async () => ({ exists: docs.has(id), data: () => docs.get(id) }),
    set: async (d, o) => { docs.set(id, o && o.merge ? { ...(docs.get(id) || {}), ...d } : d); },
    delete: async () => { docs.delete(id); },
  }) };
  return { docs, collection: (name) => { assert.equal(name, "muhtaseb_inventory"); return col; } };
}

async function setup(stock, mockOpts = {}, inv = {}) {
  const mock = await startMock({ stock, ...mockOpts });
  const cfg = F.cfg();
  cfg.muhtaseb.baseUrl = mock.url;
  cfg.inventory = { enabled: true, storages: [], names: { "1": "الرئيسي" }, ...inv };
  const db = memDb();
  const pub = new InventoryPublisher({ cfg, db, muhtaseb: new Muhtaseb(cfg.muhtaseb, log), log, now: () => Date.parse("2026-12-24T10:00:00Z") });
  return { mock, db, pub };
}

test("inventory: every warehouse, only non-zero, names, index written", async () => {
  const { mock, db, pub } = await setup(
    [["1354002", { 1: 100, 2: 5 }], ["1354001", { 1: 0, 2: 12.5 }], ["777", { 1: -3, 5: 40 }]],
    { storages: [1, 2, 5] }
  );
  try {
    const st = await pub.run();
    assert.deepEqual(st.map((s) => [s.id, s.name, s.items]), [[1, "الرئيسي", 2], [2, "مستودع 2", 2], [5, "مستودع 5", 1]]);
    const inv = mock.state.calls.filter((c) => c.path === "/ReportProcedure/Get_Mat_Storage_Inventory");
    assert.equal(inv[inv.length - 1].body.Selected_Storage_Str, "1,2,5");
    const s1 = db.docs.get("s1_0").items.map((x) => [x.c, x.q]).sort();
    assert.deepEqual(s1, [["1354002", 100], ["777", -3]]);
    assert.equal(db.docs.get("_index").storages.length, 3);
    assert.equal(db.docs.get("_index").error, null);
  } finally { mock.close(); }
});

test("inventory: configured storages override, sale warehouse always included", async () => {
  const { mock, pub } = await setup([["1", { 1: 1, 3: 2 }]], { storages: [1, 2, 3, 4] }, { storages: [3] });
  try {
    const st = await pub.run();
    assert.deepEqual(st.map((s) => s.id), [1, 3]);
  } finally { mock.close(); }
});

test("inventory: many items split in parts, extra parts removed", async () => {
  const many = Array.from({ length: PART_SIZE + 10 }, (_, i) => [String(1000 + i), { 1: 1 }]);
  const { mock, db, pub } = await setup(many, { storages: [1] });
  try {
    let st = await pub.run();
    assert.equal(st[0].parts, 2);
    assert.ok(db.docs.has("s1_1"));
    mock.state.stock.clear();
    for (let i = 0; i < 5; i++) mock.state.stock.set(String(1000 + i), { 1: 1 });
    st = await pub.run();
    assert.equal(st[0].parts, 1);
    assert.ok(!db.docs.has("s1_1"));
    assert.equal(db.docs.get("s1_0").items.length, 5);
  } finally { mock.close(); }
});
