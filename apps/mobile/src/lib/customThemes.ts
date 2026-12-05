import type { ThemeColors } from "@t3tools/shared/themePalettes";
import { getMobileThemeColors, isDarkThemeColor, themeColorWithContrast } from "./mobileTheme";

export const NORD_PALETTE = {
  name: "Nord",
  background: "#2E3440",
  surface: "#3B4252",
  foreground: "#ECEFF4",
  accent: "#88C0D0",
};
export type CustomTheme = typeof NORD_PALETTE & { id: string };
export const colorFields = ["background", "surface", "foreground", "accent"] as const;
export const validHex = (value: unknown): value is string =>
  typeof value === "string" && /^#[a-f\d]{6}$/i.test(value);

export function isCustomTheme(value: unknown): value is CustomTheme {
  if (!value || typeof value !== "object") return false;
  const theme = value as Partial<CustomTheme>;
  return (
    typeof theme.id === "string" &&
    theme.id.length > 0 &&
    typeof theme.name === "string" &&
    theme.name.trim().length > 0 &&
    colorFields.every((field) => validHex(theme[field]))
  );
}

export function customThemeAppearance(theme: CustomTheme) {
  return isDarkThemeColor(theme.background) ? "dark" : "light";
}

export function customThemeColors(theme: CustomTheme): ThemeColors {
  const { background, surface, foreground, accent } = theme;
  const muted = themeColorWithContrast(surface, [surface, background], 4.5);
  const border = themeColorWithContrast(surface, [surface, background], 1.5);
  const onAccent = themeColorWithContrast(background, accent);
  return {
    ...getMobileThemeColors("t3-code", customThemeAppearance(theme)),
    canvas: background,
    chrome: surface,
    toolbar: surface,
    toolbarForeground: foreground,
    toolbarBorder: border,
    toolbarControl: surface,
    toolbarControlForeground: foreground,
    toolbarControlHover: border,
    surface,
    surfaceRaised: surface,
    surfaceOverlay: surface,
    text: foreground,
    textMuted: muted,
    border,
    input: border,
    focus: accent,
    accent,
    accentForeground: onAccent,
    secondary: surface,
    secondaryForeground: foreground,
    muted: surface,
    mutedForeground: muted,
    placeholder: muted,
    secondaryLabel: muted,
    iconMuted: muted,
    accentSurface: surface,
    accentSurfaceForeground: accent,
    messageSurface: surface,
    messageForeground: foreground,
    messageAction: accent,
    messageActionForeground: onAccent,
    messageActionHover: accent,
    codeBackground: surface,
    codeForeground: foreground,
    sidebar: background,
    sidebarForeground: foreground,
    sidebarMutedForeground: muted,
    sidebarControlSurface: surface,
    sidebarRowHover: surface,
    sidebarRowActive: border,
    sidebarRowSelected: border,
    sidebarBorder: border,
    terminalBackground: background,
    terminalForeground: foreground,
    terminalCursor: accent,
  };
}
