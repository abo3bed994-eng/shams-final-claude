import React, { useMemo, useState } from "react";
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Icon from "@/components/Icon";
import GoldHeader from "@/components/GoldHeader";
import { useColors } from "@/hooks/useColors";
import { useApp } from "@/context/AppContext";
import { useAdminGuard } from "@/hooks/useAdminGuard";
import { buildUnavailableColors, UnavailableColorEntry } from "@/lib/restockSummary";
import { useMuhtasebStock, colorStockInfo } from "@/lib/stock";

type Filter = "all" | "reserved";

export default function UnavailableColorsScreen() {
  const authorized = useAdminGuard("edit_products");
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { products, registeredCustomers, settings } = useApp();
  const muhtasebStock = useMuhtasebStock();
  const [filter, setFilter] = useState<Filter>("all");

  const all = useMemo(
    () =>
      authorized
        ? buildUnavailableColors(products, registeredCustomers, (prod, name) =>
            colorStockInfo(muhtasebStock, prod, settings, name).state.kind === "out"
          )
        : [],
    [authorized, products, registeredCustomers, muhtasebStock, settings]
  );
  const reservedCount = useMemo(() => all.filter((e) => e.waiting > 0).length, [all]);
  const data = useMemo(() => {
    const list = filter === "reserved" ? all.filter((e) => e.waiting > 0) : all;
    // Most-awaited first, then by product name.
    return [...list].sort((a, b) => b.waiting - a.waiting || a.productName.localeCompare(b.productName, "ar"));
  }, [all, filter]);

  const bottomPad = Platform.OS === "web" ? 34 : Math.max(insets.bottom, 16);

  const renderItem = ({ item }: { item: UnavailableColorEntry }) => (
    <Pressable
      onPress={() => router.push(`/product/${item.productId}` as any)}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.75 : 1 },
      ]}
    >
      <View style={[styles.swatch, { backgroundColor: item.hex, borderColor: colors.border }]} />
      <View style={{ flex: 1, flexShrink: 1 }}>
        <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: "Cairo_700Bold", fontSize: 14, textAlign: "right" }}>
          {item.colorName}
        </Text>
        <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontFamily: "Cairo_500Medium", fontSize: 12, textAlign: "right" }}>
          {item.productName}
        </Text>
      </View>
      {item.waiting > 0 ? (
        <View style={[styles.waiting, { backgroundColor: colors.gold + "18", borderColor: colors.gold + "44" }]}>
          <Icon name="bell" size={12} color={colors.gold} />
          <Text style={{ color: colors.gold, fontFamily: "Cairo_700Bold", fontSize: 11 }}>{item.waiting} بانتظاره</Text>
        </View>
      ) : null}
      <Icon name="chevron-left" size={18} color={colors.mutedForeground} />
    </Pressable>
  );

  const chip = (key: Filter, label: string) => {
    const active = filter === key;
    return (
      <Pressable
        onPress={() => setFilter(key)}
        style={[
          styles.chip,
          active
            ? { backgroundColor: colors.gold, borderColor: colors.gold }
            : { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={{ color: active ? colors.background : colors.foreground, fontFamily: "Cairo_600SemiBold", fontSize: 13 }}>
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <GoldHeader title="الألوان غير المتوفرة" subtitle={`${all.length} لون غير متوفر`} onBack={() => router.back()} />
      <View style={styles.filters}>
        {chip("all", `الكل (${all.length})`)}
        {chip("reserved", `عليها حجز (${reservedCount})`)}
      </View>
      <FlatList
        data={data}
        keyExtractor={(item) => `${item.productId}::${item.colorName}`}
        renderItem={renderItem}
        initialNumToRender={12}
        windowSize={7}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomPad + 16, gap: 8 }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Icon name="check-circle" size={36} color={colors.mutedForeground} />
            <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_500Medium", fontSize: 14, textAlign: "center" }}>
              {filter === "reserved" ? "لا توجد ألوان عليها حجز حالياً" : "كل الألوان متوفرة حالياً"}
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  filters: { flexDirection: "row-reverse", gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18, borderWidth: 1 },
  row: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
  },
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1 },
  waiting: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  empty: { alignItems: "center", justifyContent: "center", gap: 10, paddingTop: 80 },
});
