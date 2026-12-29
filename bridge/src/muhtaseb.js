"use strict";
// Client for the local Al-Muhtaseb API (http://127.0.0.1:5000).
// Login: POST /Login with Basic auth -> { Status: 200, Token }.
// Every other call sends the token in the `x-access-token` header.
// useLogin: false = the API needs no login: no /Login call and no token header.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_MAX_AGE_MS = 30 * 60 * 1000;

class MuhtasebError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

function pad(n) { return String(n).padStart(2, "0"); }
function ddmmyyyy(d) { return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`; }

// Finds the order GUID in an unknown-shaped response. Ignores Branch_GUID.
function findGuid(value, depth = 0) {
  if (value == null || depth > 6) return null;
  if (Array.isArray(value)) {
    for (const v of value) { const g = findGuid(v, depth + 1); if (g) return g; }
    return null;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      if (/branch/i.test(k)) continue;
      if (/guid/i.test(k) && typeof v === "string" && UUID_RE.test(v.trim())) return v.trim();
    }
    for (const [k, v] of Object.entries(value)) {
      if (/branch/i.test(k)) continue;
      if (v && typeof v === "object") { const g = findGuid(v, depth + 1); if (g) return g; }
    }
    return null;
  }
  if (typeof value === "string" && UUID_RE.test(value.trim())) return value.trim();
  return null;
}

// Collects every object in a response that has a notation containing `mark`.
function findByMark(value, mark, out = [], depth = 0) {
  if (value == null || depth > 6) return out;
  if (Array.isArray(value)) { value.forEach((v) => findByMark(v, mark, out, depth + 1)); return out; }
  if (typeof value === "object") {
    const hit = Object.entries(value).some(([k, v]) => /notation/i.test(k) && typeof v === "string" && v.includes(mark));
    if (hit) out.push(value);
    else Object.values(value).forEach((v) => findByMark(v, mark, out, depth + 1));
  }
  return out;
}

class Muhtaseb {
  constructor(cfg, log, fetchImpl = globalThis.fetch) {
    this.cfg = cfg;
    this.log = log;
    this.fetch = fetchImpl;
    this.token = null;
    this.tokenAt = 0;
  }

  get usesLogin() { return this.cfg.useLogin !== false; }

  get base() { return String(this.cfg.baseUrl || "http://127.0.0.1:5000").replace(/\/+$/, ""); }

  async login() {
    if (!this.usesLogin) return null;
    const auth = Buffer.from(`${this.cfg.username}:${this.cfg.password}`, "utf8").toString("base64");
    const res = await this.fetch(`${this.base}/Login`, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
      body: JSON.stringify({ Username: this.cfg.username, Password: this.cfg.password }),
      signal: AbortSignal.timeout(20000),
    });
    const body = await readBody(res);
    const token = body && (body.Token || body.token);
    if (!res.ok || !token) {
      throw new MuhtasebError(`فشل تسجيل الدخول إلى المحتسب (HTTP ${res.status})`, res.status, body);
    }
    this.token = token;
    this.tokenAt = Date.now();
    return token;
  }

  async request(method, path, { query, body } = {}, retried = false) {
    const useToken = this.usesLogin;
    if (useToken && (!this.token || Date.now() - this.tokenAt > TOKEN_MAX_AGE_MS)) await this.login();
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(query || {})) if (v != null && v !== "") url.searchParams.set(k, String(v));
    const res = await this.fetch(url.toString(), {
      method,
      headers: useToken ? { "x-access-token": this.token, "Content-Type": "application/json" } : { "Content-Type": "application/json" },
      body: body == null ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
    const data = await readBody(res);
    const tokenProblem = res.status === 401 || res.status === 403 ||
      (data && typeof data === "object" && /token/i.test(String(data.message || data.Message || data.error || "")));
    if (useToken && tokenProblem && !retried) {
      this.token = null;
      return this.request(method, path, { query, body }, true);
    }
    const status = data && typeof data === "object" ? Number(data.Status ?? data.status ?? res.status) : res.status;
    if (!res.ok || (Number.isFinite(status) && status >= 400)) {
      const msg = data && typeof data === "object" ? (data.message || data.Message || data.error || data.Error || JSON.stringify(data).slice(0, 300)) : String(data).slice(0, 300);
      throw new MuhtasebError(`المحتسب رفض الطلب (${method} ${path}, HTTP ${res.status}): ${msg}`, res.status, data);
    }
    return data;
  }

  inventoryBody(matId, extra = {}) {
    return {
      Mat_ID: matId == null ? null : String(matId),
      MatClass1: null, MatClass2: null, MatClass3: null, MatClass4: null, MatClass5: null,
      Selected_Storage_Str: String(this.cfg.storageId),
      Unit_Option: 0,
      Show_Zero_Mat: 1,
      Hide_Balanced_Mat: 0,
      Lot_No: null,
      GroupBy_Main_Mat: Number(this.cfg.groupByMainMat ?? 0),
      Lang_ID: 0,
      Production_Template_ID: null,
      Hide_Empty_Storage: 0,
      CashTable: "",
      CashTableSum: "",
      ...extra,
    };
  }

  rowQty(row) {
    const key = `Storage${this.cfg.storageId}_qty`;
    if (row[key] != null) return Number(row[key]) || 0;
    const k = Object.keys(row).find((x) => x.toLowerCase() === key.toLowerCase());
    return k ? Number(row[k]) || 0 : 0;
  }

  // Stock of one material code in the sale warehouse. found=false when the
  // code does not exist in Al-Muhtaseb.
  async stockOf(code) {
    const data = await this.request("POST", "/ReportProcedure/Get_Mat_Storage_Inventory", {
      query: { page: 1, per_page: 100, database_name: this.cfg.databaseName },
      body: this.inventoryBody(code),
    });
    const rows = (data && data._Mat_Storage_Inventory) || [];
    const row = rows.find((r) => String(r.Mat_ID) === String(Number(code)) || String(r.Mat_ID) === String(code));
    if (!row) return { found: false, qty: 0, name: null };
    return { found: true, qty: this.rowQty(row), name: row.Mat_Arb_Name || null };
  }

  // All materials of the sale warehouse in pages. Returns Map(code -> {qty,name}).
  async stockAll(perPage = 500) {
    const out = new Map();
    let page = 1;
    let cash = { CashTable: "", CashTableSum: "" };
    for (;;) {
      const data = await this.request("POST", "/ReportProcedure/Get_Mat_Storage_Inventory", {
        query: { page, per_page: perPage, database_name: this.cfg.databaseName },
        body: this.inventoryBody(null, cash),
      });
      const rows = (data && data._Mat_Storage_Inventory) || [];
      for (const r of rows) out.set(String(r.Mat_ID), { qty: this.rowQty(r), name: r.Mat_Arb_Name || null });
      if (data && data.CashTable) cash = { CashTable: data.CashTable, CashTableSum: data.CashTableSum || "" };
      const count = Number(data && data.Count);
      if (rows.length < perPage || (Number.isFinite(count) && out.size >= count) || page > 200) break;
      page += 1;
    }
    return out;
  }

  // Every material in the given warehouses (read-only report for the admin).
  // Returns { rows: [{ code, name, qty: { [storageId]: n } }], storages: [{ id, name, qty }] }.
  async inventoryAll(storageIds, perPage = 500) {
    const ids = [...new Set((storageIds || []).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0))];
    if (!ids.length) throw new Error("لا توجد مستودعات للقراءة");
    const rows = new Map();
    const sums = new Map();
    let page = 1;
    let cash = { CashTable: "", CashTableSum: "" };
    for (;;) {
      const data = await this.request("POST", "/ReportProcedure/Get_Mat_Storage_Inventory", {
        query: { page, per_page: perPage, database_name: this.cfg.databaseName },
        body: this.inventoryBody(null, { ...cash, Selected_Storage_Str: ids.join(",") }),
      });
      const list = (data && data._Mat_Storage_Inventory) || [];
      for (const r of list) {
        const qty = {};
        for (const [k, v] of Object.entries(r)) {
          const m = /^storage(\d+)_qty$/i.exec(k);
          if (m) qty[m[1]] = Number(v) || 0;
        }
        rows.set(String(r.Mat_ID), { code: String(r.Mat_ID), name: r.Mat_Arb_Name || r.Mat_Eng_Name || null, qty });
      }
      if (page === 1) storageSummary(data, sums);
      if (data && data.CashTable) cash = { CashTable: data.CashTable, CashTableSum: data.CashTableSum || "" };
      const count = Number(data && data.Count);
      if (list.length < perPage || (Number.isFinite(count) && rows.size >= count) || page > 400) break;
      page += 1;
    }
    return { rows: [...rows.values()], storages: [...sums.values()] };
  }

  // Warehouse IDs Al-Muhtaseb reports in the inventory summary.
  async storageList() {
    const data = await this.request("POST", "/ReportProcedure/Get_Mat_Storage_Inventory", {
      query: { page: 1, per_page: 1, database_name: this.cfg.databaseName },
      body: this.inventoryBody(null),
    });
    return [...storageSummary(data, new Map()).values()];
  }

  async createOrder(body) { return this.request("POST", "/ORDERS", { body }); }
  async updateOrder(body) { return this.request("PUT", "/ORDERS", { body }); }
  async deleteOrder(guid) { return this.request("DELETE", "/ORDERS", { body: { Mat_GUID: guid } }); }

  // Looks for an order we may have created before a crash, by our marker.
  async findOrderByMark(mark, since) {
    const from = new Date(since || Date.now() - 3 * 86400000);
    from.setDate(from.getDate() - 1);
    const to = new Date(Date.now() + 2 * 86400000);
    const data = await this.request("GET", "/ORDERS", { query: { From_Date: ddmmyyyy(from), To_Date: ddmmyyyy(to) } });
    const hits = findByMark(data, mark);
    for (const h of hits) { const g = findGuid(h); if (g) return g; }
    return null;
  }
}

// Reads `_Mat_Storage_Inventory_Sum` ([{ Storage_ID, Storage_Qty, ...name? }]).
function storageSummary(data, out) {
  const list = (data && data._Mat_Storage_Inventory_Sum) || [];
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || typeof r !== "object") continue;
    const idKey = Object.keys(r).find((k) => /^storage_?id$/i.test(k));
    const id = Number(idKey ? r[idKey] : NaN);
    if (!Number.isInteger(id) || id <= 0) continue;
    const nameKey = Object.keys(r).find((k) => /name/i.test(k) && typeof r[k] === "string" && r[k].trim());
    const qtyKey = Object.keys(r).find((k) => /qty/i.test(k));
    out.set(id, { id, name: nameKey ? r[nameKey].trim() : null, qty: qtyKey ? Number(r[qtyKey]) || 0 : null });
  }
  return out;
}

async function readBody(res) {
  const text = await res.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return text; }
}

module.exports = { Muhtaseb, MuhtasebError, findGuid, findByMark, ddmmyyyy, storageSummary };
