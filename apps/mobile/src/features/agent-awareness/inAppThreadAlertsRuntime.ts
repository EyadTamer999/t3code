import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { PendingSubagentRequest } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { AccessibilityInfo, AppState } from "react-native";

import { environmentCatalog } from "../../connection/catalog";
import { appAtomRegistry } from "../../state/atom-registry";
import { mobilePreferencesAtom } from "../../state/preferences";
import { environmentPresentations } from "../../state/presentation";
import { environmentShell } from "../../state/shell";
import { environmentThreadShells } from "../../state/threads";
import { supportsAgentAwarenessPush } from "./capabilities";
import {
  type InAppThreadAlert,
  type InAppThreadAlertMemory,
  type InAppThreadAlertSnapshot,
  inAppThreadAlertSnapshot,
  nextInAppThreadAlertQueue,
  nextInAppThreadAlerts,
} from "./inAppThreadAlerts";
import { threadDeepLinkOnScreen } from "./notificationPayload";
import { agentAwarenessAlertsDelivered } from "./remoteRegistration";

const ALERT_DURATION_MS = 6_000;
// Long enough for a screen reader to finish the banner and reach its Open button.
const SCREEN_READER_ALERT_DURATION_MS = 20_000;

const threadOnScreenAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:in-app-thread-alerts:on-screen"),
);

/** Alerts waiting to be shown; the first one is on screen. */
const alertQueueAtom = Atom.make<ReadonlyArray<InAppThreadAlert>>([]).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:in-app-thread-alerts:queue"),
);

export const inAppThreadAlertAtom = Atom.make((get) => get(alertQueueAtom)[0] ?? null).pipe(
  Atom.withLabel("mobile:in-app-thread-alerts:current"),
);

/** Called with the workspace pathname on every root navigation state change. */
export function setInAppThreadAlertPathname(pathname: string): void {
  appAtomRegistry.set(threadOnScreenAtom, threadDeepLinkOnScreen(pathname));
}

export function dismissInAppThreadAlert(alert: InAppThreadAlert): void {
  const queue = appAtomRegistry.get(alertQueueAtom);
  // A newer alert can replace this one while its swipe animates out.
  if (queue.includes(alert)) {
    appAtomRegistry.set(
      alertQueueAtom,
      queue.filter((queued) => queued !== alert),
    );
  }
}

// Streaming ticks replace only the running thread's shell, so the others reuse their snapshot.
const snapshotCache = new WeakMap<
  OrchestrationV2ThreadShell,
  {
    readonly request: PendingSubagentRequest | null;
    readonly live: boolean;
    readonly snapshot: InAppThreadAlertSnapshot;
  }
>();

let previousSnapshots: ReadonlyArray<InAppThreadAlertSnapshot> = [];
const snapshotsAtom = Atom.make((get) => {
  const next: InAppThreadAlertSnapshot[] = [];
  for (const environmentId of enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))) {
    if (get(environmentPresentations.connectionPhaseAtom(environmentId)) !== "connected") continue;
    // The session opens before the shell catches up; until then rows can predate the app closing.
    const live = get(environmentShell.statusAtom(environmentId)) === "live";
    const requests = get(environmentThreadShells.pendingSubagentRequestsAtom(environmentId));
    for (const thread of get(environmentThreadShells.environmentThreadsAtom(environmentId))) {
      if (thread.archivedAt !== null) continue;
      const request = requests.get(thread.id) ?? null;
      const cached = snapshotCache.get(thread);
      if (cached?.request === request && cached.live === live) {
        next.push(cached.snapshot);
        continue;
      }
      const snapshot = inAppThreadAlertSnapshot(environmentId, thread, request, live);
      snapshotCache.set(thread, { request, live, snapshot });
      next.push(snapshot);
    }
  }
  if (
    next.length === previousSnapshots.length &&
    next.every((snapshot, index) => snapshot === previousSnapshots[index])
  ) {
    return previousSnapshots;
  }
  previousSnapshots = next;
  return next;
}).pipe(Atom.withLabel("mobile:in-app-thread-alerts:snapshots"));

/** Turned off by the user, or the OS already shows a push banner for another thread. */
function alertsSuppressed(): boolean {
  const preferences = appAtomRegistry.get(mobilePreferencesAtom);
  return (
    (AsyncResult.isSuccess(preferences) && preferences.value.inAppThreadAlertsEnabled === false) ||
    (supportsAgentAwarenessPush() && agentAwarenessAlertsDelivered())
  );
}

function alertsWanted(): boolean {
  const preferences = appAtomRegistry.get(mobilePreferencesAtom);
  return (
    AppState.currentState === "active" && AsyncResult.isSuccess(preferences) && !alertsSuppressed()
  );
}

/**
 * App-lifetime: watches every connected thread's awareness phase and raises a banner when one
 * that is not on screen finishes, fails, or starts waiting on the user.
 */
export function installInAppThreadAlerts(): () => void {
  let memory: InAppThreadAlertMemory = new Map();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let shownAlert: InAppThreadAlert | null = null;
  let screenReaderEnabled = false;
  void AccessibilityInfo.isScreenReaderEnabled().then(
    (enabled) => {
      screenReaderEnabled = enabled;
    },
    () => {},
  );
  const screenReaderSubscription = AccessibilityInfo.addEventListener(
    "screenReaderChanged",
    (enabled) => {
      screenReaderEnabled = enabled;
    },
  );
  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const unsubscribeSnapshots = appAtomRegistry.subscribe(
    snapshotsAtom,
    (threads) => {
      const deepLinkOnScreen = appAtomRegistry.get(threadOnScreenAtom);
      const result = nextInAppThreadAlerts(memory, threads, deepLinkOnScreen);
      memory = result.memory;
      appAtomRegistry.set(
        alertQueueAtom,
        // Banners queued before alerts were suppressed must not keep playing.
        alertsSuppressed()
          ? []
          : nextInAppThreadAlertQueue(
              appAtomRegistry.get(alertQueueAtom),
              alertsWanted() ? result.alerts : [],
              threads,
              deepLinkOnScreen,
            ),
      );
    },
    { immediate: true },
  );
  // Turning in-app alerts off clears what is already queued, not just new alerts.
  const unsubscribePreferences = appAtomRegistry.subscribe(mobilePreferencesAtom, () => {
    if (alertsSuppressed() && appAtomRegistry.get(alertQueueAtom).length > 0) {
      appAtomRegistry.set(alertQueueAtom, []);
    }
  });
  const unsubscribeScreen = appAtomRegistry.subscribe(threadOnScreenAtom, (deepLink) => {
    const queue = appAtomRegistry.get(alertQueueAtom);
    if (queue.some((alert) => alert.deepLink === deepLink)) {
      appAtomRegistry.set(
        alertQueueAtom,
        queue.filter((alert) => alert.deepLink !== deepLink),
      );
    }
  });
  // Each banner gets its own full time on screen, including one that moves up after another.
  const unsubscribeQueue = appAtomRegistry.subscribe(
    inAppThreadAlertAtom,
    (alert) => {
      if (alert === shownAlert) return;
      shownAlert = alert;
      clearTimer();
      if (alert === null) return;
      timer = setTimeout(
        () => dismissInAppThreadAlert(alert),
        screenReaderEnabled ? SCREEN_READER_ALERT_DURATION_MS : ALERT_DURATION_MS,
      );
    },
    { immediate: true },
  );

  return () => {
    clearTimer();
    screenReaderSubscription.remove();
    unsubscribeSnapshots();
    unsubscribeScreen();
    unsubscribePreferences();
    unsubscribeQueue();
    appAtomRegistry.set(alertQueueAtom, []);
  };
}
