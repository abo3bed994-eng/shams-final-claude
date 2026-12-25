"use strict";
// Full warehouse inventory for the admin «المستودعات» screen (read-only).
// Every material of every warehouse, written in parts to
//   muhtaseb_inventory/_index          { updatedAt, storages: [{ id, name, items, parts }] }
//   muhtaseb_inventory/s{id}_{part}    { storageId, part, items: [{ c, n, q }] }
// Firestore rules: readable only by the admin / supervisors with
// «view_warehouses»; never by customers. It does NOT affect stock limits or
// orders: those still use muhtaseb_stock only.

const PART_SIZE = 800;
const round = (v) => Math.round(v * 1000) / 1000;

class InventoryPublisher {
  constructor({ cfg, db, muhtaseb, log, now = () => Date.now() }) {
    this.cfg = cfg;
    this.db = db;
    this.mh = muhtaseb;
    this.log = log;
    this.now = now;
    this.written = new Map(); // docId -> json
    this.parts = new Map(); // storageId -> parts written last time
    this.loaded = false;
  }

  col() { return this.db.collection("muhtaseb_inventory"); }

  configuredStorages() {
    const list = (this.cfg.inventory && this.cfg.inventory.storages) || [];
    return Array.isArray(list) ? list.map(Number).filter((x) => Number.isInteger(x) && x > 0) : [];
  }

  nameOf(id, fallback) {
    const names = (this.cfg.inventory && this.cfg.inventory.names) || {};
    const n = names[String(id)];
    if (typeof n === "string" && n.trim()) return n.trim();
    if (fallback) return fallback;
    return Number(id) === Number(this.cfg.muhtaseb.storageId) ? "الرئيسي" : `مستودع ${id}`;
  }

  // Configured list, else what Al-Muhtaseb reports, always with the sale warehouse.
  async storageIds() {
    const set = new Set(this.configuredStorages());
    if (!set.size) {
      try { for (const s of await this.mh.storageList()) set.add(s.id); }
      catch (e) { this.log.warn(`تعذّر جلب قائمة المستودعات: ${e.message}`); }
    }
    set.add(Number(this.cfg.muhtaseb.storageId));
    return [...set].sort((a, b) => a - b);
  }

  async loadPrevious() {
    if (this.loaded) return;
    try {
      const snap = await this.col().doc("_index").get();
      const st = snap.exists ? (snap.data().storages || []) : [];
      for (const s of st) this.parts.set(Number(s.id), Number(s.parts) || 0);
    } catch {}
    this.loaded = true;
  }

  async put(id, data) {
    const json = JSON.stringify(data);
    if (this.written.get(id) === json) return false;
    await this.col().doc(id).set(data);
    this.written.set(id, json);
    return true;
  }

  async run() {
    await this.loadPrevious();
    const ids = await this.storageIds();
    const { rows, storages: sums } = await this.mh.inventoryAll(ids);
    const sumById = new Map(sums.map((s) => [s.id, s]));
    const out = [];
    for (const id of ids) {
      const items = [];
      for (const r of rows) {
        const q = r.qty[String(id)];
        if (q == null || !Number.isFinite(q) || Math.abs(q) < 0.0005) continue;
        items.push({ c: r.code, n: r.name || "", q: round(q) });
      }
      items.sort((a, b) => String(a.n).localeCompare(String(b.n), "ar") || String(a.c).localeCompare(String(b.c)));
      const parts = Math.ceil(items.length / PART_SIZE);
      for (let p = 0; p < parts; p++) {
        await this.put(`s${id}_${p}`, { storageId: id, part: p, items: items.slice(p * PART_SIZE, (p + 1) * PART_SIZE) });
      }
      // Remove parts left from a bigger earlier list.
      const prev = this.parts.get(id) || 0;
      for (let p = parts; p < prev; p++) {
        try { await this.col().doc(`s${id}_${p}`).delete(); } catch {}
        this.written.delete(`s${id}_${p}`);
      }
      this.parts.set(id, parts);
      const sum = sumById.get(id);
      out.push({
        id,
        name: this.nameOf(id, sum && sum.name),
        items: items.length,
        total: round(items.reduce((a, x) => a + x.q, 0)),
        parts,
      });
    }
    // Index last: the app only reads parts listed here.
    await this.col().doc("_index").set({
      updatedAt: new Date(this.now()).toISOString(),
      saleStorageId: Number(this.cfg.muhtaseb.storageId),
      storages: out,
      error: null,
    });
    return out;
  }

  async reportError(message) {
    try {
      await this.col().doc("_index").set({ error: String(message).slice(0, 300), errorAt: new Date(this.now()).toISOString() }, { merge: true });
    } catch {}
  }
}

module.exports = { InventoryPublisher, PART_SIZE };
