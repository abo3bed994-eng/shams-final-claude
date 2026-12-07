import React, { useEffect, useRef, useState } from "react";
import { Animated, BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Icon from "@/components/Icon";
import { useApp } from "@/context/AppContext";

// One startup popup managed from admin settings. Closing it (X) hides it on this
// device for 24 hours. Editing the image or text makes it a new popup, so it shows
// again for everyone; turning it off hides it for everyone right away.
const DISMISS_KEY = "shams_startup_popup_dismissed";
const DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function startupPopupId(p?: { imageUri?: string; title?: string; message?: string }): string {
  const src = `${p?.imageUri ?? ""}|${p?.title ?? ""}|${p?.message ?? ""}`;
  let h = 5381;
  for (let i = 0; i < src.length; i++) h = ((h << 5) + h + src.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

export default function StartupPopup({ blocked = false }: { blocked?: boolean }) {
  const { settings, user } = useApp();
  const popup = (settings as any)?.startupPopup as
    | { enabled?: boolean; imageUri?: string; title?: string; message?: string }
    | undefined;
  const active = !!user && popup?.enabled === true && !!popup?.imageUri?.trim();
  const popupId = active ? startupPopupId(popup) : "";

  const [visible, setVisible] = useState(false);
  const [ratio, setRatio] = useState(0.8); // width / height
  const opacity = useRef(new Animated.Value(0)).current;
  const { width: winW, height: winH } = useWindowDimensions();

  useEffect(() => {
    let alive = true;
    if (!active) {
      setVisible(false);
      return;
    }
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(DISMISS_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as { id?: string; at?: number };
          if (saved?.id === popupId && typeof saved.at === "number" && Date.now() - saved.at < DISMISS_COOLDOWN_MS) {
            if (alive) setVisible(false);
            return;
          }
        }
      } catch {}
      if (alive) setVisible(true);
    })();
    return () => {
      alive = false;
    };
  }, [active, popupId]);

  const shown = visible && !blocked;

  useEffect(() => {
    if (!shown) return;
    opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [shown, opacity]);

  const dismiss = () => {
    setVisible(false);
    AsyncStorage.setItem(DISMISS_KEY, JSON.stringify({ id: popupId, at: Date.now() })).catch(() => {});
  };

  useEffect(() => {
    if (!shown) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      dismiss();
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, popupId]);

  if (!shown || !popup) return null;

  const cardW = Math.min(winW - 48, 400);
  const maxH = winH * 0.72;
  const cardH = Math.min(cardW / Math.min(Math.max(ratio, 0.5), 1.8), maxH);
  const title = popup.title?.trim();
  const message = popup.message?.trim();

  return (
    <Animated.View style={[StyleSheet.absoluteFillObject, styles.backdrop, { opacity, zIndex: 99980 }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => {}} />
      <View style={[styles.card, { width: cardW, height: cardH }]}>
        <Image
          source={{ uri: popup.imageUri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          onLoad={(e: any) => {
            const w = e?.source?.width;
            const h = e?.source?.height;
            if (w > 0 && h > 0) setRatio(w / h);
          }}
        />
        {(title || message) ? (
          <LinearGradient
            colors={["transparent", "rgba(0,0,0,0.55)", "rgba(0,0,0,0.88)"]}
            locations={[0, 0.45, 1]}
            style={styles.gradient}
            pointerEvents="none"
          >
            {title ? <Text style={styles.title}>{title}</Text> : null}
            {message ? <Text style={styles.message}>{message}</Text> : null}
          </LinearGradient>
        ) : null}
        <Pressable
          onPress={dismiss}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="إغلاق"
          style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.7 }]}
        >
          <Icon name="x" size={18} color="#FFFFFF" />
        </Pressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: "rgba(0,0,0,0.72)",
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    borderRadius: 22,
    overflow: "hidden",
    backgroundColor: "#111111",
    borderWidth: 1,
    borderColor: "rgba(212, 175, 55, 0.35)",
  },
  gradient: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 18,
    paddingTop: 56,
    paddingBottom: 18,
    gap: 4,
  },
  title: {
    color: "#FFFFFF",
    fontSize: 18,
    fontFamily: "Cairo_700Bold",
    textAlign: "right",
    writingDirection: "rtl",
  },
  message: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 13,
    lineHeight: 21,
    fontFamily: "Cairo_400Regular",
    textAlign: "right",
    writingDirection: "rtl",
  },
  closeBtn: {
    position: "absolute",
    top: 10,
    left: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
    alignItems: "center",
    justifyContent: "center",
  },
});
