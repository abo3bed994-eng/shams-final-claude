import "@/lib/lockFontScaling";
import {
  Cairo_400Regular,
  Cairo_500Medium,
  Cairo_600SemiBold,
  Cairo_700Bold,
  Cairo_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/cairo";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect, useRef, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { I18nManager, Platform, View, Text, TextInput, StyleSheet, Pressable } from "react-native";

// Lock font scaling globally to preserve UI layouts across all device accessibility settings
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppProvider, useApp } from "@/context/AppContext";
import SplashScreenComponent from "@/components/SplashScreenComponent";
import Toast from "@/components/Toast";
import NotificationBanner from "@/components/NotificationBanner";
import OfflineGate from "@/components/OfflineGate";
import LoadingScreen from "@/components/LoadingScreen";
import RoleSwitchOverlay from "@/components/RoleSwitchOverlay";
import ForceUpdateScreen from "@/components/ForceUpdateScreen";
import MaintenanceScreen from "@/components/MaintenanceScreen";
import FlexibleUpdateModal from "@/components/FlexibleUpdateModal";
import StartupPopup from "@/components/StartupPopup";
import { checkSilentOtaUpdate } from "@/lib/otaUpdates";
import EditCountdownBar from "@/components/EditCountdownBar";
import { KeyboardProviderSafe } from "@/components/KeyboardAware";
import { registerForPushNotifications } from "@/lib/pushService";
import { isUpdateRequired } from "@/lib/version";

if (Platform.OS !== "web") {
  I18nManager.allowRTL(false);
  I18nManager.forceRTL(false);
}

SplashScreen.preventAutoHideAsync().catch(() => {});

const queryClient = new QueryClient();

function RootLayoutNav() {
  const { user, isLoading, settings } = useApp();

  const [splashDone, setSplashDone] = useState(Platform.OS === "web");
  const navigated = useRef(false);
  const pushRegistered = useRef<string | null>(null);
  // Store pending notification navigation until the app is fully ready
  const pendingNotifNav = useRef<string | null>(null);
  const appReady = splashDone && !isLoading && navigated.current;
  const appReadyRef = useRef(appReady);
  appReadyRef.current = appReady;

  // Register for push notifications whenever a user logs in
  useEffect(() => {
    const registrationKey = user
      ? JSON.stringify([
          user.phone,
          user.role,
          user.branchId ?? null,
          user.canHandleShipping ?? null,
          user.supervisorScope ?? null,
          user.permissions ?? [],
        ])
      : null;
    if (user && pushRegistered.current !== registrationKey) {
      pushRegistered.current = registrationKey;
      registerForPushNotifications(user.phone, user.role, {
        branchId: user.branchId,
        canHandleShipping: user.canHandleShipping,
        supervisorScope: user.supervisorScope,
        permissions: user.permissions,
      }).catch(() => {});
    }
    if (!user) {
      pushRegistered.current = null;
    }
  }, [user]);

  useEffect(() => {
    let sub: { remove: () => void } | null = null;
    (async () => {
      try {
        const Notifications = await import("expo-notifications");
        sub = Notifications.addNotificationResponseReceivedListener(async (response) => {
          const notifId = response?.notification?.request?.identifier;
          // Prevent re-processing stale responses (e.g. from Android launch intent on cold restart)
          try {
            const lastHandled = await AsyncStorage.getItem("@last_handled_notif_response_id");
            if (lastHandled && lastHandled === notifId) {
              return;
            }
            if (notifId) {
              await AsyncStorage.setItem("@last_handled_notif_response_id", notifId);
            }
          } catch {}

          const data = response?.notification?.request?.content?.data as Record<string, any> | undefined;
          // Only navigate if there is a specific target (order or return); do not hijack launch to generic notifications
          const orderId = data?.orderId || data?.linkedOrderId;
          const returnId = data?.returnId || data?.linkedReturnId;
          let path: string | null = null;
          if (orderId) {
            const scrollParam = data?.scrollTo ? `?scrollTo=${encodeURIComponent(data.scrollTo)}` : "";
            path = `/order/${orderId}${scrollParam}`;
          } else if (returnId) {
            path = `/return/${returnId}`;
          }

          if (!path) return;

          if (appReadyRef.current) {
            router.push(path as any);
          } else {
            pendingNotifNav.current = path;
          }
        });
      } catch (_) {}
    })();
    return () => { sub?.remove(); };
  }, []);

  // Fire pending notification navigation once app is fully ready
  useEffect(() => {
    if (appReady && pendingNotifNav.current) {
      const path = pendingNotifNav.current;
      pendingNotifNav.current = null;
      setTimeout(() => router.push(path as any), 300);
    }
  }, [appReady]);

  useEffect(() => {
    if (splashDone && !isLoading && !navigated.current) {
      navigated.current = true;
      if (user) {
        router.replace("/(tabs)");
      } else {
        router.replace("/auth/login");
      }
    }
  }, [splashDone, isLoading, user]);

  if (!splashDone || isLoading) {
    return <SplashScreenComponent onFinish={() => setSplashDone(true)} />;
  }

  // Admin check: admins bypass maintenance and force-update so they can manage settings
  const isAdmin = user?.role === "admin";

  // Maintenance gate: admins always bypass; supervisors bypass only when explicitly granted.
  const isMaintenanceActive = (settings as any)?.maintenanceModeEnabled === true;
  const canBypassMaintenance =
    isAdmin ||
    (user?.role === "supervisor" && (user.permissions ?? []).includes("bypass_maintenance"));

  // Force-update gate runs only after settings have loaded, and admins bypass it
  // so they can correct a mistaken minVersion from the admin panel.
  const isForceRequired = isUpdateRequired(
    (settings as any)?.minVersion,
    (settings as any)?.forceUpdateEnabled
  );

  return (
    <View style={{ flex: 1 }}>
      <EditCountdownBar />
      <FlexibleUpdateModal />
      <Stack screenOptions={{ headerShown: false }} initialRouteName="(tabs)">
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="auth/login" options={{ headerShown: false }} />
        <Stack.Screen name="product/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="order/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="cart" options={{ headerShown: false }} />
        <Stack.Screen name="price-menu" options={{ headerShown: false }} />
        <Stack.Screen name="favorites" options={{ headerShown: false }} />
        <Stack.Screen name="profile" options={{ headerShown: false }} />
        <Stack.Screen name="profile/settings" options={{ headerShown: false }} />
        <Stack.Screen name="notifications" options={{ headerShown: false }} />
        <Stack.Screen name="legal/privacy" options={{ headerShown: false }} />
        <Stack.Screen name="legal/terms" options={{ headerShown: false }} />
        <Stack.Screen name="admin/products" options={{ headerShown: false }} />
        <Stack.Screen name="admin/unavailable-colors" options={{ headerShown: false }} />
        <Stack.Screen name="admin/add-product" options={{ headerShown: false }} />
        <Stack.Screen name="admin/prices" options={{ headerShown: false }} />
        <Stack.Screen name="admin/users" options={{ headerShown: false }} />
        <Stack.Screen name="admin/notifications" options={{ headerShown: false }} />
        <Stack.Screen name="admin/codes" options={{ headerShown: false }} />
        <Stack.Screen name="admin/warehouses" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/index" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/about" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/stats" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/contacts" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/socials" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/ads" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/price-menu" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/categories" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/companion-materials" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/hours" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/branches" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/shipping" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/payment" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/update" options={{ headerShown: false }} />
        <Stack.Screen name="admin/settings/popup" options={{ headerShown: false }} />
        <Stack.Screen name="admin/colors" options={{ headerShown: false }} />
        <Stack.Screen name="admin/featured" options={{ headerShown: false }} />
        <Stack.Screen name="admin/edit-product/[id]" options={{ headerShown: false }} />
      </Stack>
      <Toast />
      <NotificationBanner />
      <RoleSwitchOverlay />
      <OfflineGate />
      <StartupPopup blocked={(!canBypassMaintenance && isMaintenanceActive) || (!isAdmin && isForceRequired)} />
      {!canBypassMaintenance && isMaintenanceActive && (
        <View style={[StyleSheet.absoluteFillObject, { zIndex: 99998 }]} pointerEvents="auto">
          <MaintenanceScreen />
        </View>
      )}
      {!isAdmin && isForceRequired && (
        <View style={[StyleSheet.absoluteFillObject, { zIndex: 99997 }]} pointerEvents="auto">
          <ForceUpdateScreen />
        </View>
      )}
      {isAdmin && isMaintenanceActive && (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            zIndex: 99990,
            backgroundColor: "#E74C3C",
            paddingTop: Platform.OS === "ios" ? 48 : 28,
            paddingBottom: 8,
            paddingHorizontal: 16,
            flexDirection: "row-reverse",
            alignItems: "center",
            justifyContent: "space-between",
          }}
          pointerEvents="box-none"
        >
          <Text
            style={{
              color: "#FFF",
              fontFamily: "Cairo_700Bold",
              fontSize: 12,
              textAlign: "right",
            }}
          >
            ⚠️ وضع الصيانة مفعّل (العملاء محجوبون - أنت متصل كمدير)
          </Text>
          <Pressable
            onPress={() => router.push("/admin/settings/update" as any)}
            style={{
              backgroundColor: "rgba(0,0,0,0.3)",
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 6,
            }}
          >
            <Text
              style={{
                color: "#FFF",
                fontFamily: "Cairo_600SemiBold",
                fontSize: 11,
              }}
            >
              إلغاء أو تعديل
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Cairo_400Regular,
    Cairo_500Medium,
    Cairo_600SemiBold,
    Cairo_700Bold,
    Cairo_800ExtraBold,
    // Compatibility aliases:
    Inter_400Regular: Cairo_400Regular,
    Inter_500Medium: Cairo_500Medium,
    Inter_600SemiBold: Cairo_600SemiBold,
    Inter_700Bold: Cairo_700Bold,
    Inter_800ExtraBold: Cairo_800ExtraBold,
    Amiri_400Regular: Cairo_400Regular,
    Amiri_700Bold: Cairo_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.documentElement.setAttribute("dir", "ltr");
      document.documentElement.setAttribute("lang", "ar");
    }
  }, []);

  // The web font loader can remain pending behind the preview proxy. Render the
  // app with system fallbacks on web instead of leaving the preview blank.
  if (!fontsLoaded && !fontError && Platform.OS !== "web") return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <AppProvider>
            <GestureHandlerRootView style={{ flex: 1, backgroundColor: "#0A0A0A" }}>
              <KeyboardProviderSafe>
                <RootLayoutNav />
              </KeyboardProviderSafe>
            </GestureHandlerRootView>
          </AppProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
