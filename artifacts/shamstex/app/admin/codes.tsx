import AppTextInput from "@/components/AppTextInput";
import React, { useEffect, useMemo, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Icon from "@/components/Icon";
import GoldHeader from "@/components/GoldHeader";
import GoldButton from "@/components/GoldButton";
import { KeyboardAwareScroll } from "@/components/KeyboardAware";
import { useColors } from "@/hooks/useColors";
import { useAdminGuard } from "@/hooks/useAdminGuard";
import { useApp, ColorOption, CompanionMaterial, Product } from "@/context/AppContext";
import { normalizeMuhtasebCode } from "@/lib/muhtaseb";
import { FS } from "@/lib/firebase";

// «الأكواد»: one place to type the «المحتسب» codes only.
//   - أكواد الخامات: every product (+ companion materials) → muhtasebCode
//   - أكواد الألوان: every colour of the palette → code
// Nothing else on a product / colour / material is changed by this screen.

type TabKey = "fabrics" | "colors";

const companionKey = (id: string) => `companion:${id}`;
const colorKey = (c: ColorOption, index: number) => c.id ?? `idx:${index}:${c.name}`;

export default function AdminCodesScreen() {
  const authorized = useAdminGuard("edit_products");
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user, products, settings, updateProductsBatch } = useApp();
  const bottomPad = Platform.OS === "web" ? 34 : Math.max(insets.bottom, Platform.OS === "android" ? 24 : 0);

  // Admin, or a supervisor who can edit products. Employees never.
  const allowed = authorized && (user?.role === "admin" || user?.role === "supervisor");
  useEffect(() => {
    if (user && authorized && !allowed) router.replace("/(tabs)");
  }, [user, authorized, allowed]);

  const [tab, setTab] = useState<TabKey>("fabrics");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  // Only the codes the user typed on this screen (key → code). Untouched rows
  // always show the live value, so a code saved elsewhere is never hidden.
  const [fabricEdits, setFabricEdits] = useState<Record<string, string>>({});
  const [colorEdits, setColorEdits] = useState<Record<string, string>>({});

  const companions: CompanionMaterial[] = settings.companionMaterials ?? [];
  const palette: ColorOption[] = settings.globalColors ?? [];

  const fabricValue = (key: string, current?: string) =>
    key in fabricEdits ? fabricEdits[key] : String(current ?? "");
  const colorValue = (key: string, current?: string) =>
    key in colorEdits ? colorEdits[key] : String(current ?? "");

  const changedProducts: Product[] = useMemo(
    () =>
      products
        .filter((p) => p.id in fabricEdits && fabricEdits[p.id].trim() !== String(p.muhtasebCode ?? "").trim())
        .map((p) => ({ ...p, muhtasebCode: fabricEdits[p.id].trim() || undefined })),
    [products, fabricEdits]
  );
  const companionsChanged = companions.some((m) => {
    const k = companionKey(m.id);
    return k in fabricEdits && fabricEdits[k].trim() !== String(m.muhtasebCode ?? "").trim();
  });
  const colorsChanged = palette.some((c, i) => {
    const k = colorKey(c, i);
    return k in colorEdits && colorEdits[k].trim() !== String(c.code ?? "").trim();
  });
  const dirty = changedProducts.length > 0 || companionsChanged || colorsChanged;

  const q = search.trim().toLocaleLowerCase();
  const match = (name: string) => !q || name.toLocaleLowerCase().includes(q);

  const missingFabric =
    products.filter((p) => !fabricValue(p.id, p.muhtasebCode).trim()).length +
    companions.filter((m) => !fabricValue(companionKey(m.id), m.muhtasebCode).trim()).length;
  const missingColor = palette.filter((c, i) => !colorValue(colorKey(c, i), c.code).trim()).length;

  const doSave = async () => {
    setSaving(true);
    const failed: string[] = [];
    try {
      if (changedProducts.length > 0) {
        try {
          await updateProductsBatch(changedProducts);
        } catch {
          failed.push("أكواد الخامات");
        }
      }
      if (companionsChanged || colorsChanged) {
        const nextCompanions = companionsChanged
          ? companions.map((m) => {
              const k = companionKey(m.id);
              if (!(k in fabricEdits)) return m;
              const code = fabricEdits[k].trim();
              const { muhtasebCode: _old, ...rest } = m;
              return code ? { ...rest, muhtasebCode: code } : rest;
            })
          : undefined;
        const nextColors = colorsChanged
          ? palette.map((c, i) => {
              const k = colorKey(c, i);
              if (!(k in colorEdits)) return c;
              const code = colorEdits[k].trim();
              const { code: _old, ...rest } = c;
              return code ? { ...rest, code } : rest;
            })
          : undefined;
        try {
          await FS.saveCodeSettings({ globalColors: nextColors, companionMaterials: nextCompanions });
        } catch {
          failed.push(colorsChanged ? "أكواد الألوان" : "أكواد الخامات المرافقة");
        }
      }
      if (failed.length > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert("تعذّر الحفظ", `لم يتم حفظ: ${failed.join("، ")}. تأكد من الاتصال بالإنترنت ومن صلاحياتك ثم حاول مجدداً.`);
        return;
      }
      setFabricEdits({});
      setColorEdits({});
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert("تم", "تم حفظ الأكواد بنجاح");
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (saving || !dirty) return;
    // A colour code must belong to one colour only.
    const colorCodes = palette
      .map((c, i) => colorValue(colorKey(c, i), c.code).trim())
      .filter(Boolean);
    const dupColor = colorCodes.find((code, i) => colorCodes.indexOf(code) !== i);
    if (dupColor) {
      Alert.alert("تنبيه", `كود اللون ${dupColor} مستخدم لأكثر من لون`);
      return;
    }
    // Same fabric code on two fabrics is unusual — warn, but let the user decide.
    const fabricCodes = [
      ...products.map((p) => fabricValue(p.id, p.muhtasebCode).trim()),
      ...companions.map((m) => fabricValue(companionKey(m.id), m.muhtasebCode).trim()),
    ].filter(Boolean);
    const dupFabric = fabricCodes.find((code, i) => fabricCodes.indexOf(code) !== i);
    if (dupFabric) {
      Alert.alert("تنبيه", `كود الخامة ${dupFabric} مستخدم لأكثر من خامة. هل تريد الحفظ على أي حال؟`, [
        { text: "رجوع", style: "cancel" },
        { text: "حفظ", onPress: doSave },
      ]);
      return;
    }
    doSave();
  };

  const handleBack = () => {
    if (!dirty) {
      router.back();
      return;
    }
    Alert.alert("تعديلات غير محفوظة", "لم تحفظ الأكواد التي أدخلتها. هل تريد الخروج دون حفظ؟", [
      { text: "البقاء", style: "cancel" },
      { text: "خروج دون حفظ", style: "destructive", onPress: () => router.back() },
    ]);
  };

  if (!allowed) return null;

  const renderRow = (
    key: string,
    name: string,
    value: string,
    onChange: (v: string) => void,
    opts: { hex?: string; subtitle?: string; placeholder: string; maxLength: number }
  ) => (
    <View key={key} style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {opts.hex ? (
        <View style={[styles.swatch, { backgroundColor: /^#[0-9A-Fa-f]{6}$/.test(opts.hex) ? opts.hex : "#444", borderColor: colors.border }]} />
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={2}>{name}</Text>
        {opts.subtitle ? (
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>{opts.subtitle}</Text>
        ) : null}
      </View>
      <AppTextInput
        style={[styles.codeInput, {
          color: colors.foreground,
          backgroundColor: colors.input,
          borderColor: value.trim() ? colors.gold + "66" : colors.border,
          fontFamily: "Cairo_600SemiBold",
        }]}
        value={value}
        onChangeText={(v) => onChange(normalizeMuhtasebCode(v))}
        keyboardType="number-pad"
        maxLength={opts.maxLength}
        textAlign="center"
        placeholder={opts.placeholder}
        placeholderTextColor={colors.mutedForeground}
      />
    </View>
  );

  const tabs: { key: TabKey; label: string; icon: string; missing: number }[] = [
    { key: "fabrics", label: "أكواد الخامات", icon: "layers", missing: missingFabric },
    { key: "colors", label: "أكواد الألوان", icon: "droplet", missing: missingColor },
  ];

  const visibleProducts = products.filter((p) => match(p.name));
  const visibleCompanions = companions.filter((m) => match(m.name));
  const visibleColors = palette.map((c, i) => ({ c, i })).filter(({ c }) => match(c.name));

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <GoldHeader title="الأكواد" subtitle="أكواد المحتسب للخامات والألوان" onBack={handleBack} />

      <View style={[styles.tabBar, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => { setTab(t.key); setSearch(""); }}
              style={[styles.tab, { borderBottomColor: active ? colors.gold : "transparent" }]}
            >
              <Icon name={t.icon} size={16} color={active ? colors.gold : colors.mutedForeground} />
              <Text style={{ fontSize: 13, color: active ? colors.gold : colors.mutedForeground, fontFamily: active ? "Cairo_700Bold" : "Cairo_400Regular" }}>
                {t.label}
              </Text>
              {t.missing > 0 ? (
                <View style={[styles.badge, { backgroundColor: "#F39C1222" }]}>
                  <Text style={{ color: "#F39C12", fontSize: 11, fontFamily: "Cairo_600SemiBold" }}>{t.missing}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      <KeyboardAwareScroll
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 16, paddingBottom: bottomPad + 110, gap: 8 }}
      >
        <AppTextInput
          style={[styles.search, { color: colors.foreground, backgroundColor: colors.input, borderColor: colors.border, fontFamily: "Cairo_400Regular" }]}
          value={search}
          onChangeText={setSearch}
          placeholder={tab === "fabrics" ? "ابحث عن خامة" : "ابحث عن لون"}
          placeholderTextColor={colors.mutedForeground}
          textAlign="right"
        />

        {tab === "fabrics" ? (
          <>
            {visibleProducts.map((p) =>
              renderRow(p.id, p.name, fabricValue(p.id, p.muhtasebCode),
                (v) => setFabricEdits((prev) => ({ ...prev, [p.id]: v })),
                { subtitle: p.category, placeholder: "كود الخامة", maxLength: 10 })
            )}
            {visibleCompanions.length > 0 ? (
              <Text style={[styles.section, { color: colors.gold }]}>الخامات المرافقة</Text>
            ) : null}
            {visibleCompanions.map((m) => {
              const k = companionKey(m.id);
              return renderRow(k, m.name, fabricValue(k, m.muhtasebCode),
                (v) => setFabricEdits((prev) => ({ ...prev, [k]: v })),
                { placeholder: "كود الخامة", maxLength: 10 });
            })}
            {visibleProducts.length === 0 && visibleCompanions.length === 0 ? (
              <Text style={[styles.empty, { color: colors.mutedForeground }]}>
                {q ? "لا توجد خامة بهذا الاسم" : "لم تتم إضافة خامات بعد"}
              </Text>
            ) : null}
          </>
        ) : (
          <>
            {visibleColors.map(({ c, i }) => {
              const k = colorKey(c, i);
              return renderRow(k, c.name, colorValue(k, c.code),
                (v) => setColorEdits((prev) => ({ ...prev, [k]: v })),
                { hex: c.hex, placeholder: "كود اللون", maxLength: 6 });
            })}
            {visibleColors.length === 0 ? (
              <Text style={[styles.empty, { color: colors.mutedForeground }]}>
                {q ? "لا يوجد لون بهذا الاسم" : "لم تتم إضافة ألوان بعد"}
              </Text>
            ) : null}
          </>
        )}
      </KeyboardAwareScroll>

      <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: bottomPad + 12 }]}>
        <GoldButton label="حفظ الأكواد" onPress={handleSave} loading={saving} disabled={!dirty} style={{ flex: 1 }} size="lg" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  tabBar: { flexDirection: "row-reverse", borderBottomWidth: 1 },
  tab: {
    flex: 1,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderBottomWidth: 2,
  },
  badge: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 10 },
  search: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, marginBottom: 4 },
  row: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderWidth: 1,
    borderRadius: 10,
  },
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1 },
  name: { fontSize: 14, textAlign: "right", fontFamily: "Cairo_600SemiBold" },
  subtitle: { fontSize: 11, textAlign: "right", fontFamily: "Cairo_400Regular" },
  codeInput: { width: 110, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 8, fontSize: 14 },
  section: { fontSize: 14, textAlign: "right", fontFamily: "Cairo_700Bold", marginTop: 10 },
  empty: { fontSize: 13, textAlign: "center", fontFamily: "Cairo_400Regular", marginTop: 24 },
  footer: { position: "absolute", bottom: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
});
