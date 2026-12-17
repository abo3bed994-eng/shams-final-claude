"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { SyncEngine } = require("../src/sync");
const { Muhtaseb } = require("../src/muhtaseb");
const { startMock } = require("./mock-muhtaseb");
const F = require("./fixtures");
const log = { info() {}, warn() {}, error() {} };

class MemStore {
  constructor() { this.syncs = new Map(); this.stock = new Map(); this.stockWrites = 0; }
  async setSync(id, d) { this.syncs.set(id, d); }
  async setStock(c, d) { this.stock.set(c, d); this.stockWrites++; }
  async setStockMeta(d) { this.meta = d; }
  async setStatus() {}
}

async function setup(cfgOver = {}, mockOpts = {}) {
  const mock = await startMock({ stock: [["1354002", 100], ["1354001", 60], ["900002", 30]], ...mockOpts });
  const cfg = F.cfg(cfgOver);
  cfg.muhtaseb.baseUrl = mock.url;
  const store = new MemStore();
  let t = Date.parse("2026-12-20T12:00:00Z");
  const engine = new SyncEngine({ cfg, store, muhtaseb: new Muhtaseb(cfg.muhtaseb, log), log, now: () => t });
  engine.products = F.products;
  engine.settings = F.settings;
  engine.startFrom = Date.parse("2026-12-20T00:00:00Z");
  return { mock, cfg, store, engine, tick: (ms) => { t += ms; } };
}

test("pending order not sent; preparing sends once; edit -> PUT; cancel -> DELETE", async () => {
  const { mock, store, engine } = await setup();
  try {
    engine.orders.set("o1", F.order({ status: "pending" }));
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 0);

    engine.orders.set("o1", F.order({ status: "preparing" }));
    await engine.reconcileOrders();
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 1);
    const s = store.syncs.get("o1");
    assert.equal(s.state, "sent");
    const sent = mock.state.orders.get(s.guid);
    assert.equal(sent.ORDER_DETAIL.length, 3);

    engine.orders.set("o1", F.order({ status: "ready" }));
    await engine.reconcileOrders();
    assert.equal(mock.state.calls.filter((c) => c.method === "PUT").length, 0, "status change alone is not an edit");

    const edited = F.order({ status: "ready" });
    edited.items[1].actualWeight = 41.2;
    engine.orders.set("o1", edited);
    await engine.reconcileOrders();
    assert.equal(mock.state.calls.filter((c) => c.method === "PUT").length, 1);
    assert.equal(mock.state.orders.get(s.guid).ORDER_DETAIL[2].QUANTITY, 41.2);

    engine.orders.set("o1", { ...edited, status: "cancelled" });
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 0);
    assert.equal(store.syncs.get("o1").state, "deleted");
    await engine.reconcileOrders();
    assert.equal(mock.state.calls.filter((c) => c.method === "DELETE").length, 1);
  } finally { mock.close(); }
});

test("old orders (before start) are never sent; deleting a delivered order keeps it", async () => {
  const { mock, store, engine } = await setup();
  try {
    engine.orders.set("old", F.order({ id: "old", status: "preparing", createdAt: "2026-12-01T00:00:00Z" }));
    engine.orders.set("o2", F.order({ id: "o2", status: "delivered" }));
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 1);
    engine.orders.delete("o2");
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 1);
    assert.equal(store.syncs.get("o2").state, "kept");
  } finally { mock.close(); }
});

test("deleting an in-progress order removes it from Al-Muhtaseb", async () => {
  const { mock, engine } = await setup();
  try {
    engine.orders.set("o1", F.order());
    await engine.reconcileOrders();
    engine.orders.delete("o1");
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 0);
  } finally { mock.close(); }
});

test("missing codes: not sent, error recorded; sent after codes added", async () => {
  const { mock, store, engine } = await setup();
  try {
    engine.orders.set("o1", F.order({ items: [{ productId: "p2", productName: "حرير", colorName: "أبيض", orderType: "weight", weight: 20, unitPrice: 10 }] }));
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 0);
    assert.equal(store.syncs.get("o1").state, "error");
    assert.match(store.syncs.get("o1").error, /حرير/);
    engine.products = F.products.map((p) => (p.id === "p2" ? { ...p, muhtasebCode: "1400" } : p));
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 1);
    assert.equal([...mock.state.orders.values()][0].ORDER_DETAIL[0].ID_MATERIAL, 1400002);
  } finally { mock.close(); }
});

test("server error -> retry with backoff, no duplicate", async () => {
  const { mock, store, engine, tick } = await setup();
  try {
    mock.state.failCreate = 1;
    engine.orders.set("o1", F.order());
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 0);
    assert.ok(store.syncs.get("o1").nextTryAt);
    await engine.reconcileOrders(); // still in backoff
    assert.equal(mock.state.calls.filter((c) => c.method === "POST" && c.path === "/ORDERS").length, 1);
    tick(25000);
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 1);
    assert.equal(store.syncs.get("o1").state, "sent");
  } finally { mock.close(); }
});

test("crash after POST: finds existing order by marker instead of re-creating", async () => {
  const { mock, store, engine } = await setup();
  try {
    engine.orders.set("o1", F.order());
    await engine.reconcileOrders();
    const guid = store.syncs.get("o1").guid;
    // Simulate a crash that lost the guid while state was "posting".
    engine.syncs.set("o1", { orderId: "o1", state: "posting", postingAt: "2026-12-20T11:00:00Z" });
    await engine.reconcileOrders();
    assert.equal(mock.state.orders.size, 1);
    assert.equal(store.syncs.get("o1").guid, guid);
  } finally { mock.close(); }
});

test("POST without guid in reply: looked up by marker", async () => {
  const { mock, store, engine } = await setup({}, { returnGuid: false });
  try {
    engine.orders.set("o1", F.order());
    await engine.reconcileOrders();
    assert.equal(store.syncs.get("o1").state, "sent");
    assert.ok(mock.state.orders.has(store.syncs.get("o1").guid));
  } finally { mock.close(); }
});

test("dry run never writes to Al-Muhtaseb", async () => {
  const { mock, store, engine } = await setup({ dryRun: true });
  try {
    engine.orders.set("o1", F.order());
    await engine.reconcileOrders();
    engine.orders.set("o1", F.order({ status: "cancelled" }));
    await engine.reconcileOrders();
    assert.equal(mock.state.calls.filter((c) => c.path === "/ORDERS").length, 0);
    assert.ok(["dry_run", "deleted"].includes(store.syncs.get("o1").state));
  } finally { mock.close(); }
});

test("stock: available = stock - reserved, rewrites only on change", async () => {
  const { mock, store, engine } = await setup();
  try {
    engine.orders.set("a", F.order({ id: "a", status: "pending" }));
    engine.orders.set("b", F.order({ id: "b", status: "delivered" }));
    await engine.syncStock();
    const w = store.stock.get("1354002");
    assert.equal(w.stockKg, 100);
    assert.equal(w.reservedKg, 25);
    assert.equal(w.availableKg, 75);
    assert.equal(store.stock.get("1354001").availableKg, 20);
    assert.equal(store.stock.get("900001").found, false);
    const writes = store.stockWrites;
    await engine.syncStock();
    assert.equal(store.stockWrites, writes);
    engine.orders.delete("a");
    await engine.writeStock();
    assert.equal(store.stock.get("1354002").availableKg, 100);
    assert.equal(store.meta.enabled, true);
    assert.ok(store.meta.lastStockSyncAt);
    const st = engine.status();
    assert.equal(st.muhtasebOk, true);
    assert.ok(st.missingInMuhtaseb.some((x) => x.startsWith("900001")));
  } finally { mock.close(); }
});
