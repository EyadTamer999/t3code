import Constants from "expo-constants";
import { Platform } from "react-native";
import { supportsAndroidAgentNotifications } from "./androidNotifications";

export function supportsAgentAwarenessPush() {
  return agentAwarenessPushUnavailableReason() === null;
}

/**
 * Why this build cannot receive agent push notifications or Live Activities. Apple refuses push
 * entitlements to Personal Team signing, and older Android builds lack the native module.
 */
export function agentAwarenessPushUnavailableReason():
  | "personal-team-build"
  | "outdated-build"
  | "platform"
  | null {
  if (Platform.OS === "android")
    return supportsAndroidAgentNotifications() ? null : "outdated-build";
  if (Platform.OS !== "ios") return "platform";
  return Constants.expoConfig?.extra?.iosPersonalTeamBuild === true ? "personal-team-build" : null;
}
