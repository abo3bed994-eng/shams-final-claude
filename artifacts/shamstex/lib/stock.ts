// Stock from «المحتسب», published by the shop-computer bridge into
// Firestore `muhtaseb_stock/{materialCode}` (material code = fabric code +
// colour code, e.g. 1354 + 002 = 1354002) and `muhtaseb_stock/_meta`.
//
// Safety rule: limits apply ONLY while the bridge is live (stock read less
// than 15 minutes ago and not switched off). No bridge / stale bridge → no
// limit at all, the app behaves as before.
//
// While live, a product that HAS a fabric code is governed by «المحتسب»:
//   - colour without a colour code, or a code «المحتسب» does not know
//     → «غير متوفر» (with «أبلغني»), so demand for test colours is visible;
//   - what is left after the 15 kg reserve is below the smallest amount a
//     customer can order (minimum weight or one bolt) → «غير متوفر»;
//   - otherwise orderable, «باقي X» from 40 kg or less.
// A product with NO fabric code stays on manual availability.
import { useEffect, useState } from "react";
import { db, collection, onSnapshot, type Unsubscribe } from "./fb";
import type { CartItem, Order, Product, AppSettings, ProductUnit } from "@/context/AppContext";

// The last 15 kg of a colour are never sold from the app.
export const STOCK_KEEP = 15;
// From 40 kg left (or less) the customer sees «باقي X كيلو فقط».
export const STOCK_LOW = 40;
const STALE_MS = 15 * 60 * 1000;

export interface StockDoc {
  code: string;
  found: boolean;
  muhtasebName?: string | null;
  stockKg: number;
  reservedKg: number;
  availableKg: number;
}

export interface StockSnapshot {
  active: boolean;
  byCode: Record<string, StockDoc>;
  // ISO time of the bridge's last stock read (staff details only).
  syncedAt?: string | null;
}

const EMPTY: StockSnapshot = { active: false, byCode: {}, syncedAt: null };

// ---------------------------------------------------------------- live data
let current: StockSnapshot = EMPTY;
let rawDocs: Record<string, StockDoc> = {};
let meta: { enabled?: boolean; lastStockSyncAt?: string } | null = null;
let unsub: Unsubscribe | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<(s: StockSnapshot) => void>();

function isFresh(): boolean {
  if (!meta || meta.enabled === false || !meta.lastStockSyncAt) return false;
  const t = Date.parse(meta.lastStockSyncAt);
  return Number.isFinite(t) && Date.now() - t < STALE_MS;
}

function publish() {
  const active = isFresh();
  const syncedAt = meta?.lastStockSyncAt ?? null;
  if (active === current.active && rawDocs === current.byCode && syncedAt === current.syncedAt) return;
  current = { active, byCode: rawDocs, syncedAt };
  listeners.forEach((l) => l(current));
}

function start() {
  if (unsub) return;
  try {
    unsub = onSnapshot(
      collection(db, "muhtaseb_stock"),
      (snap: any) => {
        const next: Record<string, StockDoc> = {};
        let m: typeof meta = null;
        snap.docs.forEach((d: any) => {
          const data = d.data() || {};
          if (d.id === "_meta") { m = data; return; }
          const n = (v: any) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
          next[d.id] = {
            code: d.id,
            found: data.found === true,
            muhtasebName: typeof data.muhtasebName === "string" ? data.muhtasebName : null,
            stockKg: n(data.stockKg),
            reservedKg: n(data.reservedKg),
            availableKg: n(data.availableKg),
          };
        });
        rawDocs = next;
        meta = m;
        publish();
      },
      () => {
        // No permission yet (rules not deployed) or offline: no limits.
        rawDocs = {};
        meta = null;
        publish();
      }
    );
  } catch {
    unsub = null;
  }
  // Re-check freshness every minute even when nothing changes.
  if (!timer) timer = setInterval(publish, 60 * 1000);
}

// `enabled = false` → no listener is started (e.g. a staff-only badge on a
// screen every customer opens) and the empty snapshot is returned.
export function useMuhtasebStock(enabled = true): StockSnapshot {
  const [snap, setSnap] = useState<StockSnapshot>(enabled ? current : EMPTY);
  useEffect(() => {
    if (!enabled) { setSnap(EMPTY); return; }
    start();
    listeners.add(setSnap);
    setSnap(current);
    return () => { listeners.delete(setSnap); };
  }, [enabled]);
  return enabled ? snap : EMPTY;
}

// ---------------------------------------------------------------- codes
const norm = (s: string | undefined) => String(s ?? "").trim().toLocaleLowerCase();

export function colorCode(settings: Pick<AppSettings, "globalColors"> | undefined, colorName: string): string {
  const c = (settings?.globalColors ?? []).find((g) => norm(g.name) === norm(colorName));
  return String(c?.code ?? "").trim();
}

export function productColorCode(product: Pick<Product, "muhtasebCode"> | undefined, settings: AppSettings | undefined, colorName: string): string | null {
  const f = String(product?.muhtasebCode ?? "").trim();
  const c = colorCode(settings, colorName);
  return f && c ? f + c : null;
}

export function companionColorCode(materialId: string, settings: AppSettings | undefined, colorName: string): string | null {
  const m = (settings?.companionMaterials ?? []).find((x) => x.id === materialId);
  const f = String(m?.muhtasebCode ?? "").trim();
  const c = colorCode(settings, colorName);
  return f && c ? f + c : null;
}

// ---------------------------------------------------------------- amounts
const perBolt = (unit?: ProductUnit) => (unit === "meter" ? 100 : 20);
const num = (v: any) => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);
const round = (v: number) => Math.round(v * 1000) / 1000;

function itemAmount(item: CartItem): number {
  if (item.stockStatus === "unavailable") return 0;
  if (item.stockStatus === "partial" && item.availableQuantity != null) return num(item.availableQuantity);
  if (item.orderType === "weight") return num(item.weight);
  if (item.actualWeight != null) return num(item.actualWeight);
  return num(item.quantity) * perBolt(item.unit);
}

function companionAmountOf(c: NonNullable<CartItem["companions"]>[number]): number {
  if (c.stockStatus === "unavailable") return 0;
  if (c.stockStatus === "partial" && c.availableQuantity != null) return num(c.availableQuantity);
  if (c.manualWeight && c.actualWeight != null) return num(c.actualWeight);
  if (c.orderType === "weight") return num(c.weight);
  if (c.actualWeight != null) return num(c.actualWeight);
  return num(c.quantity) * perBolt(c.unit);
}

export interface CodeUse { code: string; amount: number; label: string; unit: ProductUnit }

// Amount each material code takes for a list of items (same formulas as the
// bridge, so the app and Al-Muhtaseb count the same kilos).
export function usageByCode(items: CartItem[], products: Product[], settings: AppSettings | undefined): Map<string, CodeUse> {
  const out = new Map<string, CodeUse>();
  const add = (code: string | null, amount: number, label: string, unit: ProductUnit) => {
    if (!code || !(amount > 0)) return;
    const prev = out.get(code);
    out.set(code, { code, amount: round((prev?.amount ?? 0) + amount), label: prev?.label ?? label, unit: prev?.unit ?? unit });
  };
  for (const item of items) {
    const product = products.find((p) => p.id === item.productId);
    const unit = (item.unit ?? product?.unit ?? "kilo") as ProductUnit;
    add(productColorCode(product, settings, item.colorName), itemAmount(item), `${item.productName} — ${item.colorName}`, unit);
    for (const c of item.companions ?? []) {
      add(companionColorCode(c.materialId, settings, c.colorName), companionAmountOf(c), `${c.materialName} — ${c.colorName}`, (c.unit ?? "kilo") as ProductUnit);
    }
  }
  return out;
}

// What the app may still sell of a code, or null = no limit known.
export function sellableOf(stock: StockSnapshot, code: string | null, giveBack = 0): number | null {
  if (!stock.active || !code) return null;
  const d = stock.byCode[code];
  if (!d || !d.found) return null;
  return round(Math.max(0, d.availableKg + giveBack - STOCK_KEEP));
}

export type ColorStockState =
  | { kind: "none" }
  | { kind: "out" }
  | { kind: "low"; left: number };

// Smallest amount a customer can order of one colour: the minimum weight, or
// one bolt (20 kg / 100 m) when that is smaller. Same default as the order
// screens (minimumOrderQuantity ?? bolt).
export function minOrderOf(product: Pick<Product, "minimumOrderQuantity" | "unit"> | undefined): number {
  const bolt = perBolt(product?.unit);
  const m = Number(product?.minimumOrderQuantity ?? bolt);
  return Number.isFinite(m) && m > 0 ? Math.min(m, bolt) : bolt;
}

export type ColorStockReason = "no_color_code" | "not_in_muhtaseb" | "below_min" | "sold_out";

export interface ColorStockInfo {
  state: ColorStockState;
  // Product has a fabric code and the bridge is live.
  managed: boolean;
  fabricCode: string;
  colorCode: string;
  code: string | null;
  doc: StockDoc | null;
  sellable: number | null;
  minOrder: number;
  reason?: ColorStockReason;
}

export function colorStockInfo(
  stock: StockSnapshot,
  product: Pick<Product, "muhtasebCode" | "minimumOrderQuantity" | "unit"> | undefined,
  settings: AppSettings | undefined,
  colorName: string
): ColorStockInfo {
  const fabricCode = String(product?.muhtasebCode ?? "").trim();
  const cCode = colorCode(settings, colorName);
  const code = fabricCode && cCode ? fabricCode + cCode : null;
  const minOrder = minOrderOf(product);
  const base = { fabricCode, colorCode: cCode, code, minOrder, doc: null as StockDoc | null, sellable: null as number | null };
  if (!stock.active || !fabricCode) return { ...base, managed: false, state: { kind: "none" } };
  if (!code) return { ...base, managed: true, state: { kind: "out" }, reason: "no_color_code" };
  const d = stock.byCode[code] ?? null;
  if (!d || !d.found) return { ...base, doc: d, managed: true, state: { kind: "out" }, reason: "not_in_muhtaseb" };
  const left = round(Math.max(0, d.availableKg - STOCK_KEEP));
  const info = { ...base, doc: d, sellable: left, managed: true };
  if (left < minOrder) return { ...info, state: { kind: "out" }, reason: left <= 0 ? "sold_out" : "below_min" };
  if (d.availableKg <= STOCK_LOW) return { ...info, state: { kind: "low", left: Math.floor(left * 10) / 10 } };
  return { ...info, state: { kind: "none" } };
}

export interface StockProblem { label: string; requested: number; allowed: number; unit: ProductUnit }

// What an order being edited already holds: per material code (counted in
// the bridge reservations) and per product colour.
export interface StockHold {
  byCode: Map<string, CodeUse>;
  byColor: Map<string, number>;
}

const colorKeyOf = (productId: string, colorName: string) => `${productId}::${colorName}`;

function usageByColor(items: CartItem[]): Map<string, { productId: string; colorName: string; amount: number; label: string; unit: ProductUnit }> {
  const out = new Map<string, { productId: string; colorName: string; amount: number; label: string; unit: ProductUnit }>();
  for (const item of items) {
    const amount = itemAmount(item);
    if (!(amount > 0)) continue;
    const key = colorKeyOf(item.productId, item.colorName);
    const prev = out.get(key);
    out.set(key, {
      productId: item.productId,
      colorName: item.colorName,
      amount: round((prev?.amount ?? 0) + amount),
      label: prev?.label ?? `${item.productName} — ${item.colorName}`,
      unit: (prev?.unit ?? item.unit ?? "kilo") as ProductUnit,
    });
  }
  return out;
}

// Checks a whole list of items against stock. `hold` is what an order being
// edited already holds (it stays allowed, so an edit never loses it).
export function stockProblems(
  items: CartItem[],
  products: Product[],
  settings: AppSettings | undefined,
  stock: StockSnapshot,
  hold?: StockHold
): StockProblem[] {
  if (!stock.active) return [];
  const problems: StockProblem[] = [];

  // 1) Colours «المحتسب» cannot supply at all (no colour code / unknown code).
  for (const [key, use] of usageByColor(items)) {
    const product = products.find((p) => p.id === use.productId);
    const info = colorStockInfo(stock, product, settings, use.colorName);
    if (info.reason !== "no_color_code" && info.reason !== "not_in_muhtaseb") continue;
    const allowed = hold?.byColor.get(key) ?? 0;
    if (use.amount > allowed + 0.001) {
      problems.push({ label: use.label, requested: use.amount, allowed: Math.floor(allowed * 10) / 10, unit: use.unit });
    }
  }

  // 2) Known material codes: never more than what is left after the reserve,
  //    and nothing when that is below the smallest orderable amount.
  const minByCode = new Map<string, number>();
  for (const item of items) {
    const product = products.find((p) => p.id === item.productId);
    const code = productColorCode(product, settings, item.colorName);
    if (!code) continue;
    const m = minOrderOf(product);
    minByCode.set(code, Math.min(minByCode.get(code) ?? m, m));
  }
  for (const use of usageByCode(items, products, settings).values()) {
    const held = hold?.byCode.get(use.code)?.amount ?? 0;
    let allowed = sellableOf(stock, use.code, held);
    if (allowed == null) continue;
    const min = minByCode.get(use.code);
    if (min != null && held <= 0 && allowed < min) allowed = 0;
    if (use.amount > allowed + 0.001) {
      problems.push({ label: use.label, requested: use.amount, allowed: Math.floor(allowed * 10) / 10, unit: use.unit });
    }
  }
  return problems;
}

// What an existing order already holds, only while the bridge still counts it
// as reserved (not delivered / shipped / cancelled).
const RESERVING: Order["status"][] = ["scheduled", "pending", "received", "preparing", "ready", "ready_to_ship"];
export function orderHold(order: Order | undefined, products: Product[], settings: AppSettings | undefined): StockHold {
  if (!order || !RESERVING.includes(order.status)) return { byCode: new Map(), byColor: new Map() };
  const items = order.items ?? [];
  const byColor = new Map<string, number>();
  for (const [key, use] of usageByColor(items)) byColor.set(key, use.amount);
  return { byCode: usageByCode(items, products, settings), byColor };
}

export function stockProblemsText(problems: StockProblem[]): string {
  return problems
    .map((p) => {
      const u = p.unit === "meter" ? "متر" : "كيلو";
      return p.allowed > 0
        ? `${p.label}: المتوفر ${p.allowed} ${u} فقط (طلبت ${Math.round(p.requested * 10) / 10})`
        : `${p.label}: غير متوفر حالياً`;
    })
    .join("\n");
}
