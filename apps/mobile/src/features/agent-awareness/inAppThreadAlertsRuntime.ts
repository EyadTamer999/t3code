import { enabledEnvironmentIds } from "@t3tools/client-runtime/state/connections";
import type { PendingSubagentRequest } from "@t3tools/client-runtime/state/models";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { AppState } from "react-native";

import { environmentCatalog } from "../../connection/catalog";
import { appAtomRegistry } from "../../state/atom-registry";
import { mobilePreferencesAtom } from "../../state/preferences";
import { environmentPresentations } from "../../state/presentation";
import { environmentThreadShells } from "../../state/threads";
import { supportsAgentAwarenessPush } from "./capabilities";
import {
  type InAppThreadAlert,
  type InAppThreadAlertMemory,
  type InAppThreadAlertSnapshot,
  inAppThreadAlertSnapshot,
  nextInAppThreadAlerts,
  pickInAppThreadAlert,
} from "./inAppThreadAlerts";
import { threadDeepLinkOnScreen } from "./notificationPayload";
import { agentAwarenessNotificationsReady } from "./remoteRegistration";

const ALERT_DURATION_MS = 6_000;

const threadOnScreenAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:in-app-thread-alerts:on-screen"),
);

export const inAppThreadAlertAtom = Atom.make<InAppThreadAlert | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:in-app-thread-alerts:current"),
);

/** Called with the workspace pathname on every root navigation state change. */
export function setInAppThreadAlertPathname(pathname: string): void {
  appAtomRegistry.set(threadOnScreenAtom, threadDeepLinkOnScreen(pathname));
}

export function dismissInAppThreadAlert(alert: InAppThreadAlert): void {
  // A newer alert can replace this one while its swipe animates out.
  if (appAtomRegistry.get(inAppThreadAlertAtom) === alert) {
    appAtomRegistry.set(inAppThreadAlertAtom, null);
  }
}

// Streaming ticks replace only the running thread's shell, so the others reuse their snapshot.
const snapshotCache = new WeakMap<
  OrchestrationV2ThreadShell,
  { readonly request: PendingSubagentRequest | null; readonly snapshot: InAppThreadAlertSnapshot }
>();

let previousSnapshots: ReadonlyArray<InAppThreadAlertSnapshot> = [];
const snapshotsAtom = Atom.make((get) => {
  const next: InAppThreadAlertSnapshot[] = [];
  for (const environmentId of enabledEnvironmentIds(get(environmentCatalog.catalogValueAtom))) {
    if (get(environmentPresentations.connectionPhaseAtom(environmentId)) !== "connected") continue;
    const requests = get(environmentThreadShells.pendingSubagentRequestsAtom(environmentId));
    for (const thread of get(environmentThreadShells.environmentThreadsAtom(environmentId))) {
      if (thread.archivedAt !== null) continue;
      const request = requests.get(thread.id) ?? null;
      const cached = snapshotCache.get(thread);
      if (cached?.request === request) {
        next.push(cached.snapshot);
        continue;
      }
      const snapshot = inAppThreadAlertSnapshot(environmentId, thread, request);
      snapshotCache.set(thread, { request, snapshot });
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

function alertsWanted(): boolean {
  const preferences = appAtomRegistry.get(mobilePreferencesAtom);
  return (
    AppState.currentState === "active" &&
    AsyncResult.isSuccess(preferences) &&
    preferences.value.inAppThreadAlertsEnabled !== false &&
    // The OS already shows a push banner for another thread while the app is open.
    !(supportsAgentAwarenessPush() && agentAwarenessNotificationsReady())
  );
}

/**
 * App-lifetime: watches every connected thread's awareness phase and raises a banner when one
 * that is not on screen finishes, fails, or starts waiting on the user.
 */
export function installInAppThreadAlerts(): () => void {
  let memory: InAppThreadAlertMemory = new Map();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const unsubscribeSnapshots = appAtomRegistry.subscribe(
    snapshotsAtom,
    (threads) => {
      const result = nextInAppThreadAlerts(
        memory,
        threads,
        appAtomRegistry.get(threadOnScreenAtom),
      );
      memory = result.memory;
      const alert = pickInAppThreadAlert(result.alerts);
      if (alert === null || !alertsWanted()) return;
      appAtomRegistry.set(inAppThreadAlertAtom, alert);
      clearTimer();
      timer = setTimeout(() => dismissInAppThreadAlert(alert), ALERT_DURATION_MS);
    },
    { immediate: true },
  );
  const unsubscribeScreen = appAtomRegistry.subscribe(threadOnScreenAtom, (deepLink) => {
    const alert = appAtomRegistry.get(inAppThreadAlertAtom);
    if (alert !== null && alert.deepLink === deepLink) dismissInAppThreadAlert(alert);
  });

  return () => {
    clearTimer();
    unsubscribeSnapshots();
    unsubscribeScreen();
    appAtomRegistry.set(inAppThreadAlertAtom, null);
  };
}
