import { Image as ExpoImage } from "expo-image";
import AppTextInput from "@/components/AppTextInput";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  BackHandler,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import Icon from "@/components/Icon";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useColors } from "@/hooks/useColors";
import { useApp, CartItem, ColorOption, restockKey } from "@/context/AppContext";
import { sortColorsByGlobal } from "@/lib/colorUtils";
import { discountPercent, displayPriceFor, isOnOffer } from "@/lib/pricing";
import { metersPerKg } from "@/lib/fabric";
import { useCartPulse } from "@/hooks/useCartPulse";
import { useMuhtasebStock, colorStockInfo, stockProblems, stockProblemsText, orderHold, STOCK_KEEP, type ColorStockInfo } from "@/lib/stock";
import GoldButton from "@/components/GoldButton";
import GoldHeader from "@/components/GoldHeader";
import { KeyboardAwareScroll } from "@/components/KeyboardAware";

interface ZoomableImageProps {
  uri: string;
  width: number;
  height: number;
  onDismiss: () => void;
  onZoomChange?: (isZoomed: boolean) => void;
}

function ZoomableImage({ uri, width, height, onDismiss, onZoomChange }: ZoomableImageProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;

  const currentScale = useRef(1);
  const currentTranslateX = useRef(0);
  const currentTranslateY = useRef(0);

  const startTranslateX = useRef(0);
  const startTranslateY = useRef(0);
  const startScale = useRef(1);
  const pinchStartDist = useRef(0);
  const isPinching = useRef(false);
  const gestureStartTimestamp = useRef(0);

  const lastTapTime = useRef(0);
  const singleTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notifyZoom = useCallback(
    (zoomed: boolean) => {
      onZoomChange?.(zoomed);
    },
    [onZoomChange]
  );

  const clampTranslation = (tx: number, ty: number, s: number) => {
    const maxTx = Math.max(0, (width * (s - 1)) / 2);
    const maxTy = Math.max(0, (height * (s - 1)) / 2);
    return {
      x: Math.max(-maxTx, Math.min(maxTx, tx)),
      y: Math.max(-maxTy, Math.min(maxTy, ty)),
    };
  };

  const resetZoom = useCallback(
    (animated = true) => {
      if (singleTapTimer.current) {
        clearTimeout(singleTapTimer.current);
        singleTapTimer.current = null;
      }
      currentScale.current = 1;
      currentTranslateX.current = 0;
      currentTranslateY.current = 0;
      notifyZoom(false);

      if (animated) {
        Animated.parallel([
          Animated.spring(scale, { toValue: 1, friction: 7, tension: 50, useNativeDriver: true }),
          Animated.spring(translateX, { toValue: 0, friction: 7, tension: 50, useNativeDriver: true }),
          Animated.spring(translateY, { toValue: 0, friction: 7, tension: 50, useNativeDriver: true }),
        ]).start();
      } else {
        scale.setValue(1);
        translateX.setValue(0);
        translateY.setValue(0);
      }
    },
    [scale, translateX, translateY, notifyZoom]
  );

  const zoomTo = useCallback(
    (targetScale: number) => {
      if (singleTapTimer.current) {
        clearTimeout(singleTapTimer.current);
        singleTapTimer.current = null;
      }
      currentScale.current = targetScale;
      currentTranslateX.current = 0;
      currentTranslateY.current = 0;
      notifyZoom(targetScale > 1.05);

      Animated.parallel([
        Animated.spring(scale, { toValue: targetScale, friction: 7, tension: 50, useNativeDriver: true }),
        Animated.spring(translateX, { toValue: 0, friction: 7, tension: 50, useNativeDriver: true }),
        Animated.spring(translateY, { toValue: 0, friction: 7, tension: 50, useNativeDriver: true }),
      ]).start();
    },
    [scale, translateX, translateY, notifyZoom]
  );

  const handleTap = useCallback(() => {
    const now = Date.now();
    const timeSinceLastTap = now - lastTapTime.current;

    if (timeSinceLastTap < 300) {
      // Double tap -> Toggle zoom
      if (singleTapTimer.current) {
        clearTimeout(singleTapTimer.current);
        singleTapTimer.current = null;
      }
      lastTapTime.current = 0;
      if (currentScale.current > 1.05) {
        resetZoom(true);
      } else {
        zoomTo(2.5);
      }
    } else {
      // First tap
      lastTapTime.current = now;
      singleTapTimer.current = setTimeout(() => {
        singleTapTimer.current = null;
        if (currentScale.current <= 1.05) {
          onDismiss();
        }
      }, 300);
    }
  }, [resetZoom, zoomTo, onDismiss]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => currentScale.current > 1.05,
        onMoveShouldSetPanResponder: (_, gestureState) => {
          if (gestureState.numberActiveTouches >= 2) return true;
          if (currentScale.current > 1.05) {
            return Math.abs(gestureState.dx) > 1 || Math.abs(gestureState.dy) > 1;
          }
          return false;
        },
        onMoveShouldSetPanResponderCapture: (_, gestureState) => {
          if (gestureState.numberActiveTouches >= 2) return true;
          if (currentScale.current > 1.05) {
            return Math.abs(gestureState.dx) > 1 || Math.abs(gestureState.dy) > 1;
          }
          return false;
        },
        onPanResponderGrant: (evt) => {
          gestureStartTimestamp.current = Date.now();
          if (singleTapTimer.current) {
            clearTimeout(singleTapTimer.current);
            singleTapTimer.current = null;
          }
          const touches = evt.nativeEvent.touches;
          if (touches.length >= 2) {
            isPinching.current = true;
            pinchStartDist.current = Math.hypot(
              touches[0].pageX - touches[1].pageX,
              touches[0].pageY - touches[1].pageY
            );
            startScale.current = currentScale.current;
          } else {
            isPinching.current = false;
            startTranslateX.current = currentTranslateX.current;
            startTranslateY.current = currentTranslateY.current;
          }
        },
        onPanResponderMove: (evt, gestureState) => {
          const touches = evt.nativeEvent.touches;
          if (touches.length >= 2) {
            const dist = Math.hypot(
              touches[0].pageX - touches[1].pageX,
              touches[0].pageY - touches[1].pageY
            );
            if (!isPinching.current || pinchStartDist.current === 0) {
              isPinching.current = true;
              pinchStartDist.current = dist;
              startScale.current = currentScale.current;
            }
            if (pinchStartDist.current > 0) {
              const newScale = Math.max(1, Math.min(4, startScale.current * (dist / pinchStartDist.current)));
              currentScale.current = newScale;
              scale.setValue(newScale);
              notifyZoom(newScale > 1.05);

              const clamped = clampTranslation(currentTranslateX.current, currentTranslateY.current, newScale);
              currentTranslateX.current = clamped.x;
              currentTranslateY.current = clamped.y;
              translateX.setValue(clamped.x);
              translateY.setValue(clamped.y);
            }
          } else if (touches.length === 1 && currentScale.current > 1.05 && !isPinching.current) {
            // Smooth single-finger panning while zoomed in
            const targetX = startTranslateX.current + gestureState.dx;
            const targetY = startTranslateY.current + gestureState.dy;
            const clamped = clampTranslation(targetX, targetY, currentScale.current);
            translateX.setValue(clamped.x);
            translateY.setValue(clamped.y);
          }
        },
        onPanResponderRelease: (_, gestureState) => {
          const wasPinching = isPinching.current;
          isPinching.current = false;
          pinchStartDist.current = 0;

          // Check if this gesture was a tap (minimal movement & quick duration)
          const isTap =
            Math.abs(gestureState.dx) < 6 &&
            Math.abs(gestureState.dy) < 6 &&
            Date.now() - gestureStartTimestamp.current < 280;

          if (isTap && !wasPinching) {
            handleTap();
            return;
          }

          if (wasPinching) {
            if (currentScale.current <= 1.08) {
              resetZoom(true);
            } else {
              const clamped = clampTranslation(currentTranslateX.current, currentTranslateY.current, currentScale.current);
              currentTranslateX.current = clamped.x;
              currentTranslateY.current = clamped.y;
              Animated.parallel([
                Animated.spring(translateX, { toValue: clamped.x, friction: 7, tension: 50, useNativeDriver: true }),
                Animated.spring(translateY, { toValue: clamped.y, friction: 7, tension: 50, useNativeDriver: true }),
              ]).start();
            }
            return;
          }

          if (currentScale.current > 1.05) {
            // Keep dragged position clamped within image bounds
            const targetX = startTranslateX.current + gestureState.dx;
            const targetY = startTranslateY.current + gestureState.dy;
            const clamped = clampTranslation(targetX, targetY, currentScale.current);
            currentTranslateX.current = clamped.x;
            currentTranslateY.current = clamped.y;

            Animated.parallel([
              Animated.spring(translateX, { toValue: clamped.x, friction: 8, tension: 60, useNativeDriver: true }),
              Animated.spring(translateY, { toValue: clamped.y, friction: 8, tension: 60, useNativeDriver: true }),
            ]).start();
          } else {
            resetZoom(true);
          }
        },
        onPanResponderTerminate: () => {
          isPinching.current = false;
          pinchStartDist.current = 0;
          if (currentScale.current <= 1.05) {
            resetZoom(false);
          }
        },
      }),
    [width, height, scale, translateX, translateY, resetZoom, notifyZoom, handleTap]
  );

  return (
    <View
      style={{ width, height, justifyContent: "center", alignItems: "center", overflow: "hidden" }}
      {...panResponder.panHandlers}
    >
      <Animated.Image
        source={{ uri }}
        style={{
          width,
          height,
          transform: [
            { scale },
            { translateX },
            { translateY },
          ],
        }}
        resizeMode="contain"
      />
    </View>
  );
}

const KG_STEP = 0.5;

export default function ProductDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const {
    products, user, cart, addToCart, showToast, effectivePriceMode, favorites, toggleFavorite, settings,
    restockAlerts, toggleRestockAlert, setProductColorAvailability, registeredCustomers,
    updateProductOne, editingOrderId, orders,
  } = useApp();
  // Live stock from «المحتسب» (no limits unless the shop bridge is running).
  const muhtasebStock = useMuhtasebStock();
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartPulse = useCartPulse(cartCount);

  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const isLargeFont = fontScale >= 1.15;
  // On narrow screens (or large display-size settings, common on Xiaomi) the
  // fixed-width weight input + the two round buttons squeeze the color name
  // out of the row. Shrink the input responsively so the name always fits.
  const isNarrow = windowWidth < 390;
  const weightInputWidth = isNarrow ? 66 : 82;
  const imgScrollRef = useRef<ScrollView>(null);
  const viewerScrollRef = useRef<ScrollView>(null);
  const product = products.find((p) => p.id === id);

  const displayColors = React.useMemo(
    () => (product?.colors ? sortColorsByGlobal(product.colors, settings?.globalColors) : []),
    [product?.colors, settings?.globalColors]
  );

  const [selectedColors, setSelectedColors] = useState<Record<string, number>>({});
  const [colorWeights, setColorWeights] = useState<Record<string, number>>({});
  // Colour the customer is about to subscribe to ("notify me when available").
  const [restockConfirmColor, setRestockConfirmColor] = useState<string | null>(null);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  // Staff quick-actions sheet opened from the pencil icon in the header.
  const [editMenuVisible, setEditMenuVisible] = useState(false);
  const [stockBusy, setStockBusy] = useState(false);

  // Admin, or staff holding edit_products (same rule as Firestore + edit screen).
  const canEditProducts =
    user?.role === "admin" ||
    ((user?.role === "employee" || user?.role === "supervisor") &&
      (user?.permissions ?? []).includes("edit_products"));

  // Admin, or a supervisor holding view_warehouses: may open the «المحتسب»
  // stock details of a colour (real balance / reserved / sellable).
  const canViewStock =
    user?.role === "admin" ||
    (user?.role === "supervisor" && (user?.permissions ?? []).includes("view_warehouses"));

  // Customers waiting for each unavailable colour (staff view only). Same
  // filter as the restock notification: skips banned accounts and duplicates.
  const restockWaitingList = React.useMemo(() => {
    const lists: Record<string, typeof registeredCustomers> = {};
    if (!canEditProducts || !product) return lists;
    const prefix = `${product.id}::`;
    const seen = new Set<string>();
    for (const c of registeredCustomers) {
      if (!c?.phone || c.banned) continue;
      for (const key of c.restockAlerts ?? []) {
        if (!key.startsWith(prefix)) continue;
        const name = key.slice(prefix.length);
        const dedupe = `${name}|${c.phone}`;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        (lists[name] ??= []).push(c);
      }
    }
    return lists;
  }, [canEditProducts, product?.id, registeredCustomers]);

  const restockWaiting = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const name of Object.keys(restockWaitingList)) counts[name] = restockWaitingList[name].length;
    return counts;
  }, [restockWaitingList]);

  const [waitingListColor, setWaitingListColor] = useState<string | null>(null);

  // If a colour turns unavailable while this page is open, drop it from the
  // current selection so it can never reach the cart.
  useEffect(() => {
    const unavailable = displayColors.filter((c) => c.available === false).map((c) => c.name);
    if (unavailable.length === 0) return;
    setSelectedColors((prev) => {
      if (!unavailable.some((n) => n in prev)) return prev;
      const next = { ...prev };
      unavailable.forEach((n) => delete next[n]);
      return next;
    });
    setColorWeights((prev) => {
      if (!unavailable.some((n) => n in prev)) return prev;
      const next = { ...prev };
      unavailable.forEach((n) => delete next[n]);
      return next;
    });
  }, [displayColors]);
  const [weightTexts, setWeightTexts] = useState<Record<string, string>>({});
  const [companionPercentages, setCompanionPercentages] = useState<Record<string, Record<string, string>>>({});
  const [companionEditor, setCompanionEditor] = useState<{
    selectedMaterialId: string;
    mode: "all" | "per_color";
    allPercentage: string;
    perColorValues: Record<string, string>;
  } | null>(null);
  const [orderType, setOrderType] = useState<"weight" | "pieces">("pieces");
  const [imgIdx, setImgIdx] = useState(0);
  const [viewerVisible, setViewerVisible] = useState(false);
  const [viewerIdx, setViewerIdx] = useState(0);
  const [isViewerZoomed, setIsViewerZoomed] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const perColorScrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      (e) => setKeyboardHeight(e.endCoordinates.height)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setKeyboardHeight(0)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);
  const imgWidth = windowWidth - 32;

  const confirmLeave = React.useCallback(() => {
    const has =
      Object.values(selectedColors).some((v) => v > 0) ||
      Object.values(colorWeights).some((v) => v > 0);
    const hasCompanions = Object.values(companionPercentages).some((byMaterial) =>
      Object.values(byMaterial).some((value) => Number(value) > 0)
    );
    if (!has && !hasCompanions) {
      router.back();
      return;
    }
    Alert.alert(
      "تنبيه",
      "اختياراتك من هذا المنتج لن تحفظ",
      [
        { text: "استمرار", style: "cancel" },
        { text: "تأكيد الخروج", style: "destructive", onPress: () => router.back() },
      ]
    );
  }, [selectedColors, colorWeights, companionPercentages]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      confirmLeave();
      return true;
    });
    return () => sub.remove();
  }, [confirmLeave]);

  useEffect(() => {
    const imgs = product?.images ?? [];
    if (imgs.length < 2) return;
    const timer = setInterval(() => {
      setImgIdx((prev) => {
        const next = (prev + 1) % imgs.length;
        imgScrollRef.current?.scrollTo({ x: next * imgWidth, animated: true });
        return next;
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [product?.images?.length, imgWidth]);

  useEffect(() => {
    if (!viewerVisible) return;
    const t = setTimeout(() => {
      viewerScrollRef.current?.scrollTo({ x: viewerIdx * windowWidth, animated: false });
    }, 0);
    return () => clearTimeout(t);
  }, [viewerVisible, viewerIdx, windowWidth]);

  const bottomPad = Platform.OS === "web" ? 34 : Math.max(insets.bottom, Platform.OS === "android" ? 16 : 16);

  if (!product) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <GoldHeader title="المنتج" onBack={() => router.back()} />
        <View style={styles.notFound}>
          <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }}>
            المنتج غير موجود
          </Text>
        </View>
      </View>
    );
  }

  const displayPrice = displayPriceFor(product, effectivePriceMode);
  const onOffer = effectivePriceMode !== "wholesale" && isOnOffer(product);

  const totalPieces = Object.values(selectedColors).reduce((a, b) => a + b, 0);
  const selectedColorCount = Object.keys(selectedColors).length;

  const totalWeight = Object.values(colorWeights).reduce((a, b) => a + b, 0);
  const weightColorCount = Object.keys(colorWeights).filter((k) => colorWeights[k] > 0).length;

  const addColorPiece = (colorName: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedColors((prev) => ({ ...prev, [colorName]: (prev[colorName] ?? 0) + 1 }));
  };

  const removeColorPiece = (colorName: string) => {
    setSelectedColors((prev) => {
      const current = prev[colorName] ?? 0;
      if (current <= 1) {
        const next = { ...prev };
        delete next[colorName];
        return next;
      }
      return { ...prev, [colorName]: current - 1 };
    });
  };

  const addColorWeight = (colorName: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setColorWeights((prev) => ({
      ...prev,
      [colorName]: parseFloat(((prev[colorName] ?? 0) + KG_STEP).toFixed(1)),
    }));
  };


  const isStaff = user?.role === "admin" || user?.role === "employee" || user?.role === "supervisor";

  // Blocks adding more than «المحتسب» has (counting what is already in the
  // cart). While editing an order, what that order already holds counts as
  // available again.
  const exceedsStock = (items: CartItem[]): boolean => {
    const editing = editingOrderId ? orders.find((o) => o.id === editingOrderId) : undefined;
    const problems = stockProblems([...cart, ...items], products, settings, muhtasebStock, orderHold(editing, products, settings));
    if (problems.length === 0) return false;
    Alert.alert("الكمية غير متوفرة", `${stockProblemsText(problems)}\n\nيرجى تقليل الكمية.`);
    return true;
  };

  const completeAddToCart = () => {
    if (isStaff) {
      Alert.alert("للعرض فقط", "أعضاء فريق العمل يمكنهم عرض المنتجات فقط ولا يمكنهم الطلب.");
      return;
    }
    {
      const unavailableNames = new Set(product.colors.filter((c) => c.available === false).map((c) => c.name));
      const picked = orderType === "pieces"
        ? Object.keys(selectedColors).filter((k) => (selectedColors[k] ?? 0) > 0)
        : Object.keys(colorWeights).filter((k) => (colorWeights[k] ?? 0) > 0);
      const blocked = picked.filter((n) => unavailableNames.has(n));
      if (blocked.length > 0) {
        Alert.alert("لون غير متوفر", `${blocked.join("، ")} غير متوفر حالياً`);
        return;
      }
    }
    if (orderType === "pieces") {
      if (selectedColorCount === 0 || totalPieces === 0) {
        Alert.alert("تنبيه", "الرجاء اختيار لون وتحديد الكمية");
        return;
      }
      const items: CartItem[] = Object.entries(selectedColors).map(([colorName, qty]) => {
        const colorInfo = product.colors.find((c) => c.name === colorName);
        return {
          productId: product.id,
          productName: product.name,
          colorName,
          colorHex: colorInfo?.hex ?? "#CCCCCC",
          quantity: qty,
          unitPrice: displayPrice,
          orderType: "pieces",
          unit: product.unit,
          companions: buildCompanions(colorName, "pieces", qty * (product.unit === "meter" ? 100 : 20)),
        };
      });
      if (exceedsStock(items)) return;
      items.forEach(addToCart);
    } else {
      if (weightColorCount === 0 || totalWeight === 0) {
        Alert.alert("تنبيه", "الرجاء تحديد الوزن لكل لون");
        return;
      }
      const minWeight = product.minimumOrderQuantity ?? (product.unit === "meter" ? 100 : 20);
      const unitName = product.unit === "meter" ? "متر" : "كغ";
      const belowMin = Object.entries(colorWeights).filter(([_, w]) => w > 0 && w < minWeight);
      if (belowMin.length > 0) {
        const names = belowMin.map(([c, w]) => `${c}: ${w} ${unitName}`).join("\n");
        Alert.alert("الحد الأدنى", `الحد الأدنى للطلب هو ${minWeight} ${unitName} لكل لون\n\n${names}`);
        return;
      }
      const items: CartItem[] = Object.entries(colorWeights)
        .filter(([_, w]) => w > 0)
        .map(([colorName, w]) => {
          const colorInfo = product.colors.find((c) => c.name === colorName);
          return {
            productId: product.id,
            productName: product.name,
            colorName,
            colorHex: colorInfo?.hex ?? "#CCCCCC",
            quantity: 1,
            unitPrice: displayPrice,
            orderType: "weight",
            weight: w,
            unit: product.unit,
            companions: buildCompanions(colorName, "weight", w),
          };
        });
      if (exceedsStock(items)) return;
      items.forEach(addToCart);
    }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
    showToast("تمت الإضافة إلى السلة ✓");
  };

  const unitLabel = product.unit === "kilo" ? "كيلو" : "متر";
  const companionMaterials = (settings.companionMaterials ?? []).filter(
    (material) => material.inStock && (product.companionMaterialIds ?? []).includes(material.id)
  );
  const companionPrice = (material: (typeof companionMaterials)[number]) =>
    effectivePriceMode === "wholesale" ? material.wholesalePrice : material.retailPrice;
  const minimumOrderQuantity = product.minimumOrderQuantity ?? (product.unit === "meter" ? 100 : 20);
  const buildCompanions = (colorName: string, type: "weight" | "pieces", baseAmount: number) =>
    companionMaterials.flatMap((material) => {
      const maximum = Math.min(100, Math.max(0, material.maxPercentage ?? 100));
      const percentage = Math.min(maximum, Number(companionPercentages[colorName]?.[material.id] ?? 0));
      if (!Number.isFinite(percentage) || percentage <= 0) return [];
      const matchedColor = (material.colors ?? settings.globalColors).find((color) => color.name === colorName);
      const amount = baseAmount * percentage / 100;
      return [{
        materialId: material.id,
        materialName: material.name,
        colorName: matchedColor?.name ?? colorName,
        colorHex: matchedColor?.hex ?? "#CCCCCC",
        percentage,
        orderType: type,
        unit: material.unit,
        unitPrice: companionPrice(material),
        quantity: 1,
        ...(type === "weight" ? { weight: amount } : { actualWeight: amount }),
      }];
    });

  const isColorSelected = (colorName: string) =>
    orderType === "weight"
      ? (colorWeights[colorName] ?? 0) > 0
      : (selectedColors[colorName] ?? 0) > 0;

  const hasCompanionForColor = (colorName: string) =>
    isColorSelected(colorName) &&
    companionMaterials.some((material) => Number(companionPercentages[colorName]?.[material.id] ?? 0) > 0);

  const commitCurrentEditorToPercentages = (
    currentPercentages: Record<string, Record<string, string>>,
    editor: {
      selectedMaterialId: string;
      mode: "all" | "per_color";
      allPercentage: string;
      perColorValues: Record<string, string>;
    }
  ) => {
    const materialId = editor.selectedMaterialId;
    const activeMat = companionMaterials.find((m) => m.id === materialId) ?? companionMaterials[0];
    const maxPct = Math.min(100, Math.max(0, activeMat?.maxPercentage ?? 100));

    const next = { ...currentPercentages };
    if (editor.mode === "all") {
      const val = editor.allPercentage.trim();
      const numVal = Math.min(maxPct, Number(val) || 0);
      selectedOrderColors.forEach((colorName) => {
        if (val && numVal > 0) {
          next[colorName] = {
            ...(next[colorName] ?? {}),
            [materialId]: String(numVal),
          };
        } else {
          if (next[colorName]) {
            delete next[colorName][materialId];
            if (Object.keys(next[colorName]).length === 0) delete next[colorName];
          }
        }
      });
    } else {
      selectedOrderColors.forEach((colorName) => {
        const val = (editor.perColorValues[colorName] ?? "").trim();
        const numVal = Math.min(maxPct, Number(val) || 0);
        if (val && numVal > 0) {
          next[colorName] = {
            ...(next[colorName] ?? {}),
            [materialId]: String(numVal),
          };
        } else {
          if (next[colorName]) {
            delete next[colorName][materialId];
            if (Object.keys(next[colorName]).length === 0) delete next[colorName];
          }
        }
      });
    }
    return next;
  };

  const handleSelectCompanionTab = (newMatId: string) => {
    if (!companionEditor || companionEditor.selectedMaterialId === newMatId) return;

    // 1. Commit current changes to state
    const updated = commitCurrentEditorToPercentages(companionPercentages, companionEditor);
    setCompanionPercentages(updated);

    // 2. Prepare values for the new companion material tab
    const perColorValues: Record<string, string> = {};
    let allSame = true;
    let firstVal: string | null = null;

    selectedOrderColors.forEach((c) => {
      const val = updated[c]?.[newMatId] ?? "";
      perColorValues[c] = val;
      if (firstVal === null) {
        firstVal = val;
      } else if (firstVal !== val) {
        allSame = false;
      }
    });

    const isAll = allSame && firstVal !== null && firstVal !== "";

    setCompanionEditor({
      selectedMaterialId: newMatId,
      mode: "all", // Default to all as required
      allPercentage: isAll ? (firstVal ?? "") : "",
      perColorValues,
    });
  };

  const handleSaveCompanionEditor = () => {
    if (!companionEditor) return;
    const updated = commitCurrentEditorToPercentages(companionPercentages, companionEditor);
    setCompanionPercentages(updated);
    setCompanionEditor(null);
  };

  const openCompanionEditor = (_colorName?: string, preferredMaterialId?: string) => {
    const chosenColors = selectedOrderColors;
    if (chosenColors.length === 0) {
      showToast("اختر لوناً وحدد الكمية أولاً لإضافة خامة مرافقة", "error");
      return;
    }

    const activeMaterial =
      (preferredMaterialId && companionMaterials.find((m) => m.id === preferredMaterialId)) ||
      companionMaterials[0];
    const materialId = activeMaterial?.id ?? "default";

    const perColorValues: Record<string, string> = {};
    let allSame = true;
    let firstVal: string | null = null;

    chosenColors.forEach((c) => {
      const val = companionPercentages[c]?.[materialId] ?? "";
      perColorValues[c] = val;
      if (firstVal === null) {
        firstVal = val;
      } else if (firstVal !== val) {
        allSame = false;
      }
    });

    const isAll = allSame && firstVal !== null && firstVal !== "";

    setCompanionEditor({
      selectedMaterialId: materialId,
      mode: "all", // Requirement 5: Default is always "all"
      allPercentage: isAll ? (firstVal ?? "") : "",
      perColorValues,
    });
  };

  const handleAddToCart = () => {
    if (isStaff) {
      completeAddToCart();
      return;
    }

    const selectedColorNames =
      orderType === "weight"
        ? Object.entries(colorWeights).filter(([_, weight]) => weight > 0).map(([colorName]) => colorName)
        : Object.entries(selectedColors).filter(([_, quantity]) => quantity > 0).map(([colorName]) => colorName);
    const withoutCompanion = selectedColorNames.filter((colorName) => !hasCompanionForColor(colorName));

    if (companionMaterials.length > 0 && withoutCompanion.length > 0) {
      const companionNames = companionMaterials.map((material) => material.name).join(" و");
      const colorNames = withoutCompanion.join("، ");
      Alert.alert(
        "الخامة المرافقة",
        `عادةً ما يتم طلب ${companionNames} مع ${product.name} للون ${colorNames}.\n\nاضغط على رمز السلسلة بجانب اللون لإضافة الخامة المرافقة.`,
        [
          { text: "المتابعة بدونها", style: "cancel", onPress: completeAddToCart },
          { text: "إضافة خامة مرافقة", onPress: () => openCompanionEditor(withoutCompanion[0]) },
        ]
      );
      return;
    }

    completeAddToCart();
  };

  const selectedOrderColors = orderType === "weight"
    ? Object.entries(colorWeights).filter(([_, weight]) => (weight ?? 0) > 0).map(([name]) => name)
    : Object.entries(selectedColors).filter(([_, quantity]) => (quantity ?? 0) > 0).map(([name]) => name);

  const getColorBaseAmount = (colorName: string): number => {
    if (orderType === "weight") {
      return colorWeights[colorName] ?? 0;
    }
    return (selectedColors[colorName] ?? 0) * (product.unit === "meter" ? 100 : 20);
  };
  const formatCompanionAmount = (amount: number) => {
    const rounded = Number(amount.toFixed(2));
    return Number.isFinite(rounded) ? String(rounded) : "0";
  };

  const onNotifyPress = (colorName: string) => {
    if (!user) {
      Alert.alert("تسجيل الدخول مطلوب", "سجّل الدخول ليصلك إشعار عند توفر اللون.", [
        { text: "إلغاء", style: "cancel" },
        { text: "تسجيل الدخول", onPress: () => router.push("/auth/login" as any) },
      ]);
      return;
    }
    const subscribed = restockAlerts.includes(restockKey(product.id, colorName));
    if (subscribed) {
      Alert.alert("إلغاء التنبيه", `هل تريد إلغاء تنبيه توفر اللون ${colorName}؟`, [
        { text: "تراجع", style: "cancel" },
        {
          text: "إلغاء التنبيه",
          style: "destructive",
          onPress: () => {
            toggleRestockAlert(product.id, colorName);
            showToast("تم إلغاء التنبيه");
          },
        },
      ]);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setRestockConfirmColor(colorName);
  };

  const confirmRestockAlert = () => {
    const colorName = restockConfirmColor;
    setRestockConfirmColor(null);
    if (!colorName) return;
    if (!restockAlerts.includes(restockKey(product.id, colorName))) {
      toggleRestockAlert(product.id, colorName);
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    showToast("سنبلغك فور توفر اللون");
  };

  // Flip the whole product between in stock / out of stock (same write as the
  // toggle in the admin products list).
  const toggleProductStock = async () => {
    if (stockBusy || !product) return;
    const nextInStock = !product.inStock;
    setStockBusy(true);
    try {
      await updateProductOne({ ...product, inStock: nextInStock });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setEditMenuVisible(false);
      showToast(nextInStock ? "المنتج متوفر الآن" : "تم تعيين المنتج: نفد المخزون");
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert("تعذّر الحفظ", "تأكد من اتصال الإنترنت ثم حاول مجدداً");
    } finally {
      setStockBusy(false);
    }
  };

  const openAdvancedEdit = () => {
    if (!product) return;
    setEditMenuVisible(false);
    router.push(`/admin/edit-product/${product.id}` as any);
  };

  const onEditorColorPress = (color: ColorOption) => {
    if (availabilityBusy) return;
    const isAvailable = color.available !== false;
    const waiting = restockWaiting[color.name] ?? 0;
    const message = isAvailable
      ? "اللون متوفر حالياً.\nعند جعله غير متوفر سيبقى ظاهراً للعملاء مع زر «أبلغني عند التوفر»."
      : waiting > 0
      ? `اللون غير متوفر حالياً.\n${waiting} عميل بانتظار توفره، وسيصلهم إشعار فور جعله متوفراً.`
      : "اللون غير متوفر حالياً.";
    Alert.alert(color.name, message, [
      { text: "إلغاء", style: "cancel" },
      {
        text: isAvailable ? "جعله غير متوفر" : "جعله متوفراً",
        style: isAvailable ? "destructive" : "default",
        onPress: async () => {
          setAvailabilityBusy(true);
          try {
            const notified = await setProductColorAvailability(product.id, color.name, !isAvailable);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            showToast(
              isAvailable
                ? `${color.name}: غير متوفر`
                : notified > 0
                ? stockStateOf(color.name).state.kind === "out"
                  ? `${color.name}: متوفر — المخزون نافد، سيصل الإشعار لـ ${notified} عميل عند توفره`
                  : `${color.name}: متوفر — سيصل الإشعار لـ ${notified} عميل`
                : `${color.name}: متوفر`
            );
          } catch {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            Alert.alert("تعذّر الحفظ", "تأكد من اتصال الإنترنت ثم حاول مجدداً");
          } finally {
            setAvailabilityBusy(false);
          }
        },
      },
    ]);
  };

  const renderUnavailableRow = (color: ColorOption, isLast: boolean, stockOut = false) => {
    const subscribed = restockAlerts.includes(restockKey(product.id, color.name));
    const waiting = restockWaiting[color.name] ?? 0;
    return (
      <View
        key={color.name}
        style={[
          styles.colorRow,
          { borderBottomColor: colors.border, borderBottomWidth: isLast ? 0 : 1 },
        ]}
      >
        <View style={styles.colorRowRight}>
          <View style={{ flexShrink: 1 }}>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={[styles.colorName, { color: colors.mutedForeground, fontFamily: "Cairo_500Medium", flex: 0 }]}>
              {color.name}
            </Text>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ color: colors.destructive, fontFamily: "Cairo_500Medium", fontSize: 11, textAlign: "right" }}>
              {stockOut && isStaff ? staffOutText(stockStateOf(color.name).reason) : "غير متوفر حالياً"}
            </Text>
            {renderStockDetailsButton(color.name)}
          </View>
          {canEditProducts ? (
            waiting > 0 ? (
              <Pressable
                onPress={() => setWaitingListColor(color.name)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={`عرض المنتظرين للون ${color.name}`}
                style={({ pressed }) => [
                  styles.waitingBadge,
                  { backgroundColor: colors.gold + "18", borderColor: colors.gold + "44", opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Icon name="bell" size={12} color={colors.gold} />
                <Text style={{ color: colors.gold, fontFamily: "Cairo_700Bold", fontSize: 11 }}>
                  {waiting} بانتظاره
                </Text>
              </Pressable>
            ) : null
          ) : !isStaff ? (
            <Pressable
              onPress={() => onNotifyPress(color.name)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={subscribed ? `إلغاء تنبيه اللون ${color.name}` : `أبلغني عند توفر اللون ${color.name}`}
              style={({ pressed }) => [
                styles.notifyBtn,
                subscribed
                  ? { backgroundColor: colors.success + "18", borderColor: colors.success + "66" }
                  : { backgroundColor: colors.gold + "14", borderColor: colors.gold + "66" },
                { opacity: pressed ? 0.7 : 1 },
              ]}
            >
              <Icon name={subscribed ? "check" : "bell"} size={13} color={subscribed ? colors.success : colors.gold} />
              <Text
                maxFontSizeMultiplier={1.15}
                style={{ color: subscribed ? colors.success : colors.gold, fontFamily: "Cairo_700Bold", fontSize: 11 }}
              >
                {subscribed ? "سنبلغك" : "أبلغني عند التوفر"}
              </Text>
            </Pressable>
          ) : null}
          <View style={{ flex: 1 }} />
          <Pressable
            onPress={canEditProducts ? () => onEditorColorPress(color) : undefined}
            disabled={!canEditProducts}
            style={styles.colorRing}
          >
            <View
              style={[
                styles.colorSwatch,
                {
                  backgroundColor: color.hex,
                  borderColor: colors.border,
                  borderWidth: color.hex === "#FFFFFF" || color.hex === "#FEFEFE" ? 1 : 0,
                  opacity: 0.35,
                },
              ]}
            />
          </Pressable>
        </View>
      </View>
    );
  };

  const stockStateOf = (colorName: string): ColorStockInfo =>
    colorStockInfo(muhtasebStock, product, settings, colorName);

  const staffOutText = (reason: ColorStockInfo["reason"]) =>
    reason === "no_color_code" ? "غير متوفر — لا يوجد كود لون"
    : reason === "not_in_muhtaseb" ? "غير متوفر — الكود غير موجود في المحتسب"
    : reason === "below_min" ? "غير متوفر — الباقي أقل من الحد الأدنى"
    : reason === "sold_out" ? "غير متوفر — نفد في المحتسب"
    : "غير متوفر حالياً";

  const fmtKg = (v: number | null | undefined) =>
    v == null || !Number.isFinite(v) ? "—" : String(Math.round(v * 10) / 10);

  const showStockDetails = (colorName: string) => {
    const info = stockStateOf(colorName);
    const unit = product.unit === "meter" ? "متر" : "كيلو";
    const lines: string[] = [];
    lines.push(`كود الخامة: ${info.fabricCode || "—"}`);
    lines.push(`كود اللون: ${info.colorCode || "لا يوجد"}`);
    if (info.code) lines.push(`كود المادة: ${info.code}`);
    if (!muhtasebStock.active) {
      lines.push("", "المخزون غير مفعّل الآن: الوسيط متوقف أو لم يحدّث المخزون منذ أكثر من 15 دقيقة، والتطبيق يعمل بدون حدود.");
    } else if (info.reason === "no_color_code") {
      lines.push("", "اللون ليس له كود، فيظهر للعملاء «غير متوفر» مع زر «أبلغني».");
    } else if (info.reason === "not_in_muhtaseb") {
      lines.push("", "هذا الكود غير موجود في المحتسب، فيظهر للعملاء «غير متوفر» مع زر «أبلغني». تأكد من الكود إن كان اللون موجوداً فعلاً.");
    } else if (info.doc) {
      if (info.doc.muhtasebName) lines.push(`الاسم في المحتسب: ${info.doc.muhtasebName}`);
      lines.push(
        "",
        `الرصيد الحقيقي: ${fmtKg(info.doc.stockKg)} ${unit}`,
        `محجوز لطلبات لم تُجهز: ${fmtKg(info.doc.reservedKg)} ${unit}`,
        `المتاح بعد الحجز: ${fmtKg(info.doc.availableKg)} ${unit}`,
        `احتياطي لا يُباع من التطبيق: ${STOCK_KEEP} ${unit}`,
        `المتاح للبيع من التطبيق: ${fmtKg(info.sellable)} ${unit}`,
        `أقل كمية يمكن طلبها: ${fmtKg(info.minOrder)} ${unit}`,
      );
    }
    const status =
      !info.managed ? "حسب التوفر اليدوي"
      : info.state.kind === "out" ? staffOutText(info.reason)
      : info.state.kind === "low" ? `متوفر — يظهر للعميل «باقي ${info.state.left} ${unit} فقط»`
      : "متوفر";
    lines.push("", `الحالة: ${status}`);
    if (muhtasebStock.syncedAt) {
      const t = new Date(muhtasebStock.syncedAt);
      if (!isNaN(t.getTime())) lines.push(`آخر تحديث: ${t.toLocaleString("ar-EG")}`);
    }
    Alert.alert(`تفاصيل المخزون — ${colorName}`, lines.join("\n"));
  };

  // Staff with view_warehouses only, and only for products linked to «المحتسب».
  const renderStockDetailsButton = (colorName: string) => {
    if (!canViewStock || !String(product.muhtasebCode ?? "").trim()) return null;
    return (
      <Pressable
        onPress={() => showStockDetails(colorName)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`تفاصيل مخزون اللون ${colorName}`}
        style={({ pressed }) => [
          styles.waitingBadge,
          { alignSelf: "flex-end", marginTop: 2, backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.7 : 1 },
        ]}
      >
        <Icon name="info" size={12} color={colors.mutedForeground} />
        <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_700Bold", fontSize: 11 }}>تفاصيل</Text>
      </Pressable>
    );
  };

  const renderColorName = (color: ColorOption) => {
    const st = stockStateOf(color.name).state;
    const unit = product.unit === "meter" ? "متر" : "كيلو";
    const line =
      st.kind === "low" ? `باقي ${st.left} ${unit} فقط`
      : st.kind === "out" ? "نفد المخزون"
      : null;
    return (
      <View style={{ flex: 1, flexShrink: 1 }}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={[styles.colorName, { color: colors.foreground, fontFamily: "Cairo_500Medium", flex: 0 }]}>
          {color.name}
        </Text>
        {line ? (
          <Text numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ color: st.kind === "out" ? colors.destructive : colors.gold, fontFamily: "Cairo_500Medium", fontSize: 11, textAlign: "right" }}>
            {line}
          </Text>
        ) : null}
        {st.kind === "out" && canEditProducts && (restockWaiting[color.name] ?? 0) > 0 ? (
          <Pressable
            onPress={() => setWaitingListColor(color.name)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`عرض المنتظرين للون ${color.name}`}
            style={({ pressed }) => [
              styles.waitingBadge,
              { alignSelf: "flex-end", marginTop: 2, backgroundColor: colors.gold + "18", borderColor: colors.gold + "44", opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <Icon name="bell" size={12} color={colors.gold} />
            <Text style={{ color: colors.gold, fontFamily: "Cairo_700Bold", fontSize: 11 }}>
              {restockWaiting[color.name]} بانتظاره
            </Text>
          </Pressable>
        ) : null}
        {renderStockDetailsButton(color.name)}
      </View>
    );
  };

  const colorsSection = (
    <View style={styles.colorsSection}>
      <View
        style={[
          styles.colorsDropdown,
          {
            backgroundColor: colors.surface,
            borderColor: colors.gold,
            borderRadius: colors.radius - 4,
          },
        ]}
      >
        <Icon name="layers" size={18} color={colors.gold} />
        <Text style={[styles.dropdownText, { color: colors.foreground, fontFamily: "Cairo_500Medium" }]}>
          {orderType === "weight"
            ? weightColorCount > 0
              ? `${weightColorCount} لون — ${totalWeight} ${unitLabel}`
              : "اختر الألوان والوزن"
            : selectedColorCount > 0
            ? `${selectedColorCount} لون مختار`
            : "اختر الألوان"}
        </Text>
      </View>

      {canEditProducts && (
        <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 11, textAlign: "right" }}>
          اضغط على دائرة اللون لتغيير حالة توفره
        </Text>
      )}

      <View
        style={[
          styles.colorsList,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: colors.radius - 4 },
        ]}
      >
        {displayColors.map((color, idx) => {
            const isLast = idx === displayColors.length - 1;

            if (color.available === false) {
              return renderUnavailableRow(color, isLast);
            }

            // Everyone (customers and staff) sees a stock-out colour the same way.
            if (stockStateOf(color.name).state.kind === "out") {
              return renderUnavailableRow(color, isLast, true);
            }

            if (orderType === "weight") {
              const w = colorWeights[color.name] ?? 0;
              return (
                <View
                  key={color.name}
                  style={[
                    styles.colorRow,
                    { borderBottomColor: colors.border, borderBottomWidth: isLast ? 0 : 1 },
                  ]}
                >
                  <View style={styles.colorRowLeft}>
                    <AppTextInput
                      maxFontSizeMultiplier={1.15}
                      style={[styles.weightInput, {
                        width: weightInputWidth,
                        color: w > 0 ? colors.gold : colors.mutedForeground,
                        backgroundColor: colors.input,
                        borderColor: w > 0 ? colors.gold + "55" : colors.border,
                        fontFamily: "Cairo_700Bold",
                      }]}
                      value={weightTexts[color.name] !== undefined ? weightTexts[color.name] : (w > 0 ? String(w) : "")}
                      placeholder="0"
                      placeholderTextColor={colors.mutedForeground}
                      keyboardType="decimal-pad"
                      textAlign="center"
                      onChangeText={(text) => {
                        if (!/^\d*\.?\d*$/.test(text)) return;
                        setWeightTexts((prev) => ({ ...prev, [color.name]: text }));
                        if (text === "" || text === "0" || text === "0.") {
                          setColorWeights((prev) => {
                            const next = { ...prev };
                            delete next[color.name];
                            return next;
                          });
                          return;
                        }
                        const val = parseFloat(text);
                        if (!isNaN(val) && val > 0) {
                          setColorWeights((prev) => ({ ...prev, [color.name]: val }));
                        }
                      }}
                      onBlur={() => setWeightTexts((prev) => { const n = { ...prev }; delete n[color.name]; return n; })}
                    />
                  </View>
                  <View style={styles.colorRowRight}>
                    {renderColorName(color)}
                     {companionMaterials.length > 0 && (
                       <Pressable
                         onPress={() => openCompanionEditor(color.name)}
                         disabled={w <= 0}
                         hitSlop={6}
                         accessibilityRole="button"
                         accessibilityLabel={`إضافة خامة مرافقة للون ${color.name}`}
                         style={[
                           styles.companionChainButton,
                           {
                             borderColor: hasCompanionForColor(color.name) ? colors.success : colors.border,
                             backgroundColor: hasCompanionForColor(color.name) ? colors.success + "18" : colors.surface,
                             opacity: w > 0 ? 1 : 0.45,
                           },
                         ]}
                       >
                         <Icon
                           name="link"
                           size={16}
                           color={hasCompanionForColor(color.name) ? colors.success : colors.mutedForeground}
                         />
                       </Pressable>
                     )}
                    <Pressable
                      onPress={() => (canEditProducts ? onEditorColorPress(color) : addColorWeight(color.name))}
                      style={[styles.colorRing, w > 0 && { borderColor: colors.gold }]}
                    >
                      <View
                        style={[
                          styles.colorSwatch,
                          {
                            backgroundColor: color.hex,
                            borderColor: colors.border,
                            borderWidth: color.hex === "#FFFFFF" || color.hex === "#FEFEFE" ? 1 : 0,
                          },
                        ]}
                      />
                    </Pressable>
                  </View>
                </View>
              );
            }

            const qty = selectedColors[color.name] ?? 0;
            return (
              <View
                key={color.name}
                style={[
                  styles.colorRow,
                  { borderBottomColor: colors.border, borderBottomWidth: isLast ? 0 : 1 },
                ]}
              >
                <View style={styles.colorRowLeft}>
                  <Pressable
                    onPress={() => addColorPiece(color.name)}
                    style={[styles.qtyBtn, { backgroundColor: colors.gold }]}
                  >
                    <Icon name="plus" size={14} color={colors.background} />
                  </Pressable>
                  {qty > 0 ? (
                    <>
                      <Text style={[styles.qtyText, { color: colors.foreground, fontFamily: "Cairo_700Bold" }]}>
                        {qty}
                      </Text>
                      <Pressable
                        onPress={() => removeColorPiece(color.name)}
                        style={[styles.qtyBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
                      >
                        <Icon name="minus" size={14} color={colors.gold} />
                      </Pressable>
                    </>
                  ) : null}
                </View>
                <View style={styles.colorRowRight}>
                  {renderColorName(color)}
                  {companionMaterials.length > 0 && (
                    <Pressable
                      onPress={() => openCompanionEditor(color.name)}
                      disabled={qty <= 0}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={`إضافة خامة مرافقة للون ${color.name}`}
                      style={[
                        styles.companionChainButton,
                        {
                          borderColor: hasCompanionForColor(color.name) ? colors.success : colors.border,
                          backgroundColor: hasCompanionForColor(color.name) ? colors.success + "18" : colors.surface,
                          opacity: qty > 0 ? 1 : 0.45,
                        },
                      ]}
                    >
                      <Icon
                        name="link"
                        size={16}
                        color={hasCompanionForColor(color.name) ? colors.success : colors.mutedForeground}
                      />
                    </Pressable>
                  )}
                  <Pressable
                    onPress={() => (canEditProducts ? onEditorColorPress(color) : addColorPiece(color.name))}
                    style={[styles.colorRing, qty > 0 && { borderColor: colors.gold }]}
                  >
                    <View
                      style={[
                        styles.colorSwatch,
                        {
                          backgroundColor: color.hex,
                          borderColor: colors.border,
                          borderWidth: color.hex === "#FFFFFF" || color.hex === "#FEFEFE" ? 1 : 0,
                        },
                      ]}
                    />
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>

      {orderType === "weight" && totalWeight > 0 && (
        <View
          style={[
            styles.weightTotalBox,
            { backgroundColor: colors.gold + "11", borderColor: colors.gold + "33", borderRadius: colors.radius - 4 },
          ]}
        >
          <Text style={[styles.weightTotalLabel, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}>
            إجمالي الوزن
          </Text>
          <Text style={[styles.weightTotalValue, { color: colors.gold, fontFamily: "Cairo_700Bold" }]}>
            {totalWeight} {unitLabel}
          </Text>
          <Text style={[styles.weightTotalPrice, { color: colors.gold, fontFamily: "Cairo_600SemiBold" }]}>
            ≈ {(displayPrice * totalWeight).toFixed(0)} ج.م
          </Text>
        </View>
      )}
    </View>
  );

  const addBtnLabel =
    orderType === "weight"
      ? weightColorCount > 0 && totalWeight > 0
        ? `إضافة للسلة — ${(displayPrice * totalWeight).toFixed(0)} ج.م`
        : "حدد المطلوب من كل لون"
      : totalPieces > 0
      ? `إضافة ${totalPieces} أثواب للسلة`
      : "اختر الألوان والكميات";

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <GoldHeader
        title={product.name}
        subtitle={product.category}
        onBack={confirmLeave}
        rightElement={
          <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 14 }}>
            {canEditProducts ? (
              <Pressable
                onPress={() => setEditMenuVisible(true)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="تعديل المنتج"
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, padding: 4 })}
              >
                <Icon name="edit-2" size={21} color={colors.gold} />
              </Pressable>
            ) : null}
            {user ? (
              <Pressable
                onPress={() => toggleFavorite(product.id)}
                hitSlop={8}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, padding: 4 })}
              >
                <Icon
                  name="heart"
                  size={22}
                  color={favorites.includes(product.id) ? "#E74C3C" : colors.foreground}
                />
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => router.push("/cart")}
              hitSlop={8}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, padding: 4 })}
            >
              <Animated.View style={{ transform: [{ scale: cartPulse }] }}>
                <Icon name="shopping-cart" size={22} color={colors.foreground} />
                {cartCount > 0 && (
                  <View
                    style={{
                      position: "absolute",
                      top: -6,
                      left: -8,
                      minWidth: 16,
                      height: 16,
                      borderRadius: 8,
                      paddingHorizontal: 3,
                      backgroundColor: "#E74C3C",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: "#fff", fontSize: 9, fontFamily: "Cairo_700Bold" }}>
                      {cartCount > 9 ? "9+" : cartCount}
                    </Text>
                  </View>
                )}
              </Animated.View>
            </Pressable>
          </View>
        }
      />

      <KeyboardAwareScroll
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: bottomPad + 100 }]}
        keyboardShouldPersistTaps="handled"
        androidBehavior="height"
        bottomOffset={120}
      >
        {product.images && product.images.length > 0 ? (
          <View style={[styles.imageCarousel, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <ScrollView
              ref={imgScrollRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onMomentumScrollEnd={(e) => {
                const offset = e.nativeEvent.contentOffset.x;
                const idx = Math.round(offset / imgWidth);
                setImgIdx(idx);
              }}
              style={{ flex: 1, height: 220 }}
            >
              {product.images.map((uri, i) => (
                <Pressable
                  key={i}
                  onPress={() => {
                    setViewerIdx(i);
                    setViewerVisible(true);
                  }}
                >
                  <ExpoImage
                    source={{ uri }}
                    style={{ width: imgWidth, height: 220 }}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={150}
                  />
                </Pressable>
              ))}
            </ScrollView>
            {product.images.length > 1 && (
              <View style={styles.imageDots} pointerEvents="none">
                {product.images.map((_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.imageDot,
                      { backgroundColor: i === imgIdx ? colors.gold : "rgba(255,255,255,0.5)" },
                    ]}
                  />
                ))}
              </View>
            )}
          </View>
        ) : (
          <View style={[styles.imagePlaceholder, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Icon name="layers" size={60} color={colors.goldDark} />
            <Text style={[styles.category, { color: colors.gold, fontFamily: "Cairo_500Medium" }]}>
              {product.category}
            </Text>
          </View>
        )}

        <View style={styles.priceSection}>
          <View>
            <Text
              style={[styles.priceLabel, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}
            >
              {user?.role === "merchant" ? "سعر الجملة" : "السعر"}
            </Text>
            {onOffer ? (
              <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <Text style={[styles.price, { color: colors.gold, fontFamily: "Cairo_700Bold" }]}>
                  {displayPrice} ج.م / {product.unit === "kilo" ? "كيلو" : "متر"}
                </Text>
                <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_500Medium", fontSize: 16, textDecorationLine: "line-through" }}>
                  {product.retailPrice} ج.م
                </Text>
                <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: "#27AE60", paddingHorizontal: 9, paddingVertical: 3, borderRadius: 20 }}>
                  <Icon name="tag" size={12} color="#fff" />
                  <Text style={{ color: "#fff", fontFamily: "Cairo_700Bold", fontSize: 11 }}>خصم {discountPercent(product)}%</Text>
                </View>
              </View>
            ) : (
              <Text style={[styles.price, { color: colors.gold, fontFamily: "Cairo_700Bold" }]}>
                {displayPrice} ج.م / {product.unit === "kilo" ? "كيلو" : "متر"}
              </Text>
            )}
          </View>
          {product.description && (
            <Text
              style={[styles.desc, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}
            >
              {product.description}
            </Text>
          )}
        </View>

        {(product.width != null || product.gsm != null || (product.composition?.length ?? 0) > 0) && (
          <View style={[styles.section, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground, fontFamily: "Cairo_700Bold" }]}>
              مواصفات القماش
            </Text>
            <View style={{ gap: 10 }}>
              {product.width != null && (
                <View style={styles.specLine}>
                  <Text style={[styles.specLabel, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}>العرض</Text>
                  <Text style={[styles.specValue, { color: colors.foreground, fontFamily: "Cairo_600SemiBold" }]}>{product.width} سم</Text>
                </View>
              )}
              {product.gsm != null && (
                <View style={styles.specLine}>
                  <Text style={[styles.specLabel, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}>المقطع (GSM)</Text>
                  <Text style={[styles.specValue, { color: colors.foreground, fontFamily: "Cairo_600SemiBold" }]}>{product.gsm} جم/م²</Text>
                </View>
              )}
              {product.unit === "kilo" && metersPerKg(product.gsm, product.width) != null && (
                <View style={styles.specLine}>
                  <Text style={[styles.specLabel, { color: colors.gold, fontFamily: "Cairo_500Medium" }]}>المدّ</Text>
                  <Text style={[styles.specValue, { color: colors.gold, fontFamily: "Cairo_700Bold" }]}>
                    ≈ {(metersPerKg(product.gsm, product.width) as number).toFixed(1)} متر للكيلو
                  </Text>
                </View>
              )}
              {(product.composition?.length ?? 0) > 0 && (
                <View style={[styles.specLine, { alignItems: "flex-start" }]}>
                  <Text style={[styles.specLabel, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}>التركيب</Text>
                  <View style={{ flex: 1, flexDirection: "row-reverse", flexWrap: "wrap", gap: 6, justifyContent: "flex-start" }}>
                    {product.composition!.map((c, i) => (
                      <View key={i} style={{ flexDirection: "row-reverse", alignItems: "center", gap: 4, backgroundColor: colors.gold + "18", borderColor: colors.gold + "44", borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14 }}>
                        <Text style={{ color: colors.gold, fontFamily: "Cairo_700Bold", fontSize: 12 }}>{c.percent}%</Text>
                        <Text style={{ color: colors.foreground, fontFamily: "Cairo_500Medium", fontSize: 12 }}>{c.yarn}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </View>
          </View>
        )}

        {!product.inStock && (
          <View
            style={[
              styles.outOfStockBanner,
              { backgroundColor: "#C0392B22", borderColor: "#C0392B66" },
            ]}
          >
            <Icon name="x-circle" size={20} color="#C0392B" />
            <Text style={[styles.outOfStockBannerText, { fontFamily: "Cairo_700Bold" }]}>
              هذا المنتج نفذ من المخزون
            </Text>
          </View>
        )}

        {product.inStock && (
        <View
          style={[
            styles.section,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text
            style={[styles.sectionTitle, { color: colors.foreground, fontFamily: "Cairo_700Bold" }]}
          >
            طريقة الطلب
          </Text>
          <View style={styles.orderTypeRow}>
            <Pressable
              onPress={() => setOrderType("pieces")}
              style={({ pressed }) => [
                styles.typeBtn,
                {
                  flex: 1,
                  backgroundColor: orderType === "pieces" ? colors.gold : colors.surface,
                  borderColor: orderType === "pieces" ? colors.gold : colors.border,
                  borderRadius: colors.radius - 4,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.typeBtnText,
                  {
                    color: orderType === "pieces" ? colors.background : colors.foreground,
                    fontFamily: orderType === "pieces" ? "Cairo_600SemiBold" : "Cairo_400Regular",
                  },
                ]}
              >
                ثوب
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                if (orderType === "pieces") {
                  setCompanionPercentages({});
                }
                setOrderType("weight");
              }}
              style={({ pressed }) => [
                styles.typeBtn,
                {
                  flex: 1,
                  backgroundColor: orderType === "weight" ? colors.gold : colors.surface,
                  borderColor: orderType === "weight" ? colors.gold : colors.border,
                  borderRadius: colors.radius - 4,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.typeBtnText,
                  {
                    color: orderType === "weight" ? colors.background : colors.foreground,
                    fontFamily: orderType === "weight" ? "Cairo_600SemiBold" : "Cairo_400Regular",
                  },
                ]}
              >
                {product.unit === "kilo" ? "وزن" : "أمتار"}
              </Text>
            </Pressable>
          </View>

          {colorsSection}
          {orderType === "pieces" && totalPieces > 0 && (
            <View
              style={[
                styles.piecesNote,
                {
                  backgroundColor: colors.gold + "11",
                  borderColor: colors.gold + "33",
                  borderRadius: colors.radius - 4,
                },
              ]}
            >
              <Icon name="info" size={14} color={colors.gold} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={[styles.piecesNoteText, { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" }]}
                >
                  {product.unit === "meter" ? "الأمتار التقديرية" : "الوزن التقديري"}: {totalPieces * (product.unit === "meter" ? 100 : 20)} {product.unit === "meter" ? "متر" : "كغ"} — السعر التقديري: ≈ {totalPieces * (product.unit === "meter" ? 100 : 20) * displayPrice} ج.م
                </Text>
                <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 11 }}>
                  ({product.unit === "meter" ? "100 متر" : "20 كغ"} لكل ثوب)
                </Text>
              </View>
            </View>
          )}
        </View>
        )}
      </KeyboardAwareScroll>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: colors.background,
            borderTopColor: colors.border,
            paddingBottom: bottomPad,
            bottom: 0,
            left: 0,
            right: 0,
            position: "absolute",
          },
        ]}
      >
        {product.inStock ? (
          <GoldButton
            label={addBtnLabel}
            onPress={handleAddToCart}
            style={{ flex: 1 }}
            size="lg"
          />
        ) : (
          <View style={[styles.outOfStockFooterBtn, { backgroundColor: "#C0392B22", borderColor: "#C0392B66" }]}>
            <Icon name="x-circle" size={18} color="#C0392B" />
            <Text style={[styles.outOfStockFooterText, { fontFamily: "Cairo_700Bold" }]}>
              غير متوفر — نفذ المخزون
            </Text>
          </View>
        )}
      </View>

      <Modal
        visible={companionEditor !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          Keyboard.dismiss();
          setCompanionEditor(null);
        }}
      >
        <KeyboardAvoidingView
          behavior={undefined}
          style={[
            styles.companionModalBackdrop,
            keyboardHeight > 0 && {
              justifyContent: "flex-end",
              paddingBottom: keyboardHeight + 8,
              paddingTop: 8,
            },
          ]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              Keyboard.dismiss();
              setCompanionEditor(null);
            }}
            accessibilityLabel="إغلاق بطاقة الخامة المرافقة"
          />
          <View
            style={[
              styles.companionModalCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                maxHeight:
                  keyboardHeight > 0
                    ? Math.min(windowHeight - keyboardHeight - 20, 520)
                    : Math.min(windowHeight * 0.88, 640),
                flexShrink: 1,
              },
            ]}
          >
            {/* Header */}
            <View style={styles.companionModalHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 6 }}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.companionModalTitle,
                      { color: colors.foreground, fontFamily: "Cairo_700Bold" },
                    ]}
                  >
                    الخامة المرافقة
                  </Text>
                  {companionMaterials.length === 1 && (
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={{
                        color: colors.isDark ? colors.goldLight : colors.gold,
                        fontFamily: "Cairo_700Bold",
                        fontSize: 16,
                        flexShrink: 1,
                        textAlign: "right",
                      }}
                    >
                      : {companionMaterials[0].name}
                    </Text>
                  )}
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.companionModalSubtitle,
                    { color: colors.mutedForeground, fontFamily: "Cairo_400Regular" },
                  ]}
                >
                  ادخل نسبة كل لون من الخامة المرافقة
                </Text>
              </View>
              <Pressable
                onPress={() => setCompanionEditor(null)}
                hitSlop={10}
                style={[styles.companionModalClose, { backgroundColor: colors.surface }]}
              >
                <Icon name="x" size={18} color={colors.mutedForeground} />
              </Pressable>
            </View>

            {/* Multiple Companion Materials Tabs (Point 7) */}
            {companionMaterials.length > 1 && companionEditor && (
              <View style={[styles.companionTabsContainer, { borderColor: colors.border }]}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.companionTabsContent}
                >
                  {companionMaterials.map((mat) => {
                    const isSelected = mat.id === companionEditor.selectedMaterialId;
                    const hasVal = selectedOrderColors.some((c) => {
                      if (isSelected) {
                        if (companionEditor.mode === "all") {
                          return Number(companionEditor.allPercentage || 0) > 0;
                        }
                        return Number(companionEditor.perColorValues[c] || 0) > 0;
                      }
                      return Number(companionPercentages[c]?.[mat.id] || 0) > 0;
                    });
                    return (
                      <Pressable
                        key={mat.id}
                        onPress={() => handleSelectCompanionTab(mat.id)}
                        style={[
                          styles.companionTabItem,
                          {
                            backgroundColor: isSelected ? colors.gold : colors.surface,
                            borderColor: isSelected ? colors.gold : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.companionTabItemText,
                            {
                              color: isSelected ? "#000" : colors.foreground,
                              fontFamily: isSelected ? "Cairo_700Bold" : "Cairo_500Medium",
                            },
                          ]}
                        >
                          {mat.name} {hasVal ? "✓" : ""}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Active Material Options & Inputs */}
            {(() => {
              if (!companionEditor) return null;
              const activeMaterial =
                companionMaterials.find((m) => m.id === companionEditor.selectedMaterialId) ??
                companionMaterials[0];
              const maxPct = Math.min(100, Math.max(0, activeMaterial?.maxPercentage ?? 100));

              return (
                <>
                  {/* Two Options at the top (Point 6: جميع الألوان المحددة / تحديد ألوان معينة) */}
                  <View style={{ gap: 10 }}>
                    {/* Option 1: جميع الألوان المحددة */}
                    <View
                      style={[
                        styles.companionOptionBox,
                        {
                          backgroundColor:
                            companionEditor.mode === "all" ? colors.gold + "14" : colors.surface,
                          borderColor:
                            companionEditor.mode === "all" ? colors.gold : colors.border,
                        },
                      ]}
                    >
                      <Pressable
                        onPress={() => setCompanionEditor((c) => (c ? { ...c, mode: "all" } : c))}
                        style={{ flex: 1, flexDirection: "row-reverse", alignItems: "center", gap: 8 }}
                      >
                        <View
                          style={[
                            styles.radioCircle,
                            {
                              borderColor:
                                companionEditor.mode === "all" ? colors.gold : colors.mutedForeground,
                            },
                          ]}
                        >
                          {companionEditor.mode === "all" && (
                            <View style={[styles.radioInner, { backgroundColor: colors.gold }]} />
                          )}
                        </View>
                        <Text
                          style={{
                            color: colors.foreground,
                            fontFamily: "Cairo_700Bold",
                            fontSize: 14,
                          }}
                        >
                          جميع الألوان المحددة
                        </Text>
                      </Pressable>

                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <AppTextInput
                            value={companionEditor.allPercentage}
                            onFocus={() => {
                              if (companionEditor.mode !== "all") {
                                setCompanionEditor((c) => (c ? { ...c, mode: "all" } : c));
                              }
                            }}
                            onChangeText={(value) => {
                              if (!/^\d*([.]\d*)?$/.test(value)) return;
                              const num = Number(value);
                              const nextVal =
                                value !== "" && Number.isFinite(num) && num > maxPct
                                  ? String(maxPct)
                                  : value;
                              setCompanionEditor((c) =>
                                c ? { ...c, mode: "all", allPercentage: nextVal } : c
                              );
                            }}
                            keyboardType="decimal-pad"
                            placeholder="0"
                            placeholderTextColor={colors.mutedForeground}
                            textAlign="center"
                            textAlignVertical="center"
                            style={[
                              styles.companionRowInput,
                              {
                                color: colors.foreground,
                                backgroundColor: colors.input,
                                borderColor: colors.border,
                              },
                            ]}
                          />
                          <Text
                            style={{
                              color: colors.mutedForeground,
                              fontFamily: "Cairo_600SemiBold",
                              fontSize: 14,
                            }}
                          >
                            %
                          </Text>
                        </View>
                    </View>

                    {/* Option 2: تحديد ألوان معينة */}
                    <Pressable
                      onPress={() => setCompanionEditor((c) => (c ? { ...c, mode: "per_color" } : c))}
                      style={[
                        styles.companionOptionBox,
                        {
                          backgroundColor:
                            companionEditor.mode === "per_color" ? colors.gold + "14" : colors.surface,
                          borderColor:
                            companionEditor.mode === "per_color" ? colors.gold : colors.border,
                        },
                      ]}
                    >
                      <View
                        style={{ flex: 1, flexDirection: "row-reverse", alignItems: "center", gap: 8 }}
                      >
                        <View
                          style={[
                            styles.radioCircle,
                            {
                              borderColor:
                                companionEditor.mode === "per_color"
                                  ? colors.gold
                                  : colors.mutedForeground,
                            },
                          ]}
                        >
                          {companionEditor.mode === "per_color" && (
                            <View style={[styles.radioInner, { backgroundColor: colors.gold }]} />
                          )}
                        </View>
                        <Text
                          style={{
                            color: colors.foreground,
                            fontFamily: "Cairo_700Bold",
                            fontSize: 14,
                          }}
                        >
                          تحديد ألوان معينة
                        </Text>
                      </View>
                    </Pressable>
                  </View>

                  {/* Per-color list (Option 2) */}
                  {companionEditor.mode === "per_color" && (
                    <ScrollView
                      ref={perColorScrollRef}
                      style={{
                        maxHeight: keyboardHeight > 0 ? 170 : 250,
                        flexShrink: 1,
                        minHeight: 60,
                      }}
                      contentContainerStyle={{ gap: 4, paddingVertical: 2 }}
                      nestedScrollEnabled={true}
                      keyboardShouldPersistTaps="handled"
                      keyboardDismissMode="on-drag"
                      showsVerticalScrollIndicator={true}
                    >
                      {selectedOrderColors.map((colorName, colorIdx) => {
                        const color = product.colors.find((item) => item.name === colorName);
                        const pctVal = companionEditor.perColorValues[colorName] ?? "";
                        const pct = Math.min(maxPct, Number(pctVal) || 0);
                        const colorWeight = (getColorBaseAmount(colorName) * pct) / 100;

                        return (
                          <View
                            key={colorName}
                            style={[styles.companionColorRow, { borderBottomColor: colors.border }]}
                          >
                            {/* Physical Left: Color Swatch + Name */}
                            <View style={styles.companionColorRowLeft}>
                              <View
                                style={[
                                  styles.colorSwatch,
                                  {
                                    width: 18,
                                    height: 18,
                                    borderRadius: 9,
                                    backgroundColor: color?.hex ?? "#ccc",
                                    borderColor: colors.border,
                                    borderWidth:
                                      color?.hex === "#FFFFFF" || color?.hex === "#FEFEFE" ? 1 : 0,
                                  },
                                ]}
                              />
                              <Text
                                numberOfLines={1}
                                style={[
                                  styles.companionColorRowName,
                                  { color: colors.foreground, fontFamily: "Cairo_600SemiBold" },
                                ]}
                              >
                                {colorName}
                              </Text>
                            </View>

                            {/* Physical Right: Weight + Percentage Input + % */}
                            <View style={styles.companionColorRowRight}>
                              {colorWeight > 0 ? (
                                <Text
                                  style={[
                                    styles.companionColorRowWeight,
                                    { color: colors.success, fontFamily: "Cairo_700Bold" },
                                  ]}
                                >
                                  {formatCompanionAmount(colorWeight)} كغ
                                </Text>
                              ) : null}
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                                <AppTextInput
                                  value={pctVal}
                                  onFocus={() => {
                                    setTimeout(() => {
                                      perColorScrollRef.current?.scrollTo({
                                        y: Math.max(0, colorIdx * 54),
                                        animated: true,
                                      });
                                    }, 120);
                                  }}
                                  onChangeText={(value) => {
                                    if (!/^\d*([.]\d*)?$/.test(value)) return;
                                    const num = Number(value);
                                    const nextVal =
                                      value !== "" && Number.isFinite(num) && num > maxPct
                                        ? String(maxPct)
                                        : value;
                                    setCompanionEditor((c) =>
                                      c
                                        ? {
                                            ...c,
                                            perColorValues: {
                                              ...c.perColorValues,
                                              [colorName]: nextVal,
                                            },
                                          }
                                        : c
                                    );
                                  }}
                                  keyboardType="decimal-pad"
                                  placeholder="0"
                                  placeholderTextColor={colors.mutedForeground}
                                  textAlign="center"
                                  textAlignVertical="center"
                                        style={[
                                    styles.companionRowInput,
                                    {
                                      color: colors.foreground,
                                      backgroundColor: colors.input,
                                      borderColor: colors.border,
                                    },
                                  ]}
                                />
                                <Text
                                  style={{
                                    color: colors.mutedForeground,
                                    fontFamily: "Cairo_600SemiBold",
                                    fontSize: 14,
                                  }}
                                >
                                  %
                                </Text>
                              </View>
                            </View>
                          </View>
                        );
                      })}
                    </ScrollView>
                  )}

                  {/* Total Weight at the bottom (Point 4) */}
                  <View style={[styles.companionTotalRow, { borderTopColor: colors.border }]}>
                    <Text
                      style={[
                        styles.companionTotalLabel,
                        { color: colors.foreground, fontFamily: "Cairo_700Bold" },
                      ]}
                    >
                      الوزن الإجمالي
                    </Text>
                    {(() => {
                      let totalW = 0;
                      if (companionEditor.mode === "all") {
                        const pct = Math.min(maxPct, Number(companionEditor.allPercentage) || 0);
                        const totalBase = selectedOrderColors.reduce(
                          (sum, c) => sum + getColorBaseAmount(c),
                          0
                        );
                        totalW = (totalBase * pct) / 100;
                      } else {
                        selectedOrderColors.forEach((c) => {
                          const pct = Math.min(
                            maxPct,
                            Number(companionEditor.perColorValues[c]) || 0
                          );
                          totalW += (getColorBaseAmount(c) * pct) / 100;
                        });
                      }
                      return (
                        <Text
                          style={[
                            styles.companionTotalValue,
                            { color: colors.success, fontFamily: "Cairo_700Bold" },
                          ]}
                        >
                          {formatCompanionAmount(totalW)} كغ
                        </Text>
                      );
                    })()}
                  </View>
                </>
              );
            })()}

            {/* Actions: Cancel & Save */}
            <View style={styles.companionModalActions}>
              <Pressable
                onPress={() => setCompanionEditor(null)}
                style={[
                  styles.companionModalButton,
                  styles.companionModalCancel,
                  { borderColor: colors.border, backgroundColor: colors.surface },
                ]}
              >
                <Text
                  style={[
                    styles.companionModalButtonText,
                    { color: colors.mutedForeground, fontFamily: "Cairo_600SemiBold" },
                  ]}
                >
                  إلغاء
                </Text>
              </Pressable>
              <Pressable
                onPress={handleSaveCompanionEditor}
                style={[styles.companionModalButton, { backgroundColor: colors.success }]}
              >
                <Text
                  style={[
                    styles.companionModalButtonText,
                    { color: "#fff", fontFamily: "Cairo_700Bold" },
                  ]}
                >
                  حفظ الخامة المرافقة
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={viewerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setViewerVisible(false)}
      >
        <View style={styles.viewerBackdrop}>
          <Pressable
            style={[styles.viewerClose, { top: insets.top + 12 }]}
            onPress={() => setViewerVisible(false)}
            hitSlop={12}
          >
            <Icon name="x" size={24} color="#fff" />
          </Pressable>
          <ScrollView
            ref={viewerScrollRef}
            horizontal
            pagingEnabled
            scrollEnabled={!isViewerZoomed}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => {
              const offset = e.nativeEvent.contentOffset.x;
              const idx = Math.round(offset / windowWidth);
              setViewerIdx(idx);
              setIsViewerZoomed(false);
            }}
            onLayout={() =>
              viewerScrollRef.current?.scrollTo({ x: viewerIdx * windowWidth, animated: false })
            }
          >
            {(product.images ?? []).map((uri, i) => (
              <ZoomableImage
                key={i}
                uri={uri}
                width={windowWidth}
                height={windowHeight}
                onDismiss={() => setViewerVisible(false)}
                onZoomChange={setIsViewerZoomed}
              />
            ))}
          </ScrollView>
        </View>
      </Modal>

      <Modal
        visible={editMenuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => { if (!stockBusy) setEditMenuVisible(false); }}
      >
        <Pressable style={styles.restockOverlay} onPress={() => { if (!stockBusy) setEditMenuVisible(false); }}>
          <Pressable
            onPress={() => {}}
            style={[styles.restockCard, { backgroundColor: colors.card, borderColor: colors.gold + "44" }]}
          >
            <View style={[styles.restockIcon, { backgroundColor: colors.gold + "1F" }]}>
              <Icon name="edit-2" size={24} color={colors.gold} />
            </View>
            <Text style={{ color: colors.foreground, fontFamily: "Cairo_700Bold", fontSize: 17, textAlign: "center" }}>
              {product.name}
            </Text>
            <Text style={{ color: product.inStock ? "#27AE60" : "#C0392B", fontFamily: "Cairo_600SemiBold", fontSize: 13, textAlign: "center" }}>
              {product.inStock ? "الحالة: متوفر" : "الحالة: نفد المخزون"}
            </Text>
            <View style={styles.editMenuActions}>
              <Pressable
                onPress={toggleProductStock}
                disabled={stockBusy}
                style={({ pressed }) => [
                  styles.editMenuBtn,
                  product.inStock
                    ? { backgroundColor: "#C0392B18", borderColor: "#C0392B66" }
                    : { backgroundColor: "#27AE6018", borderColor: "#27AE6066" },
                  { opacity: stockBusy ? 0.6 : pressed ? 0.8 : 1 },
                ]}
              >
                {stockBusy ? (
                  <ActivityIndicator size="small" color={product.inStock ? "#C0392B" : "#27AE60"} />
                ) : (
                  <>
                    <Icon name={product.inStock ? "x-circle" : "check-circle"} size={18} color={product.inStock ? "#C0392B" : "#27AE60"} />
                    <Text style={{ color: product.inStock ? "#C0392B" : "#27AE60", fontFamily: "Cairo_700Bold", fontSize: 14 }}>
                      {product.inStock ? "نفد المخزون" : "متوفر الآن"}
                    </Text>
                  </>
                )}
              </Pressable>
              <Pressable
                onPress={openAdvancedEdit}
                disabled={stockBusy}
                style={({ pressed }) => [
                  styles.editMenuBtn,
                  { backgroundColor: colors.gold, borderColor: colors.gold, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Icon name="settings" size={18} color={colors.background} />
                <Text style={{ color: colors.background, fontFamily: "Cairo_700Bold", fontSize: 14 }}>إعدادات متقدمة</Text>
              </Pressable>
              <Pressable
                onPress={() => setEditMenuVisible(false)}
                disabled={stockBusy}
                style={({ pressed }) => [
                  styles.editMenuBtn,
                  { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.8 : 1 },
                ]}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Cairo_600SemiBold", fontSize: 14 }}>إلغاء</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={restockConfirmColor !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setRestockConfirmColor(null)}
      >
        <Pressable style={styles.restockOverlay} onPress={() => setRestockConfirmColor(null)}>
          <Pressable
            onPress={() => {}}
            style={[styles.restockCard, { backgroundColor: colors.card, borderColor: colors.gold + "44" }]}
          >
            <View style={[styles.restockIcon, { backgroundColor: colors.gold + "1F" }]}>
              <Icon name="bell" size={26} color={colors.gold} />
            </View>
            <Text style={{ color: colors.foreground, fontFamily: "Cairo_700Bold", fontSize: 17, textAlign: "center" }}>
              أبلغني عند التوفر
            </Text>
            <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_500Medium", fontSize: 14, textAlign: "center", lineHeight: 22 }}>
              سنرسل لك إشعاراً فور توفر اللون{" "}
              <Text style={{ color: colors.gold, fontFamily: "Cairo_700Bold" }}>{restockConfirmColor ?? ""}</Text>
              {" "}من {product.name}
            </Text>
            <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 6, backgroundColor: colors.gold + "12", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 }}>
              <Icon name="clock" size={13} color={colors.gold} />
              <Text style={{ color: colors.gold, fontFamily: "Cairo_600SemiBold", fontSize: 12 }}>
                عادة يتم توفيره خلال أسبوع
              </Text>
            </View>
            <View style={styles.restockActions}>
              <Pressable
                onPress={confirmRestockAlert}
                style={({ pressed }) => [styles.restockBtn, { backgroundColor: colors.gold, borderColor: colors.gold, opacity: pressed ? 0.8 : 1 }]}
              >
                <Text style={{ color: colors.background, fontFamily: "Cairo_700Bold", fontSize: 14 }}>تأكيد</Text>
              </Pressable>
              <Pressable
                onPress={() => setRestockConfirmColor(null)}
                style={({ pressed }) => [styles.restockBtn, { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}
              >
                <Text style={{ color: colors.foreground, fontFamily: "Cairo_600SemiBold", fontSize: 14 }}>تراجع</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={waitingListColor !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setWaitingListColor(null)}
      >
        <Pressable style={styles.restockOverlay} onPress={() => setWaitingListColor(null)}>
          <Pressable
            onPress={() => {}}
            style={[styles.restockCard, styles.waitingCard, { backgroundColor: colors.card, borderColor: colors.gold + "44" }]}
          >
            <View style={styles.waitingHeader}>
              <View style={{ flexShrink: 1 }}>
                <Text style={{ color: colors.foreground, fontFamily: "Cairo_700Bold", fontSize: 16, textAlign: "right" }}>
                  بانتظار اللون {waitingListColor ?? ""}
                </Text>
                <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_500Medium", fontSize: 12, textAlign: "right" }}>
                  {product.name} · {(waitingListColor ? restockWaitingList[waitingListColor]?.length : 0) ?? 0} عميل
                </Text>
              </View>
              <Pressable onPress={() => setWaitingListColor(null)} hitSlop={10}>
                <Icon name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <ScrollView style={{ alignSelf: "stretch", maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {(waitingListColor ? restockWaitingList[waitingListColor] ?? [] : []).length === 0 ? (
                <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_500Medium", fontSize: 13, textAlign: "center", paddingVertical: 16 }}>
                  لا يوجد عملاء بانتظار هذا اللون حالياً
                </Text>
              ) : (
                (restockWaitingList[waitingListColor ?? ""] ?? []).map((c, idx, arr) => (
                  <View
                    key={c.phone}
                    style={[
                      styles.waitingRow,
                      { borderBottomColor: colors.border, borderBottomWidth: idx === arr.length - 1 ? 0 : 1 },
                    ]}
                  >
                    <View style={{ flex: 1, flexShrink: 1 }}>
                      <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: "Cairo_600SemiBold", fontSize: 14, textAlign: "right" }}>
                        {c.name?.trim() || "عميل"}
                      </Text>
                      <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontFamily: "Cairo_500Medium", fontSize: 12, textAlign: "right" }}>
                        {c.phone}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        Linking.openURL(`tel:${c.phone}`).catch(() => {
                          Alert.alert("تعذّر الاتصال", "لا يمكن فتح تطبيق الاتصال على هذا الجهاز");
                        });
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`اتصال بـ ${c.name || c.phone}`}
                      style={({ pressed }) => [
                        styles.callBtn,
                        { backgroundColor: colors.success + "1F", borderColor: colors.success + "66", opacity: pressed ? 0.7 : 1 },
                      ]}
                    >
                      <Icon name="phone" size={16} color={colors.success} />
                    </Pressable>
                  </View>
                ))
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  viewerBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.95)",
  },
  viewerClose: {
    position: "absolute",
    right: 16,
    zIndex: 10,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  content: { gap: 16, padding: 16 },
  notFound: { flex: 1, alignItems: "center", justifyContent: "center" },
  imageCarousel: {
    height: 220,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    position: "relative",
  },
  imageDots: {
    position: "absolute",
    bottom: 10,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
  },
  imageDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  imagePlaceholder: {
    height: 220,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  category: { fontSize: 14, letterSpacing: 1 },
  priceSection: { gap: 10 },
  priceLabel: { fontSize: 12, textAlign: "right" },
  price: { fontSize: 24, textAlign: "right" },
  desc: { fontSize: 14, textAlign: "right", lineHeight: 22 },
  section: { borderRadius: 12, borderWidth: 1, padding: 16, gap: 14 },
  sectionTitle: { fontSize: 16, textAlign: "right" },
  specLine: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 10 },
  companionColorBox: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 10 },
  companionRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  companionInput: { width: 70, borderWidth: 1, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 6, fontSize: 14 },
  companionChainButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  companionModalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    paddingVertical: 20,
  },
  companionOptionBox: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  companionRowInput: {
    width: 58,
    minHeight: 38,
    height: 38,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 0,
    fontSize: 15,
    fontFamily: "Cairo_700Bold",
    textAlign: "center",
    textAlignVertical: "center",
    includeFontPadding: false,
  },
  companionTabsContainer: {
    paddingBottom: 8,
    borderBottomWidth: 1,
    marginBottom: 4,
  },
  companionTabsContent: {
    flexDirection: "row-reverse",
    gap: 8,
    paddingHorizontal: 2,
  },
  companionTabItem: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
  },
  companionTabItemText: {
    fontSize: 13,
  },
  companionColorRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  companionColorRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
    marginRight: 8,
  },
  companionColorRowName: {
    fontSize: 14,
  },
  companionColorRowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 0,
  },
  companionColorRowWeight: {
    fontSize: 13,
  },
  companionTotalRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 8,
    borderTopWidth: 1,
  },
  companionTotalLabel: {
    fontSize: 14,
  },
  companionTotalValue: {
    fontSize: 15,
  },
  companionModalCard: {
    width: "100%",
    alignSelf: "stretch",
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 16,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  companionModalHeader: { flexDirection: "row-reverse", alignItems: "flex-start", gap: 12 },
  companionModalTitle: { fontSize: 20, textAlign: "right" },
  companionModalSubtitle: { fontSize: 13, textAlign: "right" },
  companionModalClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  companionModalColor: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  companionModalColorText: { flex: 1, textAlign: "right", fontSize: 15 },
  companionTargetsRow: { flexDirection: "row-reverse", gap: 8, paddingVertical: 2 },
  companionTargetChip: { minHeight: 36, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 6, paddingHorizontal: 10, borderRadius: 18, borderWidth: 1 },
  companionTargetText: { fontSize: 12 },
  companionModalMaterial: { gap: 8 },
  companionModalMaterialName: { textAlign: "right", fontSize: 14 },
  companionModalInputRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  companionModalInput: { flex: 1, minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 16 },
  companionModalPercent: { fontSize: 15 },
  companionModalAmount: { textAlign: "right", fontSize: 13 },
  companionModalLimit: { textAlign: "right", fontSize: 11 },
  companionModalActions: { flexDirection: "row-reverse", gap: 10, marginTop: 2 },
  companionModalButton: { flex: 1, minHeight: 46, borderRadius: 11, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  companionModalCancel: { borderWidth: 1 },
  companionModalButtonText: { fontSize: 13, textAlign: "center" },
  specLabel: { fontSize: 13 },
  specValue: { fontSize: 14 },
  orderTypeRow: { flexDirection: "row-reverse", gap: 10 },
  typeBtn: { paddingVertical: 12, alignItems: "center", borderWidth: 1 },
  typeBtnText: { fontSize: 14 },
  colorsSection: { gap: 10 },
  colorsDropdown: {
    flexDirection: "row-reverse",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    gap: 10,
  },
  dropdownText: { flex: 1, fontSize: 14 },
  colorsList: { borderWidth: 1, overflow: "hidden" },
  colorRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  colorRowRight: { flexDirection: "row-reverse", alignItems: "center", gap: 8, flex: 1 },
  colorRowLeft: { flexDirection: "row-reverse", alignItems: "center", gap: 6 },
  colorSwatch: { width: 30, height: 30, borderRadius: 15 },
  colorRing: {
    padding: 2,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: "transparent",
  },
  colorName: { fontSize: 13, flex: 1, flexShrink: 1, textAlign: "right" },
  qtyBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  qtyText: { fontSize: 15, minWidth: 22, textAlign: "center" },
  notifyBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
  },
  waitingBadge: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  restockOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  restockCard: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 18,
    alignItems: "center",
    gap: 10,
  },
  restockIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  restockActions: { flexDirection: "row-reverse", gap: 10, marginTop: 10, alignSelf: "stretch" },
  restockBtn: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: "center", borderWidth: 1 },
  editMenuActions: { gap: 10, marginTop: 12, alignSelf: "stretch" },
  editMenuBtn: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 13, borderRadius: 12, borderWidth: 1, minHeight: 48 },
  waitingCard: { alignItems: "stretch", gap: 6, paddingTop: 18 },
  waitingHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 4 },
  waitingRow: { flexDirection: "row-reverse", alignItems: "center", gap: 10, paddingVertical: 10 },
  callBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  weightInput: {
    fontSize: 16,
    width: 82,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 8,
    borderWidth: 1.5,
    textAlign: "center",
    textAlignVertical: "center",
    includeFontPadding: false,
  },
  weightTotalBox: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderWidth: 1,
    gap: 10,
  },
  weightTotalLabel: { fontSize: 12 },
  weightTotalValue: { fontSize: 16, flex: 1, textAlign: "center" },
  weightTotalPrice: { fontSize: 15 },
  piecesNote: {
    flexDirection: "row-reverse",
    alignItems: "flex-start",
    gap: 8,
    padding: 12,
    borderWidth: 1,
  },
  piecesNoteText: { fontSize: 12, textAlign: "right" },
  footer: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderTopWidth: 1 },
  outOfStockBanner: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  outOfStockBannerText: {
    color: "#C0392B",
    fontSize: 15,
    flex: 1,
    textAlign: "right",
  },
  outOfStockFooterBtn: {
    flex: 1,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  outOfStockFooterText: {
    color: "#C0392B",
    fontSize: 15,
  },
});
