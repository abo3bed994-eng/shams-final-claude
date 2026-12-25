import AppTextInput from "@/components/AppTextInput";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Icon from "@/components/Icon";
import GoldHeader from "@/components/GoldHeader";
import { useColors } from "@/hooks/useColors";
import { useAdminGuard } from "@/hooks/useAdminGuard";
import { useApp } from "@/context/AppContext";
import { db, doc, getDoc, onSnapshot } from "@/lib/fb";

// «المستودعات»: read-only view of every warehouse in «المحتسب», written by the
// bridge to muhtaseb_inventory every ~10 minutes. Admin, or a supervisor
// granted «view_warehouses». Changes nothing anywhere.

interface StorageInfo {
  id: number;
  name: string;
  items: number;
  total?: number;
  parts: number;
}
interface InventoryIndex {
  updatedAt?: string;
  storages?: StorageInfo[];
  error?: string | null;
  errorAt?: string;
}
interface Item {
  c: string;
  n: string;
  q: number;
}

const fmt = (v: number) => {
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
};
const fmtTime = (iso?: string) => {
  if (!iso) return "—";
  const t = new Date(iso);
  return isNaN(t.getTime()) ? "—" : t.toLocaleString("ar-EG");
};
const isOld = (iso?: string) => {
  const t = iso ? Date.parse(iso) : NaN;
  return !Number.isFinite(t) || Date.now() - t > 30 * 60 * 1000;
};
const snapExists = (snap: any) => !!snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);

export default function WarehousesScreen() {
  const authorized = useAdminGuard("view_warehouses");
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useApp();
  const bottomPad = Platform.OS === "web" ? 34 : Math.max(insets.bottom, 16);

  // Admin, or a supervisor with the permission. Employees never.
  const allowed = authorized && (user?.role === "admin" || user?.role === "supervisor");
  useEffect(() => {
    if (user && authorized && !allowed) router.replace("/(tabs)");
  }, [user, authorized, allowed]);

  const [index, setIndex] = useState<InventoryIndex | null>(null);
  const [indexState, setIndexState] = useState<"loading" | "ready" | "error">("loading");
  const [selected, setSelected] = useState<StorageInfo | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [itemsState, setItemsState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!allowed) return;
    let unsub: (() => void) | undefined;
    try {
      unsub = onSnapshot(
        doc(db, "muhtaseb_inventory", "_index"),
        (snap: any) => {
          setIndex(snapExists(snap) ? (snap.data() as InventoryIndex) : null);
          setIndexState("ready");
        },
        () => setIndexState("error")
      );
    } catch {
      setIndexState("error");
    }
    return () => { if (unsub) unsub(); };
  }, [allowed]);

  // Load the parts of the opened warehouse (again when the bridge refreshes it).
  const selectedId = selected?.id;
  const selectedNow = useMemo(
    () => (selectedId == null ? null : (index?.storages ?? []).find((s) => s.id === selectedId) ?? null),
    [index, selectedId]
  );
  useEffect(() => {
    if (!selectedNow) return;
    let cancelled = false;
    setItemsState((s) => (s === "ready" ? s : "loading"));
    (async () => {
      try {
        const parts = await Promise.all(
          Array.from({ length: selectedNow.parts }, (_, p) => getDoc(doc(db, "muhtaseb_inventory", `s${selectedNow.id}_${p}`)))
        );
        if (cancelled) return;
        const all: Item[] = [];
        for (const snap of parts as any[]) {
          const data = snapExists(snap) ? snap.data() : null;
          for (const it of (data?.items ?? []) as Item[]) {
            if (it && typeof it.q === "number") all.push({ c: String(it.c ?? ""), n: String(it.n ?? ""), q: it.q });
          }
        }
        setItems(all);
        setItemsState("ready");
      } catch {
        if (!cancelled) setItemsState("error");
      }
    })();
    return () => { cancelled = true; };
  }, [selectedNow?.id, selectedNow?.parts, index?.updatedAt]);

  const q = search.trim().toLocaleLowerCase();
  const shown = useMemo(
    () => (q ? items.filter((i) => i.n.toLocaleLowerCase().includes(q) || i.c.includes(q)) : items),
    [items, q]
  );

  if (!allowed) return null;

  const openStorage = (s: StorageInfo) => {
    setItems([]);
    setSearch("");
    setItemsState("loading");
    setSelected(s);
  };
  const handleBack = () => {
    if (selected) {
      setSelected(null);
      setItems([]);
      setItemsState("idle");
      setSearch("");
      return;
    }
    router.back();
  };

  const storages = index?.storages ?? [];
  const stale = isOld(index?.updatedAt);

  const banner = (
    <View style={{ gap: 6, paddingHorizontal: 16, paddingTop: 12 }}>
      <Text style={[styles.note, { color: stale ? colors.destructive : colors.mutedForeground }]}>
        آخر تحديث من المحتسب: {fmtTime(index?.updatedAt)}
        {stale && index?.updatedAt ? " — قديم، تأكد أن الوسيط يعمل" : ""}
      </Text>
      {index?.error ? (
        <Text style={[styles.note, { color: colors.destructive }]}>
          آخر محاولة فشلت ({fmtTime(index.errorAt)}): {index.error}
        </Text>
      ) : null}
    </View>
  );

  if (!selected) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <GoldHeader title="المستودعات" subtitle="جرد المحتسب — للعرض فقط" onBack={handleBack} />
        {indexState === "loading" ? (
          <View style={styles.empty}><ActivityIndicator color={colors.gold} /></View>
        ) : indexState === "error" ? (
          <View style={styles.empty}>
            <Icon name="lock" size={34} color={colors.mutedForeground} />
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              تعذّر قراءة المستودعات. تأكد من الاتصال، ومن نشر قواعد Firestore الجديدة.
            </Text>
          </View>
        ) : !storages.length ? (
          <View style={styles.empty}>
            <Icon name="package" size={34} color={colors.mutedForeground} />
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
              لا يوجد جرد بعد. يظهر هنا بعد تحديث الوسيط وتشغيله على كمبيوتر المحل (خلال دقائق).
            </Text>
          </View>
        ) : (
          <FlatList
            data={storages}
            keyExtractor={(s) => String(s.id)}
            ListHeaderComponent={banner}
            contentContainerStyle={{ paddingBottom: bottomPad + 16, gap: 8 }}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => openStorage(item)}
                style={({ pressed }) => [
                  styles.row,
                  { marginHorizontal: 16, backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.75 : 1 },
                ]}
              >
                <View style={[styles.badge, { backgroundColor: colors.gold + "18", borderColor: colors.gold + "44" }]}>
                  <Text style={{ color: colors.gold, fontFamily: "Cairo_700Bold", fontSize: 13 }}>{item.id}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[styles.name, { color: colors.foreground }]}>{item.name}</Text>
                  <Text numberOfLines={1} style={[styles.sub, { color: colors.mutedForeground }]}>
                    {item.items} مادة فيها رصيد
                  </Text>
                </View>
                <Icon name="chevron-left" size={18} color={colors.mutedForeground} />
              </Pressable>
            )}
          />
        )}
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <GoldHeader
        title={selectedNow?.name ?? selected.name}
        subtitle={`مستودع ${selected.id} — ${itemsState === "ready" ? `${shown.length} مادة` : "جارٍ التحميل"}`}
        onBack={handleBack}
      />
      {banner}
      <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
        <AppTextInput
          style={[styles.search, { color: colors.foreground, backgroundColor: colors.input, borderColor: colors.border, fontFamily: "Cairo_500Medium" }]}
          value={search}
          onChangeText={setSearch}
          placeholder="ابحث باسم المادة أو الكود"
          placeholderTextColor={colors.mutedForeground}
          textAlign="right"
        />
      </View>
      {!selectedNow ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>هذا المستودع لم يعد في الجرد.</Text>
        </View>
      ) : itemsState === "loading" ? (
        <View style={styles.empty}><ActivityIndicator color={colors.gold} /></View>
      ) : itemsState === "error" ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>تعذّر تحميل محتوى المستودع. حاول مجدداً.</Text>
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(i, idx) => `${i.c}:${idx}`}
          initialNumToRender={20}
          windowSize={9}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomPad + 16, gap: 6 }}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                {q ? "لا توجد نتائج" : "لا توجد مواد فيها رصيد في هذا المستودع"}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={[styles.itemRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.qty, { color: item.q < 0 ? colors.destructive : colors.gold }]}>{fmt(item.q)}</Text>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={2} style={[styles.name, { color: colors.foreground, fontSize: 13 }]}>{item.n || "—"}</Text>
                <Text numberOfLines={1} style={[styles.sub, { color: colors.mutedForeground }]}>{item.c}</Text>
              </View>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  note: { fontFamily: "Cairo_500Medium", fontSize: 12, textAlign: "right" },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 14, borderWidth: 1 },
  badge: { minWidth: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  itemRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, borderWidth: 1 },
  name: { fontFamily: "Cairo_700Bold", fontSize: 14, textAlign: "right" },
  sub: { fontFamily: "Cairo_500Medium", fontSize: 11, textAlign: "right" },
  qty: { fontFamily: "Cairo_700Bold", fontSize: 15, minWidth: 64, textAlign: "left" },
  search: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: Platform.OS === "ios" ? 10 : 6, fontSize: 14 },
  empty: { alignItems: "center", justifyContent: "center", gap: 10, paddingTop: 60, paddingHorizontal: 24 },
  emptyText: { fontFamily: "Cairo_500Medium", fontSize: 14, textAlign: "center" },
});
