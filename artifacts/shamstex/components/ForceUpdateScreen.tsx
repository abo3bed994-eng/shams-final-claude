import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Icon from "@/components/Icon";
import { APP_VERSION, normalizeVersion } from "@/lib/version";
import { useApp, AppSettings } from "@/context/AppContext";
import { FS } from "@/lib/firebase";
import { resolveStoreUrl } from "./FlexibleUpdateModal";

export interface ForceUpdateScreenProps {
  preview?: boolean;
  onClosePreview?: () => void;
  draftSettings?: Partial<AppSettings>;
}

export default function ForceUpdateScreen({
  preview = false,
  onClosePreview,
  draftSettings,
}: ForceUpdateScreenProps = {}) {
  const { settings, setSettings } = useApp();
  const [checking, setChecking] = useState(false);

  const activeSettings = preview && draftSettings ? { ...settings, ...draftSettings } : settings;

  const updateUrl = resolveStoreUrl(activeSettings);

  const rawMinVersion = (activeSettings as any)?.minVersion;
  const minVersion = rawMinVersion ? normalizeVersion(rawMinVersion) : "—";
  const title = (activeSettings as any)?.updateTitle?.trim() || "تحديث إجباري مطلوب للتطبيق";
  const message =
    (activeSettings as any)?.updateMessage?.trim() ||
    "هذا الإصدار من التطبيق أصبح قديماً ولا يدعم آخر المميزات والتحديثات الأمنية.\nيرجى تحديث التطبيق إلى أحدث نسخة للاستمرار في استخدامه.";

  const openStore = () => {
    Linking.openURL(updateUrl).catch(() => {});
  };

  const handleCheckAgain = async () => {
    if (preview) {
      Alert.alert("معاينة", "هذه معاينة تجريبية، في التطبيق الفعلي يتم إعادة فحص إعدادات الخادم فوراً.");
      return;
    }
    setChecking(true);
    try {
      const fresh = await FS.getSettings();
      if (fresh) {
        setSettings(fresh);
      }
    } catch {
    } finally {
      setChecking(false);
    }
  };

  const content = (
    <View style={styles.root}>
      {/* Background soft glow */}
      <View style={styles.ambientGlow} />

      <View style={styles.card}>
        {preview ? (
          <View style={styles.previewBadge}>
            <Icon name="eye" size={14} color="#D4AF37" />
            <Text style={styles.previewBadgeText}>معاينة لشاشات العملاء</Text>
          </View>
        ) : null}

        <View style={styles.iconOuterRing}>
          <View style={styles.iconInnerRing}>
            <Icon name="refresh-cw" size={44} color="#D4AF37" />
          </View>
        </View>

        <Text style={styles.brandSubtitle}>شمس تكس • SHAMS TEX</Text>
        <Text style={styles.title}>{title}</Text>

        <View style={styles.separator}>
          <View style={styles.separatorLine} />
          <View style={styles.separatorDot} />
          <View style={styles.separatorLine} />
        </View>

        <Text style={styles.body}>{message}</Text>

        <View style={styles.versionBox}>
          <View style={styles.versionColumn}>
            <Text style={styles.versionLabel}>نسختك الحالية</Text>
            <Text style={styles.versionValue}>{APP_VERSION}</Text>
          </View>
          <View style={styles.versionDivider} />
          <View style={styles.versionColumn}>
            <Text style={styles.versionLabel}>الحد الأدنى المطلوب</Text>
            <Text style={[styles.versionValue, { color: "#D4AF37" }]}>{minVersion}</Text>
          </View>
        </View>

        <Pressable
          style={({ pressed }) => [styles.btnPrimary, pressed && { opacity: 0.88, transform: [{ scale: 0.98 }] }]}
          onPress={openStore}
        >
          <Icon name="download" size={20} color="#0A0A0A" />
          <Text style={styles.btnPrimaryText}>تحديث الآن من المتجر</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.btnSecondary, pressed && { opacity: 0.75 }]}
          onPress={handleCheckAgain}
          disabled={checking}
        >
          {checking ? (
            <ActivityIndicator size="small" color="#D4AF37" />
          ) : (
            <>
              <Icon name="rotate-cw" size={16} color="#D4AF37" />
              <Text style={styles.btnSecondaryText}>التحقق مرة أخرى بعد التحديث</Text>
            </>
          )}
        </Pressable>

        {preview && onClosePreview ? (
          <Pressable
            style={({ pressed }) => [styles.closePreviewBtn, pressed && { opacity: 0.7 }]}
            onPress={onClosePreview}
          >
            <Text style={styles.closePreviewBtnText}>إغلاق المعاينة</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  if (preview) {
    return (
      <Modal visible transparent animationType="fade" onRequestClose={onClosePreview}>
        <View style={styles.modalBackdrop}>{content}</View>
      </Modal>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.9)",
  },
  root: {
    flex: 1,
    backgroundColor: "#070707",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  ambientGlow: {
    position: "absolute",
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: "rgba(212, 175, 55, 0.05)",
    top: "30%",
  },
  card: {
    width: "100%",
    maxWidth: 400,
    backgroundColor: "#111111",
    borderRadius: 28,
    padding: 28,
    borderWidth: 1.5,
    borderColor: "rgba(212, 175, 55, 0.4)",
    alignItems: "center",
    shadowColor: "#D4AF37",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.15,
    shadowRadius: 25,
    elevation: 10,
  },
  previewBadge: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(212, 175, 55, 0.12)",
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(212, 175, 55, 0.3)",
    marginBottom: 16,
  },
  previewBadgeText: {
    color: "#D4AF37",
    fontSize: 12,
    fontFamily: "Cairo_600SemiBold",
  },
  iconOuterRing: {
    width: 92,
    height: 92,
    borderRadius: 46,
    backgroundColor: "rgba(212, 175, 55, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(212, 175, 55, 0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  iconInnerRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "rgba(212, 175, 55, 0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  brandSubtitle: {
    color: "rgba(212, 175, 55, 0.7)",
    fontSize: 11,
    fontFamily: "Cairo_700Bold",
    letterSpacing: 2,
    marginBottom: 4,
    textAlign: "center",
  },
  title: {
    color: "#F5F0E0",
    fontSize: 20,
    fontFamily: "Cairo_700Bold",
    marginBottom: 10,
    textAlign: "center",
  },
  separator: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    width: 140,
    marginVertical: 8,
  },
  separatorLine: {
    flex: 1,
    height: 1,
    backgroundColor: "rgba(212, 175, 55, 0.25)",
  },
  separatorDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: "#D4AF37",
  },
  body: {
    color: "#B0B0B0",
    fontSize: 13,
    fontFamily: "Cairo_400Regular",
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 20,
    paddingHorizontal: 6,
  },
  versionBox: {
    width: "100%",
    backgroundColor: "rgba(255, 255, 255, 0.03)",
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.07)",
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-around",
  },
  versionColumn: {
    alignItems: "center",
    flex: 1,
  },
  versionLabel: {
    color: "#888888",
    fontSize: 11,
    fontFamily: "Cairo_500Medium",
    marginBottom: 2,
  },
  versionValue: {
    color: "#FFFFFF",
    fontSize: 16,
    fontFamily: "Cairo_700Bold",
  },
  versionDivider: {
    width: 1,
    height: 32,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
  },
  btnPrimary: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#D4AF37",
    paddingVertical: 14,
    paddingHorizontal: 28,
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
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    width: "100%",
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "rgba(212, 175, 55, 0.35)",
    backgroundColor: "rgba(212, 175, 55, 0.08)",
  },
  btnSecondaryText: {
    color: "#D4AF37",
    fontSize: 13,
    fontFamily: "Cairo_600SemiBold",
  },
  closePreviewBtn: {
    marginTop: 14,
    paddingVertical: 6,
  },
  closePreviewBtnText: {
    color: "#777777",
    fontSize: 12,
    fontFamily: "Cairo_400Regular",
  },
});
