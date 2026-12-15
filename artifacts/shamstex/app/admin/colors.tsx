import AppTextInput from "@/components/AppTextInput";
import React, { useCallback, useEffect, useState } from "react";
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
import { useApp, ColorOption } from "@/context/AppContext";
import GoldHeader from "@/components/GoldHeader";
import GoldButton from "@/components/GoldButton";
import { useAdminGuard } from "@/hooks/useAdminGuard";
import { normalizeMuhtasebCode } from "@/lib/muhtaseb";

export default function AdminColorsScreen() {
  useAdminGuard("manage_settings");
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { settings, setSettings } = useApp();

  const makeColorId = (color: ColorOption, index: number) =>
    color.id ?? `color-${index}-${color.name.replace(/\s+/g, "-")}`;
  const [colorList, setColorList] = useState<ColorOption[]>(() =>
    settings.globalColors.map((color, index) => ({ ...color, id: makeColorId(color, index) }))
  );
  const [newName, setNewName] = useState("");
  const [newHex, setNewHex] = useState("#");
  const [newCode, setNewCode] = useState("");
  const [saving, setSaving] = useState(false);
  // Mount the draggable list after the screen transition finishes so the page
  // opens immediately.
  const [listReady, setListReady] = useState(false);
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => setListReady(true));
    return () => task.cancel();
  }, []);

  const bottomPad = Platform.OS === "web" ? 34 : Math.max(insets.bottom, Platform.OS === "android" ? 56 : 16);

  const handleAdd = () => {
    const trimmedName = newName.trim();
    const trimmedHex = newHex.trim();
    if (!trimmedName || !trimmedHex.match(/^#([0-9A-Fa-f]{6})$/)) {
      Alert.alert("خطأ", "أدخل اسماً صحيحاً ورمز HEX صحيح (مثال: #FF5733)");
      return;
    }
    if (colorList.some((c) => c.name.trim().toLocaleLowerCase() === trimmedName.toLocaleLowerCase())) {
      Alert.alert("تنبيه", "هذا الاسم موجود بالفعل");
      return;
    }
    const code = newCode.trim();
    if (code && colorList.some((c) => (c.code ?? "") === code)) {
      Alert.alert("تنبيه", "كود المحتسب هذا مستخدم للون آخر");
      return;
    }
    setColorList((prev) => [{ id: `color-${Date.now()}`, name: trimmedName, hex: trimmedHex, quantity: 50, ...(code ? { code } : {}) }, ...prev]);
    setNewName("");
    setNewHex("#");
    setNewCode("");
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  // Handlers below only use functional state updates, so they are stable and
  // typing in one colour no longer re-renders every row in the list.
  const handleDelete = useCallback((id: string, name: string) => {
    Alert.alert("حذف اللون", `هل تريد حذف اللون "${name}"؟`, [
      { text: "إلغاء", style: "cancel" },
      {
        text: "حذف",
        style: "destructive",
        onPress: () => {
           setColorList((prev) => prev.filter((c) => c.id !== id));
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        },
      },
    ]);
  }, []);

  const handleUpdateHex = useCallback((id: string, hex: string) => {
    setColorList((prev) =>
      prev.map((c) => (c.id === id ? { ...c, hex } : c))
    );
  }, []);

  const handleUpdateName = useCallback((id: string, newNameVal: string) => {
    setColorList((prev) =>
      prev.map((c) => (c.id === id ? { ...c, name: newNameVal } : c))
    );
  }, []);

  const handleUpdateCode = useCallback((id: string, code: string) => {
    setColorList((prev) =>
      prev.map((c) => (c.id === id ? { ...c, code } : c))
    );
  }, []);

  const handleSave = async () => {
    const normalized = colorList.map((color) => {
      const next: ColorOption = { ...color, name: color.name.trim() };
      const code = (color.code ?? "").trim();
      if (code) next.code = code;
      else delete next.code;
      return next;
    });
    const codes = normalized.map((color) => color.code).filter((code): code is string => !!code);
    if (codes.length !== new Set(codes).size) {
      Alert.alert("تنبيه", "يوجد كود محتسب مكرر لأكثر من لون");
      return;
    }
    const names = normalized.map((color) => color.name.toLocaleLowerCase()).filter(Boolean);
    if (names.length !== new Set(names).size || normalized.some((color) => !color.name)) {
      Alert.alert("تنبيه", "يجب أن تكون أسماء الألوان موجودة وغير مكررة");
      return;
    }
    setSaving(true);
    await setSettings({ ...settings, globalColors: normalized });
    setColorList(normalized);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setSaving(false);
    Alert.alert("تم", "تم حفظ الألوان بنجاح");
  };

  const renderItem = useCallback(
    ({ item: color, drag, isActive }: RenderItemParams<ColorOption>) => {
      const hexValid = color.hex.match(/^#[0-9A-Fa-f]{6}$/);
      return (
        <ScaleDecorator>
          <View
            style={[
              styles.colorRow,
              {
                backgroundColor: isActive ? colors.gold + "11" : colors.card,
                borderColor: isActive ? colors.gold + "55" : colors.border,
                borderRadius: colors.radius - 4,
                marginBottom: 8,
              },
            ]}
          >
            <Pressable
               onPress={() => handleDelete(color.id!, color.name)}
              style={({ pressed }) => [styles.deleteBtn, { opacity: pressed ? 0.6 : 1 }]}
            >
              <Icon name="trash-2" size={15} color={colors.destructive} />
            </Pressable>

            <View style={styles.colorFields}>
              <AppTextInput
                style={[styles.smallInput, {
                  color: colors.foreground,
                  backgroundColor: colors.input,
                  borderColor: colors.border,
                  fontFamily: "Cairo_400Regular",
                }]}
                value={color.name}
                 onChangeText={(v) => handleUpdateName(color.id!, v)}
                textAlign="right"
                placeholder="اسم اللون"
                placeholderTextColor={colors.mutedForeground}
              />
              <View style={styles.hexEditRow}>
                <View style={[styles.colorSwatchSm, { backgroundColor: hexValid ? color.hex : "#444" }]} />
                <AppTextInput
                  style={[styles.hexSmall, {
                    color: colors.foreground,
                    backgroundColor: colors.input,
                    borderColor: colors.border,
                    fontFamily: "Cairo_400Regular",
                  }]}
                  value={color.hex}
                   onChangeText={(v) => handleUpdateHex(color.id!, v)}
                  autoCapitalize="characters"
                  maxLength={7}
                  textAlign="right"
                  placeholder="#RRGGBB"
                  placeholderTextColor={colors.mutedForeground}
                />
                <AppTextInput
                  style={[styles.codeSmall, {
                    color: colors.foreground,
                    backgroundColor: colors.input,
                    borderColor: colors.border,
                    fontFamily: "Cairo_400Regular",
                  }]}
                  value={color.code ?? ""}
                  onChangeText={(v) => handleUpdateCode(color.id!, normalizeMuhtasebCode(v))}
                  keyboardType="number-pad"
                  maxLength={6}
                  textAlign="center"
                  placeholder="كود"
                  placeholderTextColor={colors.mutedForeground}
                />
              </View>
            </View>

            <View style={[styles.bigSwatch, { backgroundColor: hexValid ? color.hex : "#333", borderColor: colors.border }]} />

            <Pressable
              onLongPress={drag}
              delayLongPress={150}
              style={[
                styles.dragHandle,
                {
                  backgroundColor: isActive ? colors.gold + "22" : colors.surface,
                  borderColor: isActive ? colors.gold + "44" : colors.border,
                },
              ]}
            >
              <Icon name="grip-vertical" size={18} color={isActive ? colors.gold : colors.mutedForeground} />
            </Pressable>
          </View>
        </ScaleDecorator>
      );
    },
    [colors, handleDelete, handleUpdateHex, handleUpdateName, handleUpdateCode]
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <GoldHeader
        title="لوحة الألوان"
        subtitle={`${colorList.length} لون — اسحب لإعادة الترتيب`}
        onBack={() => router.back()}
      />

      {!listReady ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={colors.gold} />
        </View>
      ) : (
      <DraggableFlatList
        data={colorList}
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={7}
        updateCellsBatchingPeriod={40}
        keyExtractor={(item, index) => item.id ?? `color-${index}`}
        renderItem={renderItem}
        onDragEnd={({ data }) => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          setColorList(data);
        }}
        onDragBegin={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)}
        contentContainerStyle={[styles.listContent, { paddingBottom: bottomPad + 120 }]}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View>
            <View
              style={[styles.addCard, {
                backgroundColor: colors.card,
                borderColor: colors.border,
                marginBottom: 14,
              }]}
            >
              <Text style={[styles.cardTitle, { color: colors.gold, fontFamily: "Cairo_700Bold" }]}>
                إضافة لون جديد
              </Text>
              <View style={styles.hexRow}>
                <View style={[styles.colorPreview, { backgroundColor: newHex.match(/^#[0-9A-Fa-f]{6}$/) ? newHex : "#444" }]} />
                <AppTextInput
                  style={[styles.hexInput, { flex: 1, color: colors.foreground, backgroundColor: colors.input, borderColor: colors.border, fontFamily: "Cairo_400Regular" }]}
                  value={newCode}
                  onChangeText={(v) => setNewCode(normalizeMuhtasebCode(v))}
                  placeholder="كود المحتسب"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  maxLength={6}
                  textAlign="center"
                />
                <AppTextInput
                  style={[styles.hexInput, { flex: 1, color: colors.foreground, backgroundColor: colors.input, borderColor: colors.border, fontFamily: "Cairo_400Regular" }]}
                  value={newHex}
                  onChangeText={setNewHex}
                  placeholder="#FFFFFF"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="characters"
                  maxLength={7}
                  textAlign="right"
                />
                <AppTextInput
                  style={[styles.hexInput, { flex: 2, color: colors.foreground, backgroundColor: colors.input, borderColor: colors.border, fontFamily: "Cairo_400Regular" }]}
                  value={newName}
                  onChangeText={setNewName}
                  placeholder="اسم اللون (مثال: أبيض)"
                  placeholderTextColor={colors.mutedForeground}
                  textAlign="right"
                />
              </View>
              <GoldButton
                label="إضافة اللون"
                onPress={handleAdd}
                variant="outline"
                size="sm"
                style={{ alignSelf: "flex-end" }}
                disabled={!newName.trim() || !newHex.match(/^#[0-9A-Fa-f]{6}$/)}
              />
            </View>
            <Text style={[styles.listHeader, { color: colors.gold, fontFamily: "Cairo_700Bold" }]}>
              الألوان الحالية ({colorList.length})
            </Text>
          </View>
        }
      />
      )}

      <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: bottomPad, position: "absolute", bottom: 0, left: 0, right: 0 }]}>
        <GoldButton label="حفظ الألوان" onPress={handleSave} loading={saving} style={{ flex: 1 }} size="lg" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  addCard: { borderWidth: 1, borderRadius: 12, padding: 16, gap: 12 },
  cardTitle: { fontSize: 15, textAlign: "right" },
  hexRow: { flexDirection: "row-reverse", gap: 8, alignItems: "center" },
  colorPreview: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: "#444" },
  hexInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 10, fontSize: 13 },
  listContent: { paddingHorizontal: 16, paddingTop: 14 },
  listHeader: { fontSize: 14, textAlign: "right", marginBottom: 10 },
  colorRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    padding: 10,
    borderWidth: 1,
  },
  deleteBtn: { padding: 6 },
  colorFields: { flex: 1, gap: 6 },
  smallInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, fontSize: 13 },
  hexEditRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8 },
  colorSwatchSm: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: "#444" },
  hexSmall: { flex: 1, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, fontSize: 12 },
  codeSmall: { width: 64, borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 7, fontSize: 12 },
  bigSwatch: { width: 46, height: 46, borderRadius: 10, borderWidth: 1 },
  dragHandle: {
    width: 32,
    height: 46,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
});
