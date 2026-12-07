import AppTextInput from "@/components/AppTextInput";
import React, { useMemo, useRef, useState } from "react";
import {
  Alert,
  Animated,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router } from "expo-router";
import Icon from "@/components/Icon";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp, Order, OrderStatus, ReturnRequest } from "@/context/AppContext";
import { useCartPulse } from "@/hooks/useCartPulse";
import { useTranslation } from "@/lib/i18n";
import OrderCard from "@/components/OrderCard";

type FilterType = "all" | "scheduled" | "pending" | "received" | "preparing" | "ready" | "ready_to_ship" | "ready_combined" | "shipped" | "delivered" | "cancelled" | "returns";


export default function OrdersScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, orders, updateOrderStatus, deleteOrder, cancelOrder, cart, returnRequests, updateReturnStatus, deleteReturnRequest, editingOrderId, settings } = useApp();
  const cartCount = cart.length;
  const cartPulse = useCartPulse(cartCount);
  const { t, isRTL } = useTranslation();
  const [filter, setFilter] = useState<FilterType>("all");
  // Admin branch filter: "all", a branch id, or "shipping".
  const [branchFilter, setBranchFilter] = useState<string>("all");
  // Boxes read right-to-left: when they overflow, start the strip at its right end.
  const branchScrollRef = useRef<ScrollView>(null);
  const branchScrollAligned = useRef(false);
  const [search, setSearch] = useState("");

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const isStaff = user?.role === "admin" || user?.role === "employee" || user?.role === "supervisor";
  const canEditStatus = user?.role === "admin" || (isStaff && (user?.permissions ?? []).includes("edit_orders"));
  const canDeleteOrders = user?.role === "admin" || (isStaff && (user?.permissions ?? []).includes("delete_orders"));

  const myOrders = useMemo(() => {
    if (!isStaff) return orders.filter((o) => o.userId === user?.id);
    if (user?.role === "admin") return orders;
    if (user?.role === "supervisor") {
      if (user.supervisorScope === "branch") {
        return orders.filter((o) => {
          if (o.fulfillmentType === "shipping") return !!user.canHandleShipping;
          return !!user.branchId && o.branchId === user.branchId;
        });
      }
      return orders;
    }
    if (user?.role === "employee") {
      return orders.filter((o) => {
        if (o.fulfillmentType === "shipping") return !!user.canHandleShipping;
        return !!user.branchId && o.branchId === user.branchId;
      });
    }
    return orders;
  }, [isStaff, orders, user]);
  const myReturns = useMemo(() => {
    if (!isStaff) return returnRequests.filter((r) => r.userId === user?.id);
    if (user?.role === "admin") return returnRequests;
    if (user?.role === "supervisor") {
      if (user.supervisorScope === "branch") {
        return returnRequests.filter((r) => {
          const ord = orders.find((o) => o.id === r.orderId);
          if (!ord) return false;
          if (ord.fulfillmentType === "shipping") return !!user.canHandleShipping;
          return !!user.branchId && ord.branchId === user.branchId;
        });
      }
      return returnRequests;
    }
    if (user?.role === "employee") {
      return returnRequests.filter((r) => {
        const ord = orders.find((o) => o.id === r.orderId);
        if (!ord) return false;
        if (ord.fulfillmentType === "shipping") return !!user.canHandleShipping;
        return !!user.branchId && ord.branchId === user.branchId;
      });
    }
    return returnRequests;
  }, [isStaff, returnRequests, user, orders]);

  const branchesList = settings?.branches ?? [];

  // Current branch name by id (falls back to the name saved on the order).
  const branchNameById = useMemo(() => {
    const map: Record<string, string> = {};
    branchesList.forEach((b) => { if (b?.id) map[b.id] = b.name; });
    return map;
  }, [branchesList]);

  const branchLabelFor = (order: Order): string | undefined => {
    if (order.fulfillmentType === "shipping") return "شحن";
    if (order.fulfillmentType === "branch") {
      return (order.branchId && branchNameById[order.branchId]) || order.branchName || undefined;
    }
    return undefined;
  };

  // Admin boxes: All, then each branch, then shipping — counts include every status.
  const branchBoxes = useMemo(() => {
    const counts: Record<string, number> = {};
    let shipping = 0;
    myOrders.forEach((o) => {
      if (o.fulfillmentType === "shipping") shipping += 1;
      else if (o.fulfillmentType === "branch" && o.branchId) counts[o.branchId] = (counts[o.branchId] ?? 0) + 1;
    });
    return [
      { key: "all", label: "الكل", count: myOrders.length, icon: "layers" },
      ...branchesList.map((b) => ({ key: b.id, label: b.name, count: counts[b.id] ?? 0, icon: "map-pin" })),
      { key: "shipping", label: "الشحن", count: shipping, icon: "truck" },
    ];
  }, [myOrders, branchesList]);

  // If the selected branch was removed from settings, fall back to "all".
  const activeBranchFilter = branchBoxes.some((b) => b.key === branchFilter) ? branchFilter : "all";

  const branchOrders = useMemo(() => {
    if (activeBranchFilter === "all") return myOrders;
    if (activeBranchFilter === "shipping") return myOrders.filter((o) => o.fulfillmentType === "shipping");
    return myOrders.filter((o) => o.fulfillmentType === "branch" && o.branchId === activeBranchFilter);
  }, [activeBranchFilter, myOrders]);

  const statusFiltered = useMemo(() =>
    filter === "all"
      ? branchOrders
      : filter === "returns"
      ? []
      : filter === "ready_combined"
      ? branchOrders.filter((o) => o.status === "ready" || o.status === "ready_to_ship")
      : branchOrders.filter((o) => o.status === filter),
    [filter, branchOrders]
  );

  const filteredUnsorted = useMemo(() => isStaff && search.trim()
    ? statusFiltered.filter((o) =>
        o.userName.toLowerCase().includes(search.trim().toLowerCase()) ||
        o.userPhone.includes(search.trim()) ||
        o.id.toLowerCase().startsWith(search.trim().toLowerCase())
      )
    : statusFiltered, [isStaff, search, statusFiltered]);

  const filtered = useMemo(() => [...filteredUnsorted].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  ), [filteredUnsorted]);

  const filteredReturns = useMemo(() => {
    if (filter !== "returns") return [];
    const source = isStaff && search.trim()
      ? myReturns.filter((r) =>
          r.userName.toLowerCase().includes(search.trim().toLowerCase()) ||
          r.userPhone.includes(search.trim()) ||
          r.orderId.toLowerCase().startsWith(search.trim().toLowerCase())
        )
      : myReturns;
    return [...source].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [filter, isStaff, search, myReturns]);

  const canCancelOrder = (order: Order) => {
    if (order.status === "scheduled") return true;
    const created = new Date(order.createdAt).getTime();
    return Date.now() - created < 5 * 60 * 1000;
  };

  const pendingReturnsCount = useMemo(() => myReturns.filter((r) => r.status === "pending").length, [myReturns]);

  const FILTERS: { key: FilterType; label: string; count?: number }[] = useMemo(() => [
    { key: "all", label: t("all"), count: branchOrders.length },
    { key: "scheduled", label: "معلّق", count: branchOrders.filter((o) => o.status === "scheduled").length },
    { key: "pending", label: t("newOrder"), count: branchOrders.filter((o) => o.status === "pending").length },
    { key: "received", label: t("received"), count: branchOrders.filter((o) => o.status === "received").length },
    { key: "preparing", label: t("preparing"), count: branchOrders.filter((o) => o.status === "preparing").length },
    { key: "ready_combined", label: "جاهز للاستلام/الشحن", count: branchOrders.filter((o) => o.status === "ready" || o.status === "ready_to_ship").length },
    { key: "shipped", label: t("shipped"), count: branchOrders.filter((o) => o.status === "shipped").length },
    { key: "delivered", label: t("delivered"), count: branchOrders.filter((o) => o.status === "delivered").length },
    { key: "cancelled", label: t("cancelled"), count: branchOrders.filter((o) => o.status === "cancelled").length },
    { key: "returns", label: t("returns"), count: pendingReturnsCount },
  ], [t, branchOrders, pendingReturnsCount]);

  const handleCancelOrder = (order: Order) => {
    Alert.alert(
      t("cancelOrder"),
      t("cancelOrderConfirm"),
      [
        { text: t("no"), style: "cancel" },
        {
          text: t("yesCancel"),
          style: "destructive",
          onPress: async () => {
            try {
              await cancelOrder(order.id);
            } catch {
              Alert.alert("خطأ", "تعذّر إلغاء الطلب. تأكد من اتصالك بالإنترنت وحاول مرة أخرى.");
            }
          },
        },
      ]
    );
  };

  const RETURN_STEPS = [
    { key: "pending", label: t("returnStep1") },
    { key: "returned", label: t("returnStep2") },
    { key: "settled", label: t("returnStep3") },
  ];

  const activeReturnOrderIds = useMemo(
    () => new Set(myReturns.filter((ret) => ret.status !== "cancelled").map((ret) => ret.orderId)),
    [myReturns],
  );

  const renderEmpty = () => (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: filter === "returns" ? "#C0392B11" : colors.gold + "11" }]}>
        <Icon name={filter === "returns" ? "rotate-ccw" : "package"} size={32} color={filter === "returns" ? "#C0392B44" : colors.gold + "44"} />
      </View>
      <Text style={[styles.emptyText, { color: colors.mutedForeground, fontFamily: "Cairo_500Medium" }]}>
        {filter === "returns"
          ? t("noReturns")
          : search.trim()
            ? t("noMatchingOrders")
            : isStaff
              ? t("noOrders")
              : t("noOrdersYet")}
      </Text>
      {!isStaff && filter !== "returns" && !search.trim() && (
        <Pressable
          onPress={() => router.push("/(tabs)/products")}
          style={({ pressed }) => [
            styles.shopBtn,
            { backgroundColor: colors.gold, borderRadius: colors.radius, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Icon name="shopping-bag" size={16} color={colors.background} />
          <Text style={[styles.shopBtnText, { color: colors.background, fontFamily: "Cairo_600SemiBold" }]}>
            {t("browseProducts")}
          </Text>
        </Pressable>
      )}
    </View>
  );

  const renderReturnCard = (ret: ReturnRequest) => {
    const isCancelled = ret.status === "cancelled";
    const returnStep = isCancelled ? -1 : RETURN_STEPS.findIndex((s) => s.key === ret.status);
    return (
      <Pressable
        onPress={() => router.push(`/return/${ret.id}`)}
        style={({ pressed }) => [
          styles.returnCard,
          {
            backgroundColor: colors.card,
            borderColor: isCancelled ? "#E74C3C33" : "#C0392B33",
            borderRadius: colors.radius,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <View style={styles.returnCardHeader}>
          <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10, flex: 1 }}>
            <View style={[styles.returnIcon, { backgroundColor: isCancelled ? "#E74C3C22" : "#C0392B22" }]}>
              <Icon name={isCancelled ? "x-circle" : "rotate-ccw"} size={16} color={isCancelled ? "#E74C3C" : "#C0392B"} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.foreground, fontFamily: "Cairo_700Bold", fontSize: 14, textAlign: "right" }}>
                {t("returnRequestLabel")}
              </Text>
              {isStaff && (
                <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 12, textAlign: "right" }}>
                  {ret.userName} — {ret.userPhone}
                </Text>
              )}
              <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 11, textAlign: "right" }}>
                {t("orderNum")} #{ret.orderId.slice(0, 12)}
              </Text>
            </View>
          </View>
          <View style={[styles.returnStatusBadge, {
            backgroundColor: isCancelled ? "#E74C3C22" : ret.status === "settled" ? "#27AE6022" : ret.status === "returned" ? "#F39C1222" : "#C0392B22",
          }]}>
            <Text style={{
              color: isCancelled ? "#E74C3C" : ret.status === "settled" ? "#27AE60" : ret.status === "returned" ? "#F39C12" : "#C0392B",
              fontFamily: "Cairo_600SemiBold", fontSize: 10,
            }}>
              {isCancelled ? t("cancelled") : ret.status === "settled" ? t("settled") : ret.status === "returned" ? t("returned") : t("pendingReview")}
            </Text>
          </View>
        </View>

        {!isCancelled && (
          <View style={{ flexDirection: "row-reverse", alignItems: "flex-start", paddingHorizontal: 4, marginTop: 8 }}>
            {RETURN_STEPS.map((step, index) => {
              const isCompleted = index <= returnStep;
              const sColor = isCompleted ? "#C0392B" : colors.border;
              return (
                <React.Fragment key={step.key}>
                  <View style={{ alignItems: "center", gap: 3, flex: 1 }}>
                    <View style={{
                      width: 18, height: 18, borderRadius: 9, borderWidth: 2,
                      backgroundColor: isCompleted ? sColor : colors.surface,
                      borderColor: sColor,
                      alignItems: "center", justifyContent: "center",
                    }}>
                      {isCompleted && <Icon name="check" size={8} color="#fff" />}
                    </View>
                    <Text style={{
                      fontSize: 9, textAlign: "center", lineHeight: 12,
                      color: isCompleted ? "#C0392B" : colors.mutedForeground,
                      fontFamily: isCompleted ? "Cairo_600SemiBold" : "Cairo_400Regular",
                    }} numberOfLines={2}>
                      {step.label}
                    </Text>
                  </View>
                  {index < RETURN_STEPS.length - 1 && (
                    <View style={{ height: 2, flex: 1, marginTop: 8, marginHorizontal: -2, backgroundColor: index < returnStep ? "#C0392B" : colors.border }} />
                  )}
                </React.Fragment>
              );
            })}
          </View>
        )}

        {isCancelled && (
          <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 6, marginTop: 6, backgroundColor: "#E74C3C11", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}>
            <Icon name="info" size={12} color="#E74C3C" />
            <Text style={{ color: "#E74C3C", fontFamily: "Cairo_400Regular", fontSize: 11, flex: 1, textAlign: "right" }}>
              {t("returnCancelled")}
            </Text>
          </View>
        )}

        <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 12, textAlign: "right", marginTop: 6 }}>
          {t("reason")}: {ret.reason}
        </Text>

        {ret.items && ret.items.length > 0 && (
          <View style={{ flexDirection: "row-reverse", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
            {ret.items.slice(0, 4).map((item, idx) => (
              <View key={idx} style={{ flexDirection: "row-reverse", alignItems: "center", gap: 4 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: item.colorHex, borderWidth: 1, borderColor: colors.border }} />
                <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 10 }}>
                  {item.colorName}
                </Text>
              </View>
            ))}
          </View>
        )}

        <View style={{ flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", marginTop: 6 }}>
          <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 10 }}>
            {new Date(ret.createdAt).toLocaleDateString("ar-EG-u-nu-latn")}
          </Text>
          <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 4 }}>
            <Text style={{ color: colors.gold, fontFamily: "Cairo_500Medium", fontSize: 11 }}>{t("details")}</Text>
            <Icon name="chevron-left" size={12} color={colors.gold} />
          </View>
        </View>
      </Pressable>
    );
  };

  // Latest handlers live in a ref so memoized rows keep stable props and only the
  // order cards whose data actually changed re-render (big lists stay smooth).
  const orderActionsRef = useRef<OrderRowActions>(null as unknown as OrderRowActions);
  orderActionsRef.current = {
    press: (order: Order) => {
      if (editingOrderId && (user?.role === "customer" || user?.role === "merchant")) {
        Alert.alert(
          "تعديل الطلب جاري",
          "أنت حالياً في وضع تعديل الطلب. يرجى إتمام تعديل طلبك أو إلغاؤه من السلة أولاً."
        );
        return;
      }
      router.push(`/order/${order.id}`);
    },
    statusChange: (order: Order, status: OrderStatus) => {
      if (status === "received" && user?.role !== "admin") {
        updateOrderStatus(order.id, status, user?.id, user?.name);
      } else {
        updateOrderStatus(order.id, status);
      }
    },
    prevStatus: (order: Order, status: OrderStatus) => updateOrderStatus(order.id, status),
    remove: (order: Order) =>
      Alert.alert("حذف نهائي", "هل تريد حذف هذا الطلب نهائياً؟", [
        { text: "إلغاء", style: "cancel" },
        { text: "حذف", style: "destructive", onPress: () => deleteOrder(order.id) },
      ]),
  };

  const renderOrderCard = (order: Order) => {
    const userCanControlThisOrder =
      user?.role === "admin"
      || (canEditStatus && (!order.assignedTo || order.assignedTo === user?.id));

    return (
      <OrderRow
        order={order}
        isAdmin={canEditStatus}
        canControl={userCanControlThisOrder}
        hasReturn={activeReturnOrderIds.has(order.id)}
        branchLabel={branchLabelFor(order)}
        canAdvance={canEditStatus && order.status !== "cancelled" && userCanControlThisOrder}
        canPrev={user?.role === "admin" && order.status !== "cancelled" && userCanControlThisOrder}
        canDelete={canDeleteOrders}
        actionsRef={orderActionsRef}
      />
    );
  };

  const listData: Array<Order | ReturnRequest> = filter === "returns" ? filteredReturns : filtered;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: topPad + 8, borderBottomColor: colors.border }]}>
        <View style={{ flex: 1, alignItems: "flex-end" }}>
          <Text style={[styles.title, { color: colors.foreground, fontFamily: "Cairo_700Bold", textAlign: "right" }]}>
            {isStaff ? t("manageOrders") : t("myOrders")}
          </Text>
          {!isStaff && myOrders.length > 0 && (
            <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 12, marginTop: 2, textAlign: "right" }}>
              {myOrders.length} {t("orders")}
            </Text>
          )}
        </View>
        {!isStaff && (
          <Pressable
            onPress={() => router.push("/cart")}
            style={({ pressed }) => [styles.cartBtn, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Animated.View style={[styles.cartHeaderIconWrap, { transform: [{ scale: cartPulse }] }]}>
              <Icon name="shopping-cart" size={22} color={colors.foreground} />
              {cartCount > 0 && (
                <View style={[styles.cartBadge, { backgroundColor: "#E74C3C" }]}>
                  <Text style={[styles.cartBadgeText, { color: "#fff", fontFamily: "Cairo_700Bold" }]}>
                    {cartCount > 99 ? "99+" : cartCount}
                  </Text>
                </View>
              )}
            </Animated.View>
          </Pressable>
        )}
      </View>

      <View style={{ flex: 1 }}>
       <FlatList
         data={listData}
         keyExtractor={(item) => item.id}
          ListHeaderComponent={isStaff ? (
            <View>
              <View style={[styles.searchRow, { borderBottomColor: colors.border, backgroundColor: colors.background }]}>
                <View style={[styles.searchBox, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: colors.radius - 2 }]}>
                  <Icon name="search" size={16} color={colors.mutedForeground} />
                  <AppTextInput
                    value={search}
                    onChangeText={setSearch}
                    placeholder={t("searchOrders")}
                    placeholderTextColor={colors.mutedForeground}
                    style={[styles.searchInput, { color: colors.foreground, fontFamily: "Cairo_400Regular", textAlign: "right" }]}
                    returnKeyType="search"
                  />
                  {search.length > 0 && (
                    <Pressable onPress={() => setSearch("")} hitSlop={8}>
                      <Icon name="x" size={15} color={colors.mutedForeground} />
                    </Pressable>
                  )}
                </View>
              </View>

              {user?.role === "admin" && myOrders.length > 0 && (
                <View style={[styles.branchBar, { borderBottomColor: colors.border }]}>
                  <ScrollView
                    ref={branchScrollRef}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    directionalLockEnabled={true}
                    nestedScrollEnabled={true}
                    contentContainerStyle={styles.branchScroll}
                    onContentSizeChange={() => {
                      if (branchScrollAligned.current) return;
                      branchScrollAligned.current = true;
                      branchScrollRef.current?.scrollToEnd({ animated: false });
                    }}
                  >
                    {branchBoxes.map((box) => {
                      const isActive = activeBranchFilter === box.key;
                      return (
                        <Pressable
                          key={box.key}
                          onPress={() => setBranchFilter(box.key)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isActive }}
                          style={({ pressed }) => [
                            styles.branchBox,
                            {
                              backgroundColor: isActive ? colors.gold : colors.gold + "11",
                              borderColor: isActive ? colors.gold : colors.gold + "33",
                              opacity: pressed ? 0.8 : 1,
                            },
                          ]}
                        >
                          <Text style={{ color: isActive ? colors.background : colors.gold, fontFamily: "Cairo_700Bold", fontSize: 14 }}>
                            {box.count}
                          </Text>
                          <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 4 }}>
                            <Icon name={box.icon as any} size={10} color={isActive ? colors.background : colors.gold} />
                            <Text
                              numberOfLines={1}
                              style={{ color: isActive ? colors.background : colors.gold, fontFamily: "Cairo_600SemiBold", fontSize: 10, maxWidth: 120 }}
                            >
                              {box.label}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              <View style={[styles.filterGrid, { borderBottomColor: colors.border, backgroundColor: colors.background }]}>
                {FILTERS.map(({ key, label, count }) => {
                  const isReturns = key === "returns";
                  const isActive = filter === key;
                  const activeColor = isReturns ? "#C0392B" : colors.gold;
                  const hasCount = (count ?? 0) > 0;
                  return (
                    <Pressable
                      key={key}
                      onPress={() => setFilter(key)}
                      style={[
                        styles.filterChip,
                        {
                          backgroundColor: isActive ? activeColor + "18" : colors.surface,
                          borderColor: isActive ? activeColor : colors.border,
                          borderWidth: isActive ? 1.5 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: isActive ? activeColor : colors.mutedForeground,
                          fontFamily: isActive ? "Cairo_600SemiBold" : "Cairo_400Regular",
                          fontSize: 11,
                        }}
                        numberOfLines={1}
                      >
                        {label}
                      </Text>
                      {hasCount && (
                        <View style={{
                          backgroundColor: isActive ? activeColor + "33" : colors.border + "88",
                          width: 18,
                          height: 18,
                          borderRadius: 9,
                          alignItems: "center",
                          justifyContent: "center",
                        }}>
                          <Text style={{
                            color: isActive ? activeColor : colors.mutedForeground,
                            fontFamily: "Cairo_700Bold",
                            fontSize: 9,
                          }}>
                            {count}
                          </Text>
                        </View>
                      )}
                      {isReturns && pendingReturnsCount > 0 && !isActive && (
                        <View style={{ backgroundColor: "#C0392B", width: 5, height: 5, borderRadius: 3, position: "absolute", top: 2, left: 2 }} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
         renderItem={({ item }) => (
           <View style={styles.listItem}>
             {filter === "returns"
               ? renderReturnCard(item as ReturnRequest)
               : renderOrderCard(item as Order)}
           </View>
         )}
         ListEmptyComponent={renderEmpty}
         contentContainerStyle={[styles.listContent, { paddingBottom: bottomPad + 100 }]}
         showsVerticalScrollIndicator={false}
         keyboardShouldPersistTaps="handled"
         initialNumToRender={8}
         maxToRenderPerBatch={6}
         windowSize={7}
         updateCellsBatchingPeriod={50}
         removeClippedSubviews={Platform.OS !== "web"}
       />
      </View>
    </View>
  );
}

type OrderRowActions = {
  press: (order: Order) => void;
  statusChange: (order: Order, status: OrderStatus) => void;
  prevStatus: (order: Order, status: OrderStatus) => void;
  remove: (order: Order) => void;
};

interface OrderRowProps {
  order: Order;
  isAdmin: boolean;
  canControl: boolean;
  hasReturn: boolean;
  branchLabel?: string;
  canAdvance: boolean;
  canPrev: boolean;
  canDelete: boolean;
  actionsRef: React.MutableRefObject<OrderRowActions>;
}

const OrderRow = React.memo(function OrderRow({
  order,
  isAdmin,
  canControl,
  hasReturn,
  branchLabel,
  canAdvance,
  canPrev,
  canDelete,
  actionsRef,
}: OrderRowProps) {
  return (
    <View>
      <OrderCard
        order={order}
        isAdmin={isAdmin}
        canControl={canControl}
        hasReturn={hasReturn}
        branchLabel={branchLabel}
        onPress={() => actionsRef.current.press(order)}
        onStatusChange={canAdvance ? (status: OrderStatus) => actionsRef.current.statusChange(order, status) : undefined}
        onPrevStatus={canPrev ? (status: OrderStatus) => actionsRef.current.prevStatus(order, status) : undefined}
      />
      {canDelete && (
        <Pressable
          onPress={() => actionsRef.current.remove(order)}
          style={[
            styles.deleteOrderBtn,
            { borderColor: "#E74C3C44", backgroundColor: "#E74C3C11" },
          ]}
        >
          <Icon name="trash-2" size={14} color="#E74C3C" />
          <Text style={[{ color: "#E74C3C", fontFamily: "Cairo_500Medium", fontSize: 13 }]}>
            حذف الطلب نهائياً
          </Text>
        </Pressable>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  title: { fontSize: 22, textAlign: "right" },
  cartBtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center", position: "relative" as const },
  cartHeaderIconWrap: { position: "relative" as const, width: 24, height: 24, overflow: "visible" as const },
  cartBadge: {
    position: "absolute" as const,
    top: -10,
    right: -10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    paddingHorizontal: 3,
  },
  cartBadgeText: { fontSize: 10 },
  statsRow: {
    flexDirection: "row-reverse" as const,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: 1,
  },
  branchBar: {
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  branchScroll: {
    flexDirection: "row-reverse" as const,
    flexGrow: 1,
    gap: 8,
    paddingHorizontal: 12,
  },
  branchBox: {
    minWidth: 60,
    alignItems: "center" as const,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 9,
    borderWidth: 1,
    gap: 0,
  },
  statBox: {
    flex: 1,
    alignItems: "center" as const,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    gap: 2,
  },
  searchRow: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  searchBox: {
    flexDirection: "row-reverse" as const,
    alignItems: "center" as const,
    paddingHorizontal: 12,
    height: 42,
    borderWidth: 1,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  filterGrid: {
    flexDirection: "row-reverse" as const,
    flexWrap: "wrap" as const,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
    borderBottomWidth: 1,
    zIndex: 10,
  },
  filterChip: {
    flexDirection: "row-reverse" as const,
    alignItems: "center" as const,
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
    position: "relative" as const,
  },
  list: { padding: 16, gap: 4 },
  listItem: { paddingHorizontal: 16, paddingTop: 4 },
  listContent: { flexGrow: 1 },
  empty: { alignItems: "center" as const, paddingTop: 80, gap: 16 },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  emptyText: { fontSize: 16 },
  shopBtn: {
    flexDirection: "row-reverse" as const,
    alignItems: "center" as const,
    gap: 8,
    paddingHorizontal: 24,
    paddingVertical: 12,
    marginTop: 8,
  },
  shopBtnText: { fontSize: 15 },
  deleteOrderBtn: {
    flexDirection: "row-reverse" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    gap: 6,
    marginTop: -8,
    marginBottom: 16,
    paddingVertical: 10,
    borderWidth: 1,
    borderTopWidth: 0,
    borderBottomLeftRadius: 10,
    borderBottomRightRadius: 10,
  },
  returnCard: {
    borderWidth: 1,
    padding: 14,
    marginBottom: 12,
    gap: 4,
  },
  returnCardHeader: {
    flexDirection: "row-reverse" as const,
    alignItems: "flex-start" as const,
    justifyContent: "space-between" as const,
    gap: 8,
  },
  returnIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  returnStatusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
});
