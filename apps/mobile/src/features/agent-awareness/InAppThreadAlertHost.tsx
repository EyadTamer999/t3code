import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react-native";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Toast } from "../../components/ui/Toast";
import type { InAppThreadAlert } from "./inAppThreadAlerts";
import { dismissInAppThreadAlert, inAppThreadAlertAtom } from "./inAppThreadAlertsRuntime";

/** The banner for another thread that finished, failed, or needs the user. */
export function InAppThreadAlertHost(props: { readonly onOpen: (deepLink: string) => void }) {
  const alert = useAtomValue(inAppThreadAlertAtom);
  const insets = useSafeAreaInsets();
  if (alert === null) return null;
  return (
    <View
      className="absolute z-[100]"
      style={{
        top: insets.top + 8,
        left: Math.max(insets.left, Platform.OS === "ios" ? 16 : 12),
        right: Math.max(insets.right, Platform.OS === "ios" ? 16 : 12),
      }}
      pointerEvents="box-none"
    >
      {/* Keyed so a newer alert remounts and cancels the swipe tracking the old one. */}
      <InAppThreadAlertBanner
        key={alert.deepLink + alert.kind}
        alert={alert}
        onOpen={props.onOpen}
      />
    </View>
  );
}

function InAppThreadAlertBanner(props: {
  readonly alert: InAppThreadAlert;
  readonly onOpen: (deepLink: string) => void;
}) {
  const gt = useGT();
  const { alert } = props;
  const title = alert.title;
  const message =
    alert.kind === "completed"
      ? gt`Finished: ${{ title }}`
      : alert.kind === "failed"
        ? gt`Failed: ${{ title }}`
        : alert.kind === "waiting_for_input"
          ? gt`Needs your input: ${{ title }}`
          : gt`Needs approval: ${{ title }}`;
  const open = () => {
    dismissInAppThreadAlert(alert);
    props.onOpen(alert.deepLink);
  };
  return (
    <Pressable onPress={open} accessible={false}>
      <Toast
        message={message}
        singleLine
        tone={
          alert.kind === "failed" ? "danger" : alert.kind === "completed" ? "success" : "warning"
        }
        action={{ label: gt({ context: "verb, opens a thread" })`Open`, onPress: open }}
        dismissMode="swipe"
        onDismiss={() => dismissInAppThreadAlert(alert)}
      />
    </Pressable>
  );
}
