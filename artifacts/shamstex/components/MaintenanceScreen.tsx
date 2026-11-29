import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Icon from "@/components/Icon";
import { useApp, AppSettings } from "@/context/AppContext";
import { FS } from "@/lib/firebase";

export interface MaintenanceScreenProps {
  preview?: boolean;
  onClosePreview?: () => void;
  draftSettings?: Partial<AppSettings>;
}

export default function MaintenanceScreen({
  preview = false,
  onClosePreview,
  draftSettings,
}: MaintenanceScreenProps = {}) {
  const { settings, setSettings } = useApp();
  const [checking, setChecking] = useState(false);

  const activeSettings = preview && draftSettings ? { ...settings, ...draftSettings } : settings;

  const title =
    (activeSettings as any)?.maintenanceTitle?.trim() || "التطبيق قيد أعمال الصيانة والتطوير";
  const message =
    (activeSettings as any)?.maintenanceMessage?.trim() ||
    "نقوم حالياً بإجراء بعض التحسينات لضمان أفضل تجربة تسوق لك.\nسنعود للعمل بشكل طبيعي خلال وقت قصير جداً، شكراً لتفهمك وصبرك.";

  const handleCheckAgain = async () => {
    if (preview) {
      Alert.alert("معاينة", "هذه معاينة تجريبية لشاشة الصيانة والإصلاح.");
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
      {/* Background ambient gold rings */}
      <View style={styles.ambientGlow} />

      <View style={styles.card}>
        {preview && (
          <View style={styles.previewBadge}>
            <Icon name="eye" size={14} color="#D4AF37" />
            <Text style={styles.previewBadgeText}>معاينة لشاشات العملاء</Text>
          </View>
        )}

        <View style={styles.iconOuterRing}>
          <View style={styles.iconInnerRing}>
            <Icon name="settings" size={44} color="#D4AF37" />
          </View>
        </View>

        <Text style={styles.brandTitle}>شمس تكس • SHAMS TEX</Text>
        <Text style={styles.title}>{title}</Text>

        <View style={styles.separator}>
          <View style={styles.separatorLine} />
          <View style={styles.separatorDot} />
          <View style={styles.separatorLine} />
        </View>

        <Text style={styles.body}>{message}</Text>

        <View style={styles.badgeInfo}>
          <Icon name="clock" size={16} color="#D4AF37" />
          <Text style={styles.badgeInfoText}>جاري العمل من قبل الفريق التقني</Text>
        </View>

        <Pressable
          style={({ pressed }) => [styles.btnSecondary, pressed && { opacity: 0.8 }]}
          onPress={handleCheckAgain}
          disabled={checking}
        >
          {checking ? (
            <ActivityIndicator size="small" color="#D4AF37" />
          ) : (
            <>
              <Icon name="rotate-cw" size={18} color="#D4AF37" />
              <Text style={styles.btnSecondaryText}>التحقق من انتهاء الصيانة</Text>
            </>
          )}
        </Pressable>

        {preview && onClosePreview && (
          <Pressable
            style={({ pressed }) => [styles.closePreviewBtn, pressed && { opacity: 0.7 }]}
            onPress={onClosePreview}
          >
            <Text style={styles.closePreviewBtnText}>إغلاق المعاينة</Text>
          </Pressable>
        )}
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
    paddingVertical: 6,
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
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: "rgba(212, 175, 55, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(212, 175, 55, 0.25)",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  iconInnerRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "rgba(212, 175, 55, 0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    color: "rgba(212, 175, 55, 0.7)",
    fontSize: 12,
    fontFamily: "Cairo_700Bold",
    letterSpacing: 2,
    marginBottom: 6,
    textAlign: "center",
  },
  title: {
    color: "#F5F0E0",
    fontSize: 20,
    fontFamily: "Cairo_700Bold",
    marginBottom: 12,
    textAlign: "center",
    lineHeight: 30,
  },
  separator: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    width: 140,
    marginVertical: 10,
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
    color: "#A8A8A8",
    fontSize: 13,
    fontFamily: "Cairo_400Regular",
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 20,
    paddingHorizontal: 8,
  },
  badgeInfo: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(255, 255, 255, 0.04)",
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
    marginBottom: 22,
  },
  badgeInfoText: {
    color: "#E0D8C3",
    fontSize: 12,
    fontFamily: "Cairo_500Medium",
  },
  btnSecondary: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 13,
    paddingHorizontal: 24,
    width: "100%",
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "rgba(212, 175, 55, 0.4)",
    backgroundColor: "rgba(212, 175, 55, 0.08)",
  },
  btnSecondaryText: {
    color: "#D4AF37",
    fontSize: 14,
    fontFamily: "Cairo_700Bold",
  },
  closePreviewBtn: {
    marginTop: 16,
    paddingVertical: 6,
  },
  closePreviewBtnText: {
    color: "#777",
    fontSize: 12,
    fontFamily: "Cairo_400Regular",
  },
});
