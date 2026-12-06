import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { useGT } from "gt-react-native";
import { AppText as Text, AppTextInput } from "../../../../components/ui/AppText";
import { Button } from "../../../../components/ui/Button";
import {
  colorFields,
  customThemeAppearance,
  isCustomTheme,
  NORD_PALETTE,
  validHex,
  type CustomTheme,
} from "../../../../lib/customThemes";
import { uuidv4 } from "../../../../lib/uuid";
import type { Preferences } from "../../../../persistence/mobile-preferences";
import { saveMobilePreferences } from "../../../../state/preferences";
import { useAtomCommand } from "../../../../state/use-atom-command";
import { useAppearancePreferences } from "../AppearancePreferencesProvider";

export function CustomThemesSection() {
  const gt = useGT();
  const { customThemes, selectedCustomThemes, themeAppearance, isReady } =
    useAppearancePreferences();
  const save = useAtomCommand(saveMobilePreferences);
  const [draft, setDraft] = useState<CustomTheme | null>(null);
  const [busy, setBusy] = useState(false);
  const labels = {
    background: gt`Background`,
    surface: gt`Surface`,
    foreground: gt`Text color`,
    accent: gt`Accent color`,
  };

  async function persist(transform: (current: Preferences) => Partial<Preferences>) {
    setBusy(true);
    // No try/finally: the React Compiler can't lower a try without a catch clause.
    const result = await save({ transform }).catch(() => null);
    setBusy(false);
    if (result?._tag === "Success") setDraft(null);
    else Alert.alert(gt`Could not save theme changes.`);
  }

  function apply(theme: CustomTheme, editing: boolean) {
    const appearance = customThemeAppearance(theme);
    const key = appearance === "dark" ? "customDarkThemeId" : "customLightThemeId";
    const other = appearance === "dark" ? "customLightThemeId" : "customDarkThemeId";
    void persist((current) => {
      const themes = current.customThemes ?? [];
      return {
        ...(editing
          ? {
              customThemes: themes.some((t) => t.id === theme.id)
                ? themes.map((t) => (t.id === theme.id ? theme : t))
                : [...themes, theme],
            }
          : {}),
        ...(current[other] === theme.id ? { [other]: null } : {}),
        ...(themeAppearance !== appearance ? { themeMode: appearance } : {}),
        [key]: theme.id,
      };
    });
  }

  function remove(theme: CustomTheme) {
    Alert.alert(gt`Delete theme?`, theme.name, [
      { text: gt`Cancel`, style: "cancel" },
      {
        text: gt`Delete`,
        style: "destructive",
        onPress: () =>
          void persist((current) => ({
            customThemes: current.customThemes?.filter((t) => t.id !== theme.id) ?? [],
            ...(current.customDarkThemeId === theme.id ? { customDarkThemeId: null } : {}),
            ...(current.customLightThemeId === theme.id ? { customLightThemeId: null } : {}),
          })),
      },
    ]);
  }

  return (
    <View className="gap-3">
      <Text className="px-2 text-sm font-t3-medium text-foreground-muted">{gt`Custom themes`}</Text>
      {customThemes.map((theme) => {
        const selected = selectedCustomThemes[themeAppearance]?.id === theme.id;
        return (
          <View
            key={theme.id}
            className="flex-row flex-wrap items-center gap-2 rounded-2xl bg-grouped-card p-3"
          >
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={theme.name}
              disabled={busy || !!draft}
              onPress={() => apply(theme, false)}
              className="min-h-12 min-w-28 flex-1 flex-row items-center gap-2"
            >
              <View
                className="size-6 rounded-full border"
                style={{
                  backgroundColor: theme.background,
                  borderColor: theme.accent,
                  borderWidth: 4,
                }}
              />
              <Text className="flex-1 text-foreground">{theme.name}</Text>
              {selected && <Text>✓</Text>}
            </Pressable>
            <Button
              label={gt`Edit`}
              size="compact"
              disabled={busy || !!draft}
              onPress={() => setDraft(theme)}
            />
          </View>
        );
      })}
      {!draft ? (
        <Button
          label={gt`Create theme`}
          disabled={!isReady || busy}
          onPress={() => setDraft({ ...NORD_PALETTE, id: uuidv4() })}
        />
      ) : (
        <View className="gap-3 rounded-2xl bg-grouped-card p-4">
          <Text>{gt`Theme name`}</Text>
          <AppTextInput
            accessibilityLabel={gt`Theme name`}
            editable={!busy}
            value={draft.name}
            maxLength={80}
            onChangeText={(name) => setDraft({ ...draft, name })}
          />
          {colorFields.map((field) => (
            <View key={field} className="gap-1">
              <Text>{labels[field]}</Text>
              <View className="flex-row items-center gap-3">
                <View
                  className="size-7 rounded-full border border-border"
                  style={{ backgroundColor: validHex(draft[field]) ? draft[field] : "transparent" }}
                />
                <AppTextInput
                  accessibilityLabel={labels[field]}
                  className="flex-1"
                  value={draft[field]}
                  editable={!busy}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={7}
                  placeholder="#RRGGBB"
                  onChangeText={(value) => setDraft({ ...draft, [field]: value })}
                />
              </View>
            </View>
          ))}
          {colorFields.every((key) => validHex(draft[key])) && (
            <View className="rounded-xl p-3" style={{ backgroundColor: draft.background }}>
              <View
                className="rounded-lg border-l-4 p-3"
                style={{ backgroundColor: draft.surface, borderLeftColor: draft.accent }}
              >
                <Text style={{ color: draft.foreground }}>{draft.name.trim() || gt`Preview`}</Text>
              </View>
            </View>
          )}
          <View className="flex-row flex-wrap gap-2">
            <Button
              label={gt`Save and apply`}
              tone="primary"
              disabled={busy || !isCustomTheme(draft)}
              onPress={() => apply({ ...draft, name: draft.name.trim() }, true)}
            />
            <Button label={gt`Cancel`} disabled={busy} onPress={() => setDraft(null)} />
            {customThemes.some((t) => t.id === draft.id) && (
              <Button
                label={gt`Delete`}
                tone="danger"
                disabled={busy}
                onPress={() => remove(draft)}
              />
            )}
          </View>
        </View>
      )}
    </View>
  );
}
