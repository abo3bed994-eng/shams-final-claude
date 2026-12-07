import React, { useState } from "react";
import { ActivityIndicator, Alert, Image, Platform, Pressable, Switch, Text, View } from "react-native";
import AppTextInput from "@/components/AppTextInput";
import Icon from "@/components/Icon";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { persistImageUri } from "@/utils/persistImage";
import { useAdminGuard } from "@/hooks/useAdminGuard";
import { Card, Field, SettingsScreen, useSettingsDraft, styles } from "./_shared";

export default function StartupPopupSettings() {
  useAdminGuard("manage_settings");
  const { colors, bottomPad, draft, setDraft, saving, save } = useSettingsDraft();
  const [imageLoading, setImageLoading] = useState(false);
  const popup = draft.startupPopup ?? {};

  const update = (patch: Partial<NonNullable<typeof draft.startupPopup>>) =>
    setDraft((d) => ({ ...d, startupPopup: { ...(d.startupPopup ?? {}), ...patch } }));

  const pickImage = async () => {
    if (Platform.OS === "ios") {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) { Alert.alert("صلاحية مطلوبة", "يرجى السماح بالوصول إلى المعرض"); return; }
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.85 });
    if (!result.canceled && result.assets[0]) {
      setImageLoading(true);
      try {
        const uri = await persistImageUri(result.assets[0].uri);
        update({ imageUri: uri });
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } finally {
        setImageLoading(false);
      }
    }
  };

  const handleSave = () => {
    if (popup.enabled && !popup.imageUri) {
      Alert.alert("صورة مطلوبة", "أضف صورة للإشعار المنبثق قبل تشغيله.");
      return;
    }
    save();
  };

  return (
    <SettingsScreen title="الإشعار المنبثق" bottomPad={bottomPad} save={handleSave} saving={saving || imageLoading}>
      <Card title="تشغيل الإشعار">
        <View style={{ flexDirection: "row-reverse", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.foreground, fontFamily: "Cairo_700Bold", fontSize: 14, textAlign: "right" }}>
              إظهار الإشعار عند فتح التطبيق
            </Text>
            <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 11, textAlign: "right" }}>
              يظهر للجميع عند فتح التطبيق. إذا أغلقه المستخدم لا يظهر له مجدداً إلا بعد يوم.
            </Text>
          </View>
          <Switch
            value={popup.enabled ?? false}
            onValueChange={(val) => update({ enabled: val })}
            trackColor={{ false: colors.border, true: colors.gold }}
            thumbColor={popup.enabled ? "#0A0A0A" : "#888"}
          />
        </View>
      </Card>

      <Card title="صورة الإشعار">
        {popup.imageUri ? (
          <View style={[styles.bannerPreview, { backgroundColor: colors.surface, borderColor: colors.border, height: 200 }]}>
            <Image source={{ uri: popup.imageUri }} style={{ width: "100%", height: 200 }} resizeMode="cover" />
            <Pressable onPress={() => update({ imageUri: undefined })} style={[styles.clearBannerBtn, { backgroundColor: colors.destructive }]}>
              <Icon name="x" size={14} color="#FFF" />
            </Pressable>
          </View>
        ) : null}
        <Pressable
          onPress={pickImage}
          disabled={imageLoading}
          style={({ pressed }) => [styles.bannerBtn, { flex: 0, backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed || imageLoading ? 0.5 : 1 }]}
        >
          {imageLoading ? <ActivityIndicator size="small" color={colors.foreground} /> : <Icon name="image" size={18} color={colors.foreground} />}
          <Text style={{ color: colors.foreground, fontFamily: "Cairo_500Medium", fontSize: 13 }}>
            {imageLoading ? "جاري الرفع..." : popup.imageUri ? "تغيير الصورة" : "رفع صورة"}
          </Text>
        </Pressable>
        <Text style={{ color: colors.mutedForeground, fontSize: 11, textAlign: "right", fontFamily: "Cairo_400Regular" }}>
          الصورة تملأ بطاقة الإشعار كاملة.
        </Text>
      </Card>

      <Card title="النص على الصورة">
        <Field
          label="العنوان"
          value={popup.title ?? ""}
          onChange={(text) => update({ title: text })}
          placeholder="مثال: خصومات نهاية الموسم"
        />
        <View style={{ gap: 5 }}>
          <Text style={{ color: colors.mutedForeground, fontFamily: "Cairo_400Regular", fontSize: 11, textAlign: "right" }}>النص</Text>
          <AppTextInput
            style={{
              color: colors.foreground,
              backgroundColor: colors.input,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 10,
              minHeight: 90,
              fontSize: 14,
              fontFamily: "Cairo_400Regular",
            }}
            value={popup.message ?? ""}
            onChangeText={(text) => update({ message: text })}
            placeholder="اكتب نص الإشعار..."
            placeholderTextColor={colors.mutedForeground}
            textAlign="right"
            textAlignVertical="top"
            multiline
          />
        </View>
        <Text style={{ color: colors.mutedForeground, fontSize: 11, textAlign: "right", fontFamily: "Cairo_400Regular" }}>
          يظهر النص أسفل الصورة فوق تظليل متدرج. أي تعديل على الصورة أو النص يجعله يظهر للجميع من جديد.
        </Text>
      </Card>
    </SettingsScreen>
  );
}
