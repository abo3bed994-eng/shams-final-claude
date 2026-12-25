import type { Product, User } from "@/context/AppContext";

export interface UnavailableColorEntry {
  productId: string;
  productName: string;
  colorName: string;
  hex: string;
  waiting: number;
}

/**
 * Every colour marked unavailable across all products, with how many
 * customers asked to be notified. Uses the same rules as the restock
 * notification (banned accounts and duplicate phones are skipped).
 */
export function buildUnavailableColors(
  products: Product[],
  customers: User[],
  // Optional: colours «المحتسب» makes unavailable (stock out / no code).
  isStockOut?: (product: Product, colorName: string) => boolean
): UnavailableColorEntry[] {
  const waitingByKey = new Map<string, Set<string>>();
  for (const c of customers) {
    if (!c?.phone || c.banned) continue;
    for (const key of c.restockAlerts ?? []) {
      let set = waitingByKey.get(key);
      if (!set) {
        set = new Set<string>();
        waitingByKey.set(key, set);
      }
      set.add(c.phone);
    }
  }
  const out: UnavailableColorEntry[] = [];
  for (const p of products) {
    for (const col of p.colors ?? []) {
      if (col.available !== false && !(isStockOut && isStockOut(p, col.name))) continue;
      out.push({
        productId: p.id,
        productName: p.name,
        colorName: col.name,
        hex: col.hex,
        waiting: waitingByKey.get(`${p.id}::${col.name}`)?.size ?? 0,
      });
    }
  }
  return out;
}
