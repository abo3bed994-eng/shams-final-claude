"use strict";
// Shams Tex <-> Al-Muhtaseb bridge. Runs on the shop computer next to
// Al-Muhtaseb. Talks to Al-Muhtaseb on 127.0.0.1 and to Firebase over the
// internet (outbound only, no open ports).

const fs = require("fs");
const path = require("path");
const { loadConfig, ROOT } = require("./config");
const { createLogger } = require("./log");
const { Muhtaseb } = require("./muhtaseb");
const { SyncEngine } = require("./sync");
const { FirestoreStore } = require("./store");
const { InventoryPublisher } = require("./inventory");
const M = require("./mapping");

const VERSION = require("../package.json").version;
const log = createLogger(path.join(ROOT, "logs"));

function initFirebase(cfg) {
  if (!fs.existsSync(cfg.serviceAccountPath)) {
    throw new Error(`ملف مفتاح Firebase غير موجود: ${cfg.serviceAccountPath}`);
  }
  const { initializeApp, cert } = require("firebase-admin/app");
  const { getFirestore } = require("firebase-admin/firestore");
  const sa = JSON.parse(fs.readFileSync(cfg.serviceAccountPath, "utf8"));
  initializeApp({ credential: cert(sa), projectId: sa.project_id });
  const db = getFirestore();
  db.settings({ ignoreUndefinedProperties: true });
  return { db, projectId: sa.project_id };
}

// ---------------------------------------------------------------- --test
async function selfTest(argCode) {
  const say = (m) => console.log(m);
  say(`جسر شمس تكس ↔ المحتسب — فحص الإعدادات (نسخة ${VERSION})\n`);
  const { cfg, problems } = loadConfig();
  say(`وضع التجربة (dryRun): ${cfg.dryRun ? "مفعّل — لن يُرسل أي طلب للمحتسب" : "متوقف — الطلبات تُرسل فعلياً"}`);
  problems.forEach((p) => say(`⚠ ${p}`));

  let ok = true;
  let products = [], settings = null;
  try {
    const { db, projectId } = initFirebase(cfg);
    const [ps, cs] = await Promise.all([db.collection("products").get(), db.collection("config").doc("main").get()]);
    products = ps.docs.map((d) => d.data());
    settings = cs.exists ? cs.data() : {};
    say(`✔ Firebase: متصل بمشروع ${projectId} — ${products.length} منتج`);
  } catch (e) { ok = false; say(`✘ Firebase: ${e.message}`); }

  const catalog = M.buildCatalog(products, settings || {});
  const codes = M.sellableCodes(products, settings || {}, catalog);
  const noFabric = products.filter((p) => !String(p.muhtasebCode || "").trim()).map((p) => p.name);
  const noColor = ((settings && settings.globalColors) || []).filter((c) => !String(c.code || "").trim()).map((c) => c.name);
  say(`أكواد مواد جاهزة للمزامنة: ${codes.size}`);
  if (noFabric.length) say(`⚠ منتجات بدون كود محتسب (${noFabric.length}): ${noFabric.slice(0, 15).join("، ")}${noFabric.length > 15 ? "…" : ""}`);
  if (noColor.length) say(`⚠ ألوان بدون كود محتسب (${noColor.length}): ${noColor.slice(0, 15).join("، ")}${noColor.length > 15 ? "…" : ""}`);

  const mh = new Muhtaseb(cfg.muhtaseb, log);
  try {
    if (mh.usesLogin) {
      await mh.login();
      say(`✔ المحتسب: تسجيل الدخول نجح (${mh.base})`);
    } else {
      say(`✔ المحتسب: بدون تسجيل دخول (useLogin: false) — ${mh.base}`);
    }
    const sample = argCode ? [argCode] : [...codes.keys()].slice(0, 5);
    for (const code of sample) {
      const s = await mh.stockOf(code);
      say(s.found
        ? `   ${code} ${codes.get(code) || ""}: ${s.qty} في المستودع ${cfg.muhtaseb.storageId} (${s.name || ""})`
        : `   ${code} ${codes.get(code) || ""}: غير موجود في المحتسب`);
    }
    if (argCode) {
      const raw = await mh.request("POST", "/ReportProcedure/Get_Mat_Storage_Inventory", {
        query: { page: 1, per_page: 100, database_name: cfg.muhtaseb.databaseName },
        body: mh.inventoryBody(argCode),
      });
      say(`\nالرد الكامل للمادة ${argCode}:\n${JSON.stringify(raw, null, 2).slice(0, 3000)}`);
    }
  } catch (e) { ok = false; say(`✘ المحتسب: ${e.message}`); }

  if (ok && cfg.inventory.enabled !== false) {
    try {
      const inv = new InventoryPublisher({ cfg, db: null, muhtaseb: mh, log });
      const ids = await inv.storageIds();
      const { rows } = await mh.inventoryAll(ids);
      say(`\nالمستودعات (للمدير — قراءة فقط):`);
      for (const id of ids) {
        const n = rows.filter((r) => Math.abs(r.qty[String(id)] || 0) >= 0.0005).length;
        say(`   ${id} — ${inv.nameOf(id)}: ${n} مادة فيها رصيد`);
      }
    } catch (e) { say(`⚠ جرد المستودعات: ${e.message} (لا يؤثر على المخزون أو الطلبات)`); }
  }

  say(ok && !problems.length ? "\n✔ كل شيء جاهز." : "\nصحّح الملاحظات أعلاه ثم أعد الفحص.");
  process.exit(ok ? 0 : 1);
}

// ---------------------------------------------------------------- main
// Only one copy may run, or orders could be sent twice.
function takeLock() {
  const file = path.join(ROOT, "logs", "bridge.pid");
  try {
    const pid = Number(fs.readFileSync(file, "utf8"));
    if (pid && pid !== process.pid) {
      try { process.kill(pid, 0); throw new Error(`الجسر يعمل بالفعل (PID ${pid}). لا يمكن تشغيل نسختين.`); }
      catch (e) { if (e.code !== "ESRCH") throw e; }
    }
  } catch (e) { if (e.code !== "ENOENT") throw e; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, String(process.pid));
  process.on("exit", () => { try { if (Number(fs.readFileSync(file, "utf8")) === process.pid) fs.unlinkSync(file); } catch {} });
}

async function main() {
  takeLock();
  const { cfg, problems } = loadConfig();
  log.info(`بدء الجسر نسخة ${VERSION} — ${cfg.dryRun ? "وضع التجربة (لا إرسال)" : "وضع التشغيل الفعلي"}`);
  if (problems.length) {
    problems.forEach((p) => log.error(p));
    throw new Error("الإعدادات ناقصة، شغّل check.bat");
  }
  const { db } = initFirebase(cfg);
  const store = new FirestoreStore(db);
  const mh = new Muhtaseb(cfg.muhtaseb, log);
  const engine = new SyncEngine({ cfg, store, muhtaseb: mh, log });

  // Orders created before this moment are never sent (no back-filling).
  const status = (await store.getStatus()) || {};
  let startFrom = Date.parse(cfg.orders.startFrom || "") || Date.parse(status.startFrom || "");
  if (!Number.isFinite(startFrom)) {
    startFrom = Date.now();
    await store.setStatus({ startFrom: new Date(startFrom).toISOString() });
  }
  engine.startFrom = startFrom;
  log.info(`تُرسل فقط الطلبات المنشأة بعد ${new Date(startFrom).toLocaleString("ar-EG")}`);

  const ready = { orders: false, products: false, settings: false, syncs: false };
  let ordersDirty = true;
  const isReady = () => Object.values(ready).every(Boolean);

  const listen = (name, ref, onSnap) => {
    const sub = () => ref.onSnapshot(
      (snap) => { onSnap(snap); ready[name] = true; if (name !== "syncs") ordersDirty = true; },
      (err) => { log.error(`انقطع الاستماع لـ ${name}: ${err.message} — إعادة المحاولة بعد 30 ثانية`); setTimeout(sub, 30000); }
    );
    sub();
  };
  listen("orders", db.collection("orders"), (snap) => {
    engine.orders = new Map(snap.docs.map((d) => [d.id, { ...d.data(), id: d.data().id || d.id }]));
  });
  listen("products", db.collection("products"), (snap) => { engine.products = snap.docs.map((d) => ({ ...d.data(), id: d.data().id || d.id })); });
  listen("settings", db.collection("config").doc("main"), (snap) => { engine.settings = snap.exists ? snap.data() : {}; });
  listen("syncs", db.collection("muhtaseb_sync"), (snap) => {
    // Only load once; afterwards the engine is the writer and source of truth.
    if (!ready.syncs) engine.syncs = new Map(snap.docs.map((d) => [d.id, d.data()]));
  });

  const inventory = new InventoryPublisher({ cfg, db, muhtaseb: mh, log });
  let ordersBusy = false, stockBusy = false, inventoryBusy = false;
  // Separate from stock/orders: a failure here never touches them.
  const runInventory = async () => {
    if (inventoryBusy || cfg.inventory.enabled === false) return;
    inventoryBusy = true;
    try {
      const st = await inventory.run();
      log.info(`جرد المستودعات: ${st.map((s) => `${s.name} ${s.items}`).join("، ")}`);
    } catch (e) { log.warn(`جرد المستودعات: ${e.message}`); await inventory.reportError(e.message); }
    finally { inventoryBusy = false; }
  };
  const runOrders = async () => {
    if (ordersBusy || !isReady()) return;
    ordersBusy = true;
    try {
      ordersDirty = false;
      await engine.reconcileOrders();
      await engine.writeStock();
    } catch (e) { log.error(`مزامنة الطلبات: ${e.message}`); engine.lastError = e.message; }
    finally { ordersBusy = false; }
  };
  const runStock = async () => {
    if (stockBusy || !isReady()) return;
    stockBusy = true;
    try { await engine.syncStock(); }
    catch (e) { log.error(`قراءة المخزون: ${e.message}`); engine.lastError = e.message; engine.muhtasebOk = false; }
    finally { stockBusy = false; }
  };
  const beat = async () => {
    try { await store.setStatus({ ...engine.status(), version: VERSION, startFrom: new Date(startFrom).toISOString() }); }
    catch (e) { log.warn(`تعذّر تحديث حالة الجسر: ${e.message}`); }
  };

  setInterval(() => { if (ordersDirty) runOrders(); }, 2000);
  setInterval(runOrders, Math.max(5, cfg.orders.intervalSeconds) * 1000);
  setInterval(runStock, Math.max(15, cfg.stock.intervalSeconds) * 1000);
  setInterval(beat, 60000);
  setInterval(runInventory, Math.max(120, Number(cfg.inventory.intervalSeconds) || 600) * 1000);
  const first = setInterval(() => {
    if (!isReady()) return;
    clearInterval(first);
    log.info(`تم تحميل البيانات: ${engine.orders.size} طلب، ${engine.products.length} منتج`);
    runStock().then(beat).then(runInventory);
    runOrders();
  }, 1000);
}

process.on("unhandledRejection", (e) => log.error(`خطأ غير متوقع: ${e && e.stack ? e.stack : e}`));
process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
process.on("uncaughtException", (e) => { log.error(`خطأ قاتل: ${e && e.stack ? e.stack : e}`); process.exit(1); });

if (require.main === module) {
  const i = process.argv.indexOf("--test");
  const run = i >= 0 ? selfTest(process.argv[i + 1]) : main();
  run.catch((e) => { log.error(e.message); process.exit(1); });
}
