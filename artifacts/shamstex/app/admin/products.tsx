import AppTextInput from "@/components/AppTextInput";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  InteractionManager,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import DraggableFlatList, {
  RenderItemParams,
  ScaleDecorator,
} from "react-native-draggable-flatlist";
import Icon from "@/components/Icon";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp, Product } from "@/context/AppContext";
import GoldHeader from "@/components/GoldHeader";
import GoldButton from "@/components/GoldButton";
import { useAdminGuard } from "@/hooks/useAdminGuard";

const UNIT_LABELS: Record<string, string> = {
  meter: "م",
  kilo: "كغ",
};

export default function AdminProductsScreen() {
  useAdminGuard("view_products");
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { products, setProducts, deleteProductOne, updateProductOne } = useApp();
  const [search, setSearch] = useState("");
  // Mount the heavy draggable list only after the navigation animation ends,
  // so the screen opens instantly instead of freezing on entry.
  const [listReady, setListReady] = useState(false);
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => setListReady(true));
    return () => task.cancel();
  }, []);

  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;
  const filteredProducts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return products;
    return products.filter((product) =>
      product.name.toLocaleLowerCase().includes(query)
      || product.category.toLocaleLowerCase().includes(query)
      || (product.subcategory ?? "").toLocaleLowerCase().includes(query)
    );
  }, [products, search]);

  const deleteProduct = useCallback((id: string, name: string) => {
    Alert.alert("حذف المنتج", `هل تريد حذف "${name}"؟`, [
      { text: "إلغاء", style: "cancel" },
      {
        text: "حذف",
        style: "destructive",
        onPress: async () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          await deleteProductOne(id);
        },
      },
    ]);
  }, [deleteProductOne]);

  // Uses the row's own product object, so the list rows don't have to be
  // rebuilt every time any product changes.
  const toggleStock = useCallback(async (target: Product) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await updateProductOne({ ...target, inStock: !target.inStock });
  }, [updateProductOne]);

  const renderItem = useCallback(
    ({ item: product, drag, isActive }: RenderItemParams<Product>) => {
      const isOutOfStock = !product.inStock;
      return (
        <ScaleDecorator>
          <View
            style={[
              styles.productCard,
              {
                backgroundColor: isActive
                  ? colors.surface
                  : isOutOfStock
                  ? "#C0392B0A"
                  : colors.card,
                borderColor: isOutOfStock
                  ? "#C0392B66"
                  : isActive
                  ? colors.gold + "66"
                  : colors.border,
                borderRadius: colors.radius,
                marginBottom: 12,
                shadowColor: isActive ? colors.gold : "transparent",
                shadowOpacity: isActive ? 0.3 : 0,
                shadowRadius: isActive ? 10 : 0,
                elevation: isActive ? 8 : 0,
              },
            ]}
          >
            <View style={styles.productHeader}>
              <View style={styles.productActions}>
                <Pressable
                  onPress={() => deleteProduct(product.id, product.name)}
                  style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Icon name="trash-2" size={16} color={colors.destructive} />
                </Pressable>
                <Pressable
                  onPress={() => router.push(`/admin/edit-product/${product.id}` as any)}
                  style={({ pressed }) => [styles.actionBtn, { backgroundColor: colors.gold + "22", borderRadius: 8, opacity: pressed ? 0.6 : 1 }]}
                >
                  <Icon name="edit-2" size={16} color={colors.gold} />
                </Pressable>
                <Pressable
                  onPress={() => router.push(`/product/${product.id}`)}
                  style={({ pressed }) => [styles.actionBtn, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Icon name="eye" size={16} color={colors.mutedForeground} />
                </Pressable>
              </View>

              <View style={styles.productInfo}>
                <View style={styles.nameRow}>
                  {isOutOfStock && (
                    <View style={styles.outOfStockBadge}>
                      <Text style={[styles.outOfStockBadgeText, { fontFamily: "Cairo_700Bold" }]}>
                        غير متوفر
                      </Text>
                    </View>
                  )}
                  <Text
                    style={[
                      styles.productName,
                      {
                        color: isOutOfStock ? "#C0392B" : colors.foreground,
                        fontFamily: "Cairo_700Bold",
                      },
                    ]}
                  >
                    {product.name}
                  </Text>
                </View>
                <View style={styles.productBadges}>
                  <View style={[styles.categoryBadge, { backgroundColor: colors.gold + "22" }]}>
                    <Text style={[styles.categoryText, { color: colors.gold, fontFamily: "Cairo_500Medium" }]}>
                      {product.category}
                      {product.subcategory ? ` / ${product.subcategory}` : ""}
                    </Text>
                  </View>
                  <View style={[styles.unitBadge, {
                    backgroundColor: product.unit === "kilo" ? "#2980B922" : "#27AE6022",
                    borderColor: product.unit === "kilo" ? "#2980B944" : "#27AE6044",
                  }]}>
                    <Text style={[styles.unitText, {
                      color: product.unit === "kilo" ? "#2980B9" : "#27AE60",
                      fontFamily: "Cairo_600SemiBold",
                    }]}>
                      {UNIT_LABELS[product.unit ?? "meter"]}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.rightSide}>
                <Pressable
                  onLongPress={drag}
                  delayLongPress={150}
                  style={[
                    styles.dragHandle,
                    {
                      backgroundColor: isActive ? colors.gold + "22" : colors.surface,
                      borderColor: isActive ? colors.gold + "55" : colors.border,
                    },
                  ]}
                >
                  <Icon
                    name="grip-vertical"
                    size={20}
                    color={isActive ? colors.gold : colors.mutedForeground}
                  />
                </Pressable>
              </View>
            </View>

            <View style={[styles.productDetails, { borderTopColor: colors.border }]}>
              <View style={styles.priceItem}>
                <Text style={[styles.priceValue, { color: colors.gold, fontFamily: "Cairo_700Bold" }]}>
                  {product.wholesalePrice} ج.م
                </Text>
                <Text style={[styles.priceLabel, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}>
                  سعر التاجر
                </Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <View style={styles.priceItem}>
                <Text style={[styles.priceValue, { color: colors.foreground, fontFamily: "Cairo_700Bold" }]}>
                  {product.retailPrice} ج.م
                </Text>
                <Text style={[styles.priceLabel, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}>
                  سعر الزبون
                </Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <View style={styles.priceItem}>
                <Text style={[styles.priceValue, { color: colors.foreground, fontFamily: "Cairo_700Bold" }]}>
                  {product.colors.length}
                </Text>
                <Text style={[styles.priceLabel, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}>
                  الألوان
                </Text>
              </View>
            </View>

            <Pressable
              onPress={() => toggleStock(product)}
              style={({ pressed }) => [
                styles.stockBtn,
                {
                  backgroundColor: product.inStock ? "#27AE6015" : "#C0392B22",
                  borderTopColor: colors.border,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Icon
                name={product.inStock ? "check-circle" : "x-circle"}
                size={14}
                color={product.inStock ? "#27AE60" : "#C0392B"}
              />
              <Text
                style={[
                  styles.stockText,
                  {
                    color: product.inStock ? "#27AE60" : "#C0392B",
                    fontFamily: "Cairo_700Bold",
                  },
                ]}
              >
                {product.inStock ? "متوفر — اضغط للتغيير" : "غير متوفر — اضغط للتغيير"}
              </Text>
            </Pressable>
          </View>
        </ScaleDecorator>
      );
    },
    [colors, deleteProduct, toggleStock]
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <GoldHeader
        title="إدارة المنتجات"
        subtitle={`${products.length} منتج — اسحب لإعادة الترتيب`}
        onBack={() => router.back()}
        rightElement={
          <Pressable
            onPress={() => router.push("/admin/add-product")}
            style={({ pressed }) => [
              styles.addBtn,
              { backgroundColor: colors.gold, borderRadius: 8, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Icon name="plus" size={18} color={colors.background} />
          </Pressable>
        }
      />

      {products.length > 0 && (
        <View style={[styles.searchRow, { backgroundColor: colors.background, borderBottomColor: colors.border }]}>
          <View style={[styles.searchBox, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: colors.radius }]}>
            <Icon name="search" size={17} color={colors.mutedForeground} />
            <AppTextInput
              value={search}
              onChangeText={setSearch}
              placeholder="ابحث عن خامة"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.searchInput, { color: colors.foreground, fontFamily: "Cairo_400Regular" }]}
              textAlign="right"
              returnKeyType="search"
            />
            {search.length > 0 && (
              <Pressable onPress={() => setSearch("")} hitSlop={8}>
                <Icon name="x" size={15} color={colors.mutedForeground} />
              </Pressable>
            )}
          </View>
        </View>
      )}

      {products.length === 0 ? (
        <View style={styles.empty}>
          <Icon name="layers" size={48} color={colors.mutedForeground} />
          <Text style={[styles.emptyText, { color: colors.mutedForeground, fontFamily: "Cairo_500Medium" }]}>
            لا توجد منتجات
          </Text>
          <GoldButton
            label="إضافة منتج"
            onPress={() => router.push("/admin/add-product")}
            variant="outline"
          />
        </View>
      ) : !listReady ? (
        <View style={styles.empty}>
          <ActivityIndicator color={colors.gold} />
        </View>
      ) : (
        <DraggableFlatList
          data={filteredProducts}
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={7}
          updateCellsBatchingPeriod={40}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          onDragEnd={({ data }) => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            if (!search.trim()) {
              setProducts(data);
              return;
            }
            const visibleIds = new Set(filteredProducts.map((item) => item.id));
            const matchingIndexes = products.reduce<number[]>((indexes, product, index) => {
              if (visibleIds.has(product.id)) indexes.push(index);
              return indexes;
            }, []);
            const nextProducts = [...products];
            matchingIndexes.forEach((index, itemIndex) => {
              nextProducts[index] = data[itemIndex];
            });
            setProducts(nextProducts);
          }}
          onDragBegin={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: bottomPad + 120 },
          ]}
          showsVerticalScrollIndicator={false}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16 },
  searchRow: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1 },
  searchBox: {
    flexDirection: "row-reverse",
    alignItems: "center",
    height: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  addBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  productCard: { borderWidth: 1, overflow: "hidden" },
  productHeader: {
    flexDirection: "row-reverse",
    alignItems: "center",
    padding: 12,
    gap: 10,
  },
  rightSide: { alignItems: "center" },
  dragHandle: {
    width: 36,
    height: 48,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  productInfo: { flex: 1, gap: 6, alignItems: "flex-end" },
  nameRow: { flexDirection: "row-reverse", alignItems: "center", gap: 6, flexWrap: "wrap" },
  productName: { fontSize: 14, textAlign: "right" },
  outOfStockBadge: {
    backgroundColor: "#C0392B",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  outOfStockBadgeText: { color: "#FFFFFF", fontSize: 10 },
  productBadges: { flexDirection: "row-reverse", gap: 6, flexWrap: "wrap" },
  categoryBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  categoryText: { fontSize: 11 },
  unitBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
  },
  unitText: { fontSize: 11 },
  productActions: {
    flexDirection: "row-reverse",
    gap: 4,
  },
  actionBtn: {
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  productDetails: {
    flexDirection: "row-reverse",
    borderTopWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  priceItem: { flex: 1, alignItems: "center", gap: 3 },
  priceValue: { fontSize: 15 },
  priceLabel: { fontSize: 10 },
  divider: { width: 1, height: 40 },
  stockBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    gap: 6,
    borderTopWidth: 1,
  },
  stockText: { fontSize: 12 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16 },
  emptyText: { fontSize: 16 },
});
