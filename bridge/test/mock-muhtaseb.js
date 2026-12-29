"use strict";
// A fake Al-Muhtaseb API following API.txt, for tests.
const http = require("http");
const crypto = require("crypto");

function startMock(opts = {}) {
  const state = { orders: new Map(), stock: new Map(opts.stock || []), tokens: new Set(), calls: [], returnGuid: opts.returnGuid !== false, failCreate: 0 };
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : null;
    const url = new URL(req.url, "http://x");
    state.calls.push({ method: req.method, path: url.pathname, body, query: Object.fromEntries(url.searchParams) });
    const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
    if (url.pathname === "/Login") {
      const auth = Buffer.from(String(req.headers.authorization || "").replace("Basic ", ""), "base64").toString();
      if (auth !== "A:1") return send(401, { Status: 401, message: "bad login" });
      const t = crypto.randomUUID(); state.tokens.add(t); return send(200, { Status: 200, Token: t });
    }
    if (opts.noAuth && req.headers["x-access-token"] !== undefined) return send(400, { message: "unexpected token header" });
    if (!opts.noAuth && !state.tokens.has(req.headers["x-access-token"])) return send(401, { message: "Token is invalid!" });
    if (url.pathname === "/ReportProcedure/Get_Mat_Storage_Inventory") {
      const id = body.Mat_ID;
      const rows = [];
      const ids = String(body.Selected_Storage_Str).split(",").map((x) => x.trim()).filter(Boolean);
      for (const [code, qty] of state.stock) {
        if (id != null && String(id) !== code) continue;
        const row = { Mat_ID: Number(code), Mat_Arb_Name: "مادة " + code };
        ids.forEach((sid, i) => { row[`Storage${sid}_qty`] = typeof qty === "object" ? (qty[sid] ?? 0) : (i === 0 ? qty : 0); });
        rows.push(row);
      }
      const page = Number(url.searchParams.get("page") || 1), per = Number(url.searchParams.get("per_page") || 100);
      const pageRows = rows.slice((page - 1) * per, page * per);
      const sum = (opts.storages || ids.map(Number)).map((sid) => ({ Storage_ID: sid, Storage_Qty: 0 }));
      return send(200, { _Mat_Storage_Inventory: pageRows, _Mat_Storage_Inventory_Sum: sum, CashTable: "t1", CashTableSum: "t2", Count: rows.length });
    }
    if (url.pathname === "/ORDERS") {
      if (req.method === "POST") {
        if (state.failCreate > 0) { state.failCreate--; return send(500, { Status: 500, message: "db busy" }); }
        const g = crypto.randomUUID(); state.orders.set(g, body);
        return send(200, state.returnGuid ? { Status: 200, ORDER_Guid: g } : { Status: 200, message: "ok" });
      }
      if (req.method === "PUT") {
        if (!state.orders.has(body.ORDER_Guid)) return send(404, { Status: 404, message: "order not found" });
        state.orders.set(body.ORDER_Guid, body); return send(200, { Status: 200 });
      }
      if (req.method === "DELETE") {
        if (!state.orders.delete(body.Mat_GUID)) return send(404, { Status: 404, message: "order not found" });
        return send(200, { Status: 200 });
      }
      if (req.method === "GET") {
        return send(200, { ORDERS: [...state.orders.entries()].map(([g, o]) => ({ ORDER_Guid: g, NOTATION_ORDER: o.NOTATION_ORDER, Branch_GUID: o.Branch_GUID })) });
      }
    }
    send(404, { message: "not found" });
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r({ state, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}
module.exports = { startMock };
