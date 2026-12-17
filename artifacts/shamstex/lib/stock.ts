// Stock from «المحتسب», published by the shop-computer bridge into
// Firestore `muhtaseb_stock/{materialCode}` (material code = fabric code +
// colour code, e.g. 1354 + 002 = 1354002) and `muhtaseb_stock/_meta`.
//
// Safety rule: this only ever ADDS limits when it has fresh, trustworthy
// numbers. No bridge, a stale bridge (> 15 min since the last stock read),
// the bridge switched off, a code that is not set, or a material that
// Al-Muhtaseb does not know → no limit at all, the app behaves as before.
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
  stockKg: number;
  reservedKg: number;
  availableKg: number;
}

export interface StockSnapshot {
  active: boolean;
  byCode: Record<string, StockDoc>;
}

const EMPTY: StockSnapshot = { active: false, byCode: {} };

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
  if (active === current.active && rawDocs === current.byCode) return;
  current = active ? { active: true, byCode: rawDocs } : { active: false, byCode: rawDocs };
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

export function useMuhtasebStock(): StockSnapshot {
  const [snap, setSnap] = useState<StockSnapshot>(current);
  useEffect(() => {
    start();
    listeners.add(setSnap);
    setSnap(current);
    return () => { listeners.delete(setSnap); };
  }, []);
  return snap;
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

export function colorStockState(stock: StockSnapshot, code: string | null): ColorStockState {
  if (!stock.active || !code) return { kind: "none" };
  const d = stock.byCode[code];
  if (!d || !d.found) return { kind: "none" };
  const left = sellableOf(stock, code) ?? 0;
  if (left <= 0) return { kind: "out" };
  if (d.availableKg <= STOCK_LOW) return { kind: "low", left: Math.floor(left * 10) / 10 };
  return { kind: "none" };
}

export interface StockProblem { label: string; requested: number; allowed: number; unit: ProductUnit }

// Checks a whole list of items against stock. `giveBack` is what an order
// being edited already holds (it is counted in the reservations).
export function stockProblems(
  items: CartItem[],
  products: Product[],
  settings: AppSettings | undefined,
  stock: StockSnapshot,
  giveBack?: Map<string, CodeUse>
): StockProblem[] {
  if (!stock.active) return [];
  const problems: StockProblem[] = [];
  for (const use of usageByCode(items, products, settings).values()) {
    const allowed = sellableOf(stock, use.code, giveBack?.get(use.code)?.amount ?? 0);
    if (allowed == null) continue;
    if (use.amount > allowed + 0.001) {
      problems.push({ label: use.label, requested: use.amount, allowed: Math.floor(allowed * 10) / 10, unit: use.unit });
    }
  }
  return problems;
}

// Kilos an existing order already holds per code, only while the bridge still
// counts it as reserved (not delivered / shipped / cancelled).
const RESERVING: Order["status"][] = ["scheduled", "pending", "received", "preparing", "ready", "ready_to_ship"];
export function orderHold(order: Order | undefined, products: Product[], settings: AppSettings | undefined): Map<string, CodeUse> {
  if (!order || !RESERVING.includes(order.status)) return new Map();
  return usageByCode(order.items ?? [], products, settings);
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
