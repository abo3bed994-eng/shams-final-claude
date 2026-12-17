"use strict";
// Firestore persistence. The bridge only writes to its own collections:
//   muhtaseb_stock/{materialCode}   stock per material code (sale warehouse)
//   muhtaseb_sync/{orderId}         what was sent to Al-Muhtaseb per order
//   muhtaseb_status/bridge          heartbeat and problems, for the admin
// It never writes to orders, products or config.

class FirestoreStore {
  constructor(db) { this.db = db; }
  async setSync(id, data) { await this.db.collection("muhtaseb_sync").doc(id).set(clean(data)); }
  async setStockMeta(data) { await this.db.collection("muhtaseb_stock").doc("_meta").set(clean(data)); }
  async setStock(code, data) { await this.db.collection("muhtaseb_stock").doc(code).set(clean(data)); }
  async setStatus(data) { await this.db.collection("muhtaseb_status").doc("bridge").set(clean(data), { merge: true }); }
  async getStatus() { const s = await this.db.collection("muhtaseb_status").doc("bridge").get(); return s.exists ? s.data() : null; }
}

function clean(v) {
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === "object") {
    const out = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = clean(x);
    return out;
  }
  return v;
}

module.exports = { FirestoreStore };
