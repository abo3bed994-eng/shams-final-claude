"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { Muhtaseb, findGuid } = require("../src/muhtaseb");
const { startMock } = require("./mock-muhtaseb");
const log = { info() {}, warn() {}, error() {} };

test("findGuid ignores Branch_GUID and digs nested", () => {
  assert.equal(findGuid({ Branch_GUID: "11111111-1111-1111-1111-111111111111", data: [{ ORDER_Guid: "40d13b21-2f49-4b61-94cf-6d4fb1232b55" }] }), "40d13b21-2f49-4b61-94cf-6d4fb1232b55");
  assert.equal(findGuid({ Status: 200 }), null);
});

test("login, token reuse, re-login on invalid token, stock read", async () => {
  const mock = await startMock({ stock: [["1354002", 120.5]] });
  try {
    const mh = new Muhtaseb({ baseUrl: mock.url, username: "A", password: "1", databaseName: "DB", storageId: 1 }, log);
    assert.deepEqual(await mh.stockOf("1354002"), { found: true, qty: 120.5, name: "مادة 1354002" });
    assert.equal((await mh.stockOf("1354009")).found, false);
    mock.state.tokens.clear();
    assert.equal((await mh.stockOf("1354002")).qty, 120.5);
    const logins = mock.state.calls.filter((c) => c.path === "/Login").length;
    assert.equal(logins, 2);
    const inv = mock.state.calls.find((c) => c.path.includes("Inventory"));
    assert.equal(inv.query.database_name, "DB");
    assert.equal(inv.body.Selected_Storage_Str, "1");
    const all = await mh.stockAll();
    assert.equal(all.get("1354002").qty, 120.5);
  } finally { mock.close(); }
});

test("bad password gives a clear error", async () => {
  const mock = await startMock();
  try {
    const mh = new Muhtaseb({ baseUrl: mock.url, username: "A", password: "x", storageId: 1 }, log);
    await assert.rejects(mh.login(), /فشل تسجيل الدخول/);
  } finally { mock.close(); }
});

test("useLogin false: no /Login call and no token header", async () => {
  const mock = await startMock({ noAuth: true, stock: [["1354002", 80]] });
  try {
    const mh = new Muhtaseb({ baseUrl: mock.url, useLogin: false, databaseName: "DB", storageId: 1 }, log);
    assert.equal(await mh.login(), null);
    assert.equal((await mh.stockOf("1354002")).qty, 80);
    assert.equal((await mh.stockAll()).get("1354002").qty, 80);
    assert.equal(await mh.findOrderByMark("x"), null);
    assert.equal(mock.state.calls.filter((c) => c.path === "/Login").length, 0);
  } finally { mock.close(); }
});
