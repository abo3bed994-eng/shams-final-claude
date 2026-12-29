"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

const DEFAULTS = {
  dryRun: true,
  muhtaseb: {
    baseUrl: "http://127.0.0.1:5000",
    // false = the API needs no login (no /Login, no token).
    useLogin: true,
    username: "",
    password: "",
    databaseName: "",
    storageId: 1,
    accountId: 0,
    userId: 0,
    currencyId: 1,
    currencyRate: 1,
    branchGuid: "11111111-1111-1111-1111-111111111111",
    groupByMainMat: 0,
    units: { kilo: { id: 0, equal: 1 }, meter: { id: 0, equal: 1 } },
  },
  firebase: { serviceAccountFile: "serviceAccount.json" },
  stock: {
    intervalSeconds: 60,
    query: "perMaterial",
    concurrency: 3,
    // false = the app ignores stock (no limits, no «باقي X كيلو»).
    showInApp: true,
    reserveStatuses: ["scheduled", "pending", "received", "preparing", "ready", "ready_to_ship"],
  },
  // Full inventory of every warehouse for the admin «المستودعات» screen.
  inventory: {
    enabled: true,
    intervalSeconds: 600,
    // [] = every warehouse Al-Muhtaseb reports; or e.g. [1, 2, 5].
    storages: [],
    // Names shown in the app, e.g. { "1": "الرئيسي", "2": "المخزن الثاني" }.
    names: { "1": "الرئيسي" },
  },
  orders: {
    intervalSeconds: 20,
    sendStatuses: ["preparing", "ready", "ready_to_ship", "shipped", "delivered"],
    startFrom: "",
  },
};

function merge(a, b) {
  if (Array.isArray(b)) return b;
  if (b && typeof b === "object" && a && typeof a === "object" && !Array.isArray(a)) {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) if (!k.startsWith("_")) out[k] = merge(a[k], v);
    return out;
  }
  return b === undefined ? a : b;
}

function loadConfig(file = path.join(ROOT, "config.json")) {
  if (!fs.existsSync(file)) {
    throw new Error(`ملف الإعدادات غير موجود: ${file}\nانسخ config.example.json باسم config.json وعبّئه.`);
  }
  const raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  const cfg = merge(DEFAULTS, raw);
  const problems = [];
  const m = cfg.muhtaseb;
  if (m.useLogin !== false && !m.username) problems.push("muhtaseb.username فارغ");
  if (!m.databaseName) problems.push("muhtaseb.databaseName فارغ");
  if (!cfg.dryRun) {
    if (!Number(m.accountId)) problems.push("muhtaseb.accountId (رقم حساب «عملاء التطبيق») غير مضبوط");
    if (!Number(m.userId)) problems.push("muhtaseb.userId غير مضبوط");
    if (!Number(m.units.kilo && m.units.kilo.id)) problems.push("muhtaseb.units.kilo.id (رقم وحدة الكيلو) غير مضبوط");
  }
  cfg.serviceAccountPath = path.isAbsolute(cfg.firebase.serviceAccountFile)
    ? cfg.firebase.serviceAccountFile
    : path.join(ROOT, cfg.firebase.serviceAccountFile);
  return { cfg, problems };
}

module.exports = { loadConfig, ROOT, DEFAULTS };
