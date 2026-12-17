"use strict";
// The sync engine. Works on in-memory snapshots of Firestore (orders,
// products, settings, sync records) and a store that persists results, so it
// can be tested without Firebase or a real Al-Muhtaseb.

const M = require("./mapping");
const { MuhtasebError, findGuid } = require("./muhtaseb");

const COMPLETED = ["delivered", "shipped"];

function createdMs(order) {
  const t = Date.parse(order && order.createdAt);
  return Number.isFinite(t) ? t : 0;
}

class SyncEngine {
  constructor({ cfg, store, muhtaseb, log, now = () => Date.now() }) {
    this.cfg = cfg;
    this.store = store;
    this.mh = muhtaseb;
    this.log = log;
    this.now = now;
    this.orders = new Map();
    this.products = null;
    this.settings = null;
    this.syncs = new Map();
    this.stockCache = new Map(); // code -> { stockKg, found, name, label }
    this.writtenStock = new Map(); // code -> fingerprint last written
    this.startFrom = 0;
    this.lastStockAt = 0;
    this.lastError = null;
    this.muhtasebOk = null;
    this.busy = false;
  }

  get sendStatuses() { return this.cfg.orders.sendStatuses; }
  get reserveStatuses() { return this.cfg.stock.reserveStatuses; }

  catalog() {
    if (!this.products || !this.settings) return null;
    return M.buildCatalog(this.products, this.settings);
  }

  async saveSync(id, patch) {
    const next = { ...(this.syncs.get(id) || {}), ...patch, orderId: id, updatedAt: new Date(this.now()).toISOString() };
    this.syncs.set(id, next);
    await this.store.setSync(id, next);
    return next;
  }

  backoff(sync) {
    const attempts = (sync.attempts || 0) + 1;
    const delay = Math.min(20000 * 2 ** (attempts - 1), 10 * 60 * 1000);
    return { attempts, nextTryAt: this.now() + delay };
  }

  // ---------------- orders ----------------
  async reconcileOrders() {
    const catalog = this.catalog();
    if (!catalog) return;
    const ids = new Set([...this.orders.keys(), ...this.syncs.keys()]);
    for (const id of ids) {
      const order = this.orders.get(id);
      const sync = this.syncs.get(id) || {};
      if (sync.nextTryAt && sync.nextTryAt > this.now()) continue;
      try {
        await this.reconcileOne(id, order, sync, catalog);
      } catch (e) {
        const msg = e && e.message ? e.message : String(e);
        this.log.error(`طلب ${id}: ${msg}`);
        this.lastError = msg;
        if (!(e instanceof MuhtasebError) || e.status == null) this.muhtasebOk = false;
        const patch = { error: msg, ...this.backoff(sync) };
        // A definite rejection of a create means nothing was created.
        if (sync.state === "posting" && e instanceof MuhtasebError && e.status >= 400 && e.status < 500) patch.state = "error";
        await this.saveSync(id, patch).catch(() => {});
      }
    }
  }

  async reconcileOne(id, order, sync, catalog) {
    const gone = !order || order.status === "cancelled";
    if (gone) {
      if (sync.guid && sync.state !== "deleted" && sync.state !== "kept") {
        if (!order && COMPLETED.includes(sync.lastStatus)) {
          await this.saveSync(id, { state: "kept", note: "الطلب حُذف من التطبيق بعد التسليم، بقي في المحتسب" });
          return;
        }
        await this.remove(id, sync, order ? "ألغي الطلب" : "حُذف الطلب من التطبيق");
      }
      return;
    }
    const known = !!sync.guid && sync.state !== "deleted";
    const eligible = this.sendStatuses.includes(order.status) && (known || createdMs(order) >= this.startFrom);
    if (!eligible) {
      if (known && sync.lastStatus !== order.status) await this.saveSync(id, { lastStatus: order.status });
      return;
    }
    const { lines, missing } = M.orderLines(order, catalog);
    if (missing.length) {
      const error = missing.join(" | ");
      if (sync.error !== error || sync.state !== (known ? "sent_error" : "error")) {
        this.log.warn(`طلب ${id} لم يُرسل: ${error}`);
        await this.saveSync(id, { state: known ? "sent_error" : "error", error, lastStatus: order.status });
      }
      return;
    }
    if (!lines.length) {
      if (known) await this.remove(id, sync, "لم يبق في الطلب أصناف متوفرة");
      return;
    }
    const hash = M.linesHash(order, lines);
    if (!known) {
      await this.create(id, order, lines, hash, sync);
    } else if (sync.hash !== hash) {
      await this.update(id, order, lines, hash, sync);
    } else if (sync.lastStatus !== order.status || sync.state !== "sent") {
      await this.saveSync(id, { lastStatus: order.status, state: "sent", error: null, attempts: 0, nextTryAt: null });
    }
  }

  async create(id, order, lines, hash, sync) {
    if (sync.state === "needs_check") return;
    const mark = M.ORDER_MARK(id);
    if (sync.state === "posting" && !this.cfg.dryRun) {
      // We may have created it before a crash / timeout: look first.
      const found = await this.mh.findOrderByMark(mark, sync.postingAt || order.createdAt);
      if (found) {
        this.log.info(`طلب ${id}: وُجد في المحتسب بعد انقطاع، تم ربطه`);
        await this.saveSync(id, { state: "sent", guid: found, hash: null, error: null, attempts: 0, nextTryAt: null });
        return;
      }
    }
    const body = M.buildOrderBody(order, lines, this.cfg, null);
    if (this.cfg.dryRun) {
      if (sync.state !== "dry_run" || sync.hash !== hash) {
        this.log.info(`[تجربة] كان سيُرسل الطلب ${id}: ${JSON.stringify(body)}`);
        await this.saveSync(id, { state: "dry_run", hash, lastStatus: order.status, error: null });
      }
      return;
    }
    await this.saveSync(id, { state: "posting", postingAt: new Date(this.now()).toISOString(), lastStatus: order.status });
    const res = await this.mh.createOrder(body);
    this.muhtasebOk = true;
    let guid = findGuid(res);
    if (!guid) guid = await this.mh.findOrderByMark(mark, order.createdAt).catch(() => null);
    if (!guid) {
      this.log.error(`طلب ${id}: أُرسل لكن المحتسب لم يرجع رقم الطلبية. يحتاج تحقق يدوي. الرد: ${JSON.stringify(res).slice(0, 300)}`);
      await this.saveSync(id, { state: "needs_check", error: "أُرسل لكن لم يرجع رقم الطلبية — تحقق يدوياً في المحتسب" });
      return;
    }
    this.log.info(`طلب ${id}: أُرسل للمحتسب (${guid})`);
    await this.saveSync(id, { state: "sent", guid, hash, sentAt: new Date(this.now()).toISOString(), error: null, attempts: 0, nextTryAt: null, lastStatus: order.status });
  }

  async update(id, order, lines, hash, sync) {
    const body = M.buildOrderBody(order, lines, this.cfg, sync.guid);
    if (this.cfg.dryRun) {
      this.log.info(`[تجربة] كان سيُعدّل الطلب ${id}: ${JSON.stringify(body)}`);
      await this.saveSync(id, { hash, lastStatus: order.status });
      return;
    }
    await this.mh.updateOrder(body);
    this.muhtasebOk = true;
    this.log.info(`طلب ${id}: عُدّل في المحتسب`);
    await this.saveSync(id, { state: "sent", hash, error: null, attempts: 0, nextTryAt: null, lastStatus: order.status, editedAt: new Date(this.now()).toISOString() });
  }

  async remove(id, sync, reason) {
    if (this.cfg.dryRun) {
      this.log.info(`[تجربة] كان سيُحذف الطلب ${id} من المحتسب (${reason})`);
      await this.saveSync(id, { state: "deleted", note: reason });
      return;
    }
    await this.mh.deleteOrder(sync.guid);
    this.muhtasebOk = true;
    this.log.info(`طلب ${id}: حُذف من المحتسب (${reason})`);
    await this.saveSync(id, { state: "deleted", guid: null, deletedGuid: sync.guid, hash: null, note: reason, error: null, attempts: 0, nextTryAt: null });
  }

  // ---------------- stock ----------------
  reserved(catalog) {
    const orders = [...this.orders.values()];
    return M.reservedByCode(orders, catalog, this.reserveStatuses);
  }

  async syncStock() {
    const catalog = this.catalog();
    if (!catalog) return;
    const codes = M.sellableCodes(this.products, this.settings, catalog);
    if (this.cfg.stock.query === "bulk") {
      const all = await this.mh.stockAll();
      for (const [code, label] of codes) {
        const row = all.get(String(Number(code))) || all.get(code);
        this.stockCache.set(code, { found: !!row, stockKg: row ? row.qty : 0, name: row ? row.name : null, label });
      }
    } else {
      const list = [...codes.entries()];
      const workers = Math.max(1, Math.min(Number(this.cfg.stock.concurrency) || 3, 8));
      let i = 0;
      const run = async () => {
        while (i < list.length) {
          const [code, label] = list[i++];
          const s = await this.mh.stockOf(code);
          this.stockCache.set(code, { found: s.found, stockKg: s.qty, name: s.name, label });
        }
      };
      await Promise.all(Array.from({ length: workers }, run));
    }
    this.muhtasebOk = true;
    this.lastStockAt = this.now();
    await this.writeStock(catalog);
    // The app only trusts stock while this marker is fresh (< 15 minutes), so
    // a stopped bridge or a stopped Al-Muhtaseb never blocks customers.
    if (this.store.setStockMeta) {
      await this.store.setStockMeta({
        enabled: this.cfg.stock.showInApp !== false,
        lastStockSyncAt: new Date(this.lastStockAt).toISOString(),
      });
    }
  }

  // Writes stock docs whose numbers changed. Also called after order changes
  // so reservations update without waiting for the next stock read.
  async writeStock(catalog = this.catalog()) {
    if (!catalog) return;
    const reserved = this.reserved(catalog);
    const round = (v) => Math.round(v * 1000) / 1000;
    for (const [code, s] of this.stockCache) {
      const reservedKg = round(reserved.get(code) || 0);
      const availableKg = round(Math.max(0, s.stockKg - reservedKg));
      const fp = `${s.found}|${s.stockKg}|${reservedKg}`;
      if (this.writtenStock.get(code) === fp) continue;
      await this.store.setStock(code, {
        code,
        label: s.label,
        muhtasebName: s.name,
        found: s.found,
        stockKg: round(s.stockKg),
        reservedKg,
        availableKg,
        updatedAt: new Date(this.now()).toISOString(),
      });
      this.writtenStock.set(code, fp);
    }
  }

  status() {
    const states = {};
    const problems = [];
    for (const s of this.syncs.values()) {
      states[s.state] = (states[s.state] || 0) + 1;
      if (["error", "sent_error", "needs_check"].includes(s.state) || (s.error && s.attempts)) {
        problems.push({ orderId: s.orderId, state: s.state, error: s.error || null });
      }
    }
    return {
      lastSeen: new Date(this.now()).toISOString(),
      lastStockSyncAt: this.lastStockAt ? new Date(this.lastStockAt).toISOString() : null,
      muhtasebOk: this.muhtasebOk,
      dryRun: !!this.cfg.dryRun,
      lastError: this.lastError,
      orders: states,
      problems: problems.slice(0, 30),
      stockCodes: this.stockCache.size,
      missingInMuhtaseb: [...this.stockCache.entries()].filter(([, s]) => !s.found).map(([c, s]) => `${c} (${s.label})`).slice(0, 50),
    };
  }
}

module.exports = { SyncEngine };
