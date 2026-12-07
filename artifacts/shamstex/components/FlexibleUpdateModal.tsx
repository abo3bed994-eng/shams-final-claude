import React, { useEffect, useState } from "react";
import { Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Icon from "@/components/Icon";
import { APP_VERSION, isFlexibleUpdateAvailable, normalizeVersion } from "@/lib/version";
import { useApp, AppSettings } from "@/context/AppContext";

const DISMISS_PREFIX = "shams_flexible_update_dismissed_";
const DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface FlexibleUpdateModalProps {
  preview?: boolean;
  visibleOverride?: boolean;
  onClosePreview?: () => void;
  draftSettings?: Partial<AppSettings>;
}

export function resolveStoreUrl(settings: any): string {
  const isIos = Platform.OS === "ios";
  const iosUrl = settings?.updateUrlIos?.trim();
  const androidUrl = settings?.updateUrlAndroid?.trim();
  const genericUrl = settings?.updateUrl?.trim();

  if (isIos) {
    if (iosUrl) return iosUrl;
    if (genericUrl && genericUrl.includes("apple.com")) return genericUrl;
    return "https://apps.apple.com/app/com.shamstex.app";
  }

  // Android or default fallback
  if (androidUrl) return androidUrl;
  if (genericUrl && (genericUrl.includes("google.com") || genericUrl.includes("play.google"))) {
    return genericUrl;
  }
  return "https://play.google.com/store/apps/details?id=com.shamstex.app";
}

export default function FlexibleUpdateModal({
  preview = false,
  visibleOverride,
  onClosePreview,
  draftSettings,
}: FlexibleUpdateModalProps = {}) {
  const { settings } = useApp();
  const [visible, setVisible] = useState(false);

  // In preview mode, use draftSettings; otherwise use active app settings
  const activeSettings = preview && draftSettings ? { ...settings, ...draftSettings } : settings;

  const latestVersion = (activeSettings as any)?.latestVersion;
  const flexibleUpdateEnabled = (activeSettings as any)?.flexibleUpdateEnabled;
  const updateTitle = (activeSettings as any)?.updateTitle?.trim() || "يتوفر إصدار جديد للتطبيق";
  const updateMessage =
    (activeSettings as any)?.updateMessage?.trim() ||
    "يتوفر إصدار جديد يتضمن تحسينات ومزايا إضافية وتجربة تسوق أفضل. يمكنك التحديث الآن للاستفادة من كل جديد.";

  const updateUrl = resolveStoreUrl(activeSettings);

  useEffect(() => {
    if (preview) {
      if (typeof visibleOverride === "boolean") {
        setVisible(visibleOverride);
      }
      return;
    }

    let isMounted = true;
    (async () => {
      const available = isFlexibleUpdateAvailable(latestVersion, flexibleUpdateEnabled, APP_VERSION);
      if (!available) {
        if (isMounted) setVisible(false);
        return;
      }

      // Fingerprint dismissal by version, title, and link so modifying the update prompts again
      const targetTag = normalizeVersion(latestVersion) || "general";
      const dismissKey = `${DISMISS_PREFIX}${targetTag}`;

      try {
        const raw = await AsyncStorage.getItem(dismissKey);
        if (raw) {
          const dismissedAt = parseInt(raw, 10);
          if (Date.now() - dismissedAt < DISMISS_COOLDOWN_MS) {
            if (isMounted) setVisible(false);
            return;
          }
        }
      } catch {}

      if (isMounted) setVisible(true);
    })();

    return () => {
      isMounted = false;
    };
  }, [preview, visibleOverride, latestVersion, flexibleUpdateEnabled]);

  const handleUpdate = () => {
    if (preview) {
      if (onClosePreview) onClosePreview();
      else setVisible(false);
      return;
    }
    Linking.openURL(updateUrl).catch(() => {});
    setVisible(false);
  };

  const handleDismiss = async () => {
    if (preview) {
      if (onClosePreview) onClosePreview();
      else setVisible(false);
      return;
    }
    const targetTag = normalizeVersion(latestVersion) || "general";
    const dismissKey = `${DISMISS_PREFIX}${targetTag}`;
    try {
      await AsyncStorage.setItem(dismissKey, String(Date.now()));
    } catch {}
    setVisible(false);
  };

  const isModalVisible = preview ? (visibleOverride ?? visible) : visible;
  if (!isModalVisible) return null;

  return (
    <Modal
      visible={isModalVisible}
      transparent
      animationType="fade"
      onRequestClose={handleDismiss}
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {preview ? (
            <View style={styles.previewBadge}>
              <Icon name="eye" size={14} color="#D4AF37" />
              <Text style={styles.previewBadgeText}>معاينة لشاشات العملاء</Text>
            </View>
          ) : null}

          {/* Decorative glowing top ring with sparkles */}
          <View style={styles.iconOuterGlow}>
            <View style={styles.iconCircle}>
              <Icon name="refresh-cw" size={32} color="#D4AF37" />
            </View>
          </View>

          <Text style={styles.brandSubtitle}>شمس تكس • SHAMS TEX</Text>
          <Text style={styles.title}>{updateTitle}</Text>

          {latestVersion ? (
            <View style={styles.versionBadge}>
              <View style={styles.goldDot} />
              <Text style={styles.versionBadgeText}>
                الإصدار الجديد: {normalizeVersion(latestVersion) || latestVersion}
              </Text>
            </View>
          ) : null}

          <View style={styles.separator}>
            <View style={styles.separatorLine} />
          </View>

          <Text style={styles.body}>{updateMessage}</Text>

          <Pressable
            style={({ pressed }) => [styles.btnPrimary, pressed && { opacity: 0.88, transform: [{ scale: 0.98 }] }]}
            onPress={handleUpdate}
          >
            <Icon name="download" size={18} color="#0A0A0A" />
            <Text style={styles.btnPrimaryText}>تحديث الآن</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [styles.btnSecondary, pressed && { opacity: 0.7 }]}
            onPress={handleDismiss}
          >
            <Text style={styles.btnSecondaryText}>التحديث لاحقاً</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.82)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: "#111111",
    borderRadius: 26,
    borderWidth: 1.5,
    borderColor: "rgba(212, 175, 55, 0.45)",
    paddingVertical: 28,
    paddingHorizontal: 22,
    alignItems: "center",
    shadowColor: "#D4AF37",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 24,
    elevation: 12,
  },
  previewBadge: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(212, 175, 55, 0.12)",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(212, 175, 55, 0.3)",
    marginBottom: 12,
  },
  previewBadgeText: {
    color: "#D4AF37",
    fontSize: 12,
    fontFamily: "Cairo_600SemiBold",
  },
  iconOuterGlow: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: "rgba(212, 175, 55, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(212, 175, 55, 0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  iconCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "rgba(212, 175, 55, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  brandSubtitle: {
    color: "rgba(212, 175, 55, 0.65)",
    fontSize: 11,
    fontFamily: "Cairo_700Bold",
    letterSpacing: 2,
    marginBottom: 4,
  },
  title: {
    color: "#F5F0E0",
    fontSize: 18,
    fontFamily: "Cairo_700Bold",
    marginBottom: 10,
    textAlign: "center",
  },
  versionBadge: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 10,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "rgba(212, 175, 55, 0.2)",
  },
  goldDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#D4AF37",
  },
  versionBadgeText: {
    color: "#E5C86C",
    fontSize: 12,
    fontFamily: "Cairo_700Bold",
  },
  separator: {
    width: 100,
    height: 1,
    marginVertical: 4,
  },
  separatorLine: {
    width: "100%",
    height: 1,
    backgroundColor: "rgba(212, 175, 55, 0.15)",
  },
  body: {
    color: "#B8B8B8",
    fontSize: 13,
    fontFamily: "Cairo_400Regular",
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 22,
    paddingHorizontal: 8,
  },
  btnPrimary: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#D4AF37",
    paddingVertical: 13,
    paddingHorizontal: 24,
    borderRadius: 14,
    width: "100%",
    marginBottom: 10,
    shadowColor: "#D4AF37",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 4,
  },
  btnPrimaryText: {
    color: "#0A0A0A",
    fontSize: 14,
    fontFamily: "Cairo_700Bold",
  },
  btnSecondary: {
    paddingVertical: 10,
    paddingHorizontal: 24,
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
  },
  btnSecondaryText: {
    color: "#888888",
    fontSize: 13,
    fontFamily: "Cairo_600SemiBold",
  },
});
