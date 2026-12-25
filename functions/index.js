"use strict";
// Server-side price check for orders (Shams Tex).
// Every time an order is created or its items / totals / payment change, this
// function re-checks each unit price against the product catalogue (or the price
// already locked for that order), recomputes the totals with the same formulas
// the app uses, and fixes anything that does not match. Corrections are written
// to `price_audit`. Correct orders are never touched.

// 1st-gen trigger on purpose: it works whatever region the Firestore database
// is in and needs no extra Eventarc permissions on the first deploy.
const functions = require("firebase-functions/v1");
const { logger } = require("firebase-functions");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const P = require("./pricing");

initializeApp();
const db = getFirestore();

// Orders older than this with no lock yet are pre-existing ("legacy") orders:
// their current prices are kept as the trusted snapshot.
const LEGACY_AGE_MS = 10 * 60 * 1000;

function phoneCandidates(order) {
  const p = String(order.userPhone ?? "").trim();
  if (!p) return [];
  const out = [p];
  if (!p.startsWith("+")) out.push("+2" + p, "+20" + p);
  return [...new Set(out)];
}

async function pricingMode(order) {
  for (const id of phoneCandidates(order)) {
    const snap = await db.collection("customers").doc(id).get();
    if (snap.exists) {
      const role = snap.get("role");
      if (role === "merchant") return "wholesale";
      if (role === "customer") return "retail";
      return null; // staff never place orders; don't guess
    }
  }
  return null;
}

exports.verifyOrderPrices = functions
  .runWith({ maxInstances: 10, failurePolicy: false })
  .firestore.document("orders/{orderId}")
  .onWrite(async (change, context) => {
    const before = change.before?.exists ? change.before.data() : null;
    const afterSnap = change.after;
    if (!afterSnap?.exists) return; // deleted
    const after = afterSnap.data();
    if (!P.relevantChanged(before, after)) return;

    const orderId = context.params.orderId;
    const orderRef = afterSnap.ref;
    const lockRef = db.collection("orderPriceLocks").doc(orderId);

    // Read-only lookups outside the transaction.
    const productIds = new Set();
    const materialIds = new Set();
    for (const f of ["items", "initialItems", "pendingStaffItems", "pendingStaffOriginalItems"]) {
      for (const it of Array.isArray(after[f]) ? after[f] : []) {
        if (it?.productId) productIds.add(String(it.productId));
        for (const c of it?.companions ?? []) if (c?.materialId) materialIds.add(String(c.materialId));
      }
    }
    const [mode, configSnap, productSnaps] = await Promise.all([
      pricingMode(after),
      db.collection("config").doc("main").get(),
      productIds.size
        ? db.getAll(...[...productIds].map((id) => db.collection("products").doc(id)))
        : Promise.resolve([]),
    ]);
    const products = new Map();
    for (const s of productSnaps) if (s.exists) products.set(s.id, s.data());
    const config = configSnap.exists ? configSnap.data() : {};
    const materials = new Map();
    for (const m of config.companionMaterials ?? []) if (m?.id && materialIds.has(String(m.id))) materials.set(String(m.id), m);
    const pct = typeof config.payment?.ewalletFeePercent === "number" ? config.payment.ewalletFeePercent : 1;

    try {
      await db.runTransaction(async (tx) => {
        const [fresh, lockSnap] = await Promise.all([tx.get(orderRef), tx.get(lockRef)]);
        if (!fresh.exists) return;
        // A newer write exists: its own trigger run will handle it.
        if (!fresh.updateTime.isEqual(afterSnap.updateTime)) return;

        let lockEntries = lockSnap.exists ? lockSnap.get("entries") ?? [] : [];
        if (!lockSnap.exists && before) {
          const ageMs = Date.now() - fresh.createTime.toMillis();
          if (ageMs > LEGACY_AGE_MS) lockEntries = P.entriesFromOrder(before);
        }

        const result = P.reviewOrder(after, {
          mode,
          products,
          materials,
          lockEntries,
          ewalletPct: pct,
          isCreate: !before,
        });

        const patchKeys = Object.keys(result.patch);
        if (patchKeys.length) tx.update(orderRef, result.patch);

        const lockChanged =
          !lockSnap.exists || JSON.stringify(result.lockEntries) !== JSON.stringify(lockEntries);
        if (lockChanged) {
          tx.set(lockRef, { entries: result.lockEntries, updatedAt: FieldValue.serverTimestamp() });
        }

        if (patchKeys.length || result.unverified.length) {
          tx.create(db.collection("price_audit").doc(), {
            orderId,
            userPhone: after.userPhone ?? null,
            mode,
            event: before ? "update" : "create",
            corrected: patchKeys,
            changes: result.changes,
            unverified: result.unverified,
            totalsBefore: {
              total: after.total ?? null,
              paymentFee: after.paymentFee ?? null,
              totalWithFee: after.totalWithFee ?? null,
            },
            totalsAfter: {
              total: result.patch.total ?? after.total ?? null,
              paymentFee: result.patch.paymentFee ?? after.paymentFee ?? null,
              totalWithFee: result.patch.totalWithFee ?? after.totalWithFee ?? null,
            },
            at: FieldValue.serverTimestamp(),
          });
        }
        if (patchKeys.length) logger.warn("order price corrected", { orderId, fields: patchKeys, changes: result.changes });
      });
    } catch (err) {
      logger.error("price check failed", { orderId, error: String(err?.message ?? err) });
    }
  });

// ---------------------------------------------------------------------------
// «أبلغني عند التوفر»: notifies waiting customers when a colour becomes
// orderable again, whether the staff reopened it by hand or Al-Muhtaseb stock
// came back above the 15 kg reserve. Each customer's alert is removed in a
// transaction before anything is sent, so nobody gets the same alert twice
// even when both triggers fire together.
const R = require("./restock");

async function sendExpoPush(token, title, body, data) {
  if (!token || !(token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken["))) return;
  try {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        to: token, title, body, sound: "notification.wav", priority: "high",
        channelId: "messages_v5", data: data ?? {},
      }),
    });
    if (!res.ok) logger.warn("restock push failed", { status: res.status });
  } catch (err) {
    logger.warn("restock push error", { error: String(err?.message ?? err) });
  }
}

async function pushTokenFor(phone, e164) {
  for (const id of [...new Set([e164, phone].filter(Boolean))]) {
    const s = await db.collection("pushTokens").doc(String(id)).get();
    const t = s.exists ? s.get("expoPushToken") : null;
    if (t) return t;
  }
  return null;
}

async function notifyWaiting(product, colorName) {
  const key = R.restockKey(product.id, colorName);
  const snap = await db.collection("customers").where("restockAlerts", "array-contains", key).get();
  if (snap.empty) return 0;
  const { title, body } = R.message(product.name ?? "", colorName);
  const stamp = Date.now();
  const sentTo = new Set();
  let i = 0;
  for (const doc of snap.docs) {
    try {
      // Claim: remove the alert first; only the run that removes it sends.
      const claimed = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(doc.ref);
        if (!fresh.exists) return null;
        const list = fresh.get("restockAlerts") ?? [];
        if (!Array.isArray(list) || !list.includes(key)) return null;
        tx.update(doc.ref, { restockAlerts: FieldValue.arrayRemove(key) });
        return fresh.data();
      });
      if (!claimed || !claimed.phone || claimed.banned) continue;
      const canon = R.canonicalPhone(claimed.phone) || claimed.phone;
      if (sentTo.has(canon)) continue; // duplicate account for the same phone
      sentTo.add(canon);
      const phone = R.migrateLocalToE164(claimed.phone);
      const id = `restock_${product.id}_${stamp}_${i++}`;
      await db.collection("notifications").doc(id).set({
        id, title, body,
        createdAt: new Date().toISOString(),
        read: false,
        targetUserId: claimed.id ?? doc.id,
        targetUserPhone: phone,
        sourceUserId: "system",
      });
      await sendExpoPush(await pushTokenFor(claimed.phone, phone), title, body, { type: "restock", productId: product.id });
    } catch (err) {
      logger.error("restock notify failed", { key, customer: doc.id, error: String(err?.message ?? err) });
    }
  }
  if (sentTo.size) logger.info("restock notified", { key, count: sentTo.size });
  return sentTo.size;
}

async function stockContext() {
  const [configSnap, metaSnap] = await Promise.all([
    db.collection("config").doc("main").get(),
    db.collection("muhtaseb_stock").doc("_meta").get(),
  ]);
  return { config: configSnap.exists ? configSnap.data() : {}, meta: metaSnap.exists ? metaSnap.data() : null };
}

// Staff switched a colour (or the whole product) back on by hand.
exports.restockOnProductChange = functions
  .runWith({ maxInstances: 5, failurePolicy: false })
  .firestore.document("products/{productId}")
  .onUpdate(async (change, context) => {
    const before = change.before.data();
    const after = { ...change.after.data(), id: change.after.data().id ?? context.params.productId };
    const reopened = R.reopenedColors(before, after);
    if (!reopened.length) return;
    try {
      const { config, meta } = await stockContext();
      for (const colorName of reopened) {
        const code = R.productColorCode(after, config, colorName);
        const stockDoc = code ? (await db.collection("muhtaseb_stock").doc(code).get()).data() ?? null : null;
        // Still sold out in Al-Muhtaseb: the stock trigger sends when it is back.
        if (!R.stockAllows(after, config, colorName, meta, stockDoc, Date.now())) continue;
        await notifyWaiting(after, colorName);
      }
    } catch (err) {
      logger.error("restock (product) failed", { productId: context.params.productId, error: String(err?.message ?? err) });
    }
  });

// Al-Muhtaseb stock for a material code came back above the reserve.
exports.restockOnStockChange = functions
  .runWith({ maxInstances: 5, failurePolicy: false })
  .firestore.document("muhtaseb_stock/{code}")
  .onWrite(async (change, context) => {
    const code = context.params.code;
    if (code === "_meta") return;
    const before = change.before?.exists ? change.before.data() : null;
    const after = change.after?.exists ? change.after.data() : null;
    // Cheap pre-check; the per-product minimum is checked below.
    // (a minimum is never above one bolt = 100), so most bridge rewrites stop here.
    if (!before || !after || after.found !== true || R.sellable(after) <= 0) return;
    if (before.found === true && (R.sellable(before) >= 100 || R.sellable(after) <= R.sellable(before))) return;
    try {
      const [{ config, meta }, productsSnap] = await Promise.all([stockContext(), db.collection("products").get()]);
      const products = productsSnap.docs.map((d) => ({ ...d.data(), id: d.get("id") ?? d.id }));
      for (const { product, colorName } of R.colorsForCode(products, config, code)) {
        if (!R.manualOrderable(product, colorName)) continue; // still off by hand
        if (!R.stockReopened(before, after, R.minOrderOf(product))) continue;
        if (!R.stockAllows(product, config, colorName, meta, after, Date.now())) continue;
        await notifyWaiting(product, colorName);
      }
    } catch (err) {
      logger.error("restock (stock) failed", { code, error: String(err?.message ?? err) });
    }
  });
