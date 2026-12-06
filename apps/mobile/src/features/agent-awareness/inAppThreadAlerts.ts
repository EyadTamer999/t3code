import {
  type EnvironmentId,
  type OrchestrationV2ThreadShell,
  RuntimeRequestId,
} from "@t3tools/contracts";
import type { PendingSubagentRequest } from "@t3tools/client-runtime/state/models";
import { type AgentAwarenessPhase, projectThreadAwarenessV2 } from "@t3tools/shared/agentAwareness";

export type InAppThreadAlertKind =
  | "completed"
  | "failed"
  | "waiting_for_input"
  | "waiting_for_approval";

export interface InAppThreadAlertSnapshot {
  /** The thread's deep link, which also keys it. */
  readonly deepLink: string;
  readonly title: string;
  readonly phase: AgentAwarenessPhase | null;
  /** So a second question, asked after the first was answered, alerts again. */
  readonly requestId: string | null;
  /**
   * Whether the environment's shell is live. Cached or synchronizing rows can be from before
   * the app was closed, so they never set the baseline the live rows are compared with.
   */
  readonly live: boolean;
}

export interface InAppThreadAlert {
  readonly deepLink: string;
  readonly title: string;
  readonly kind: InAppThreadAlertKind;
}

type MemoryEntry = Pick<InAppThreadAlertSnapshot, "phase" | "requestId">;
export type InAppThreadAlertMemory = ReadonlyMap<string, MemoryEntry>;

const ALERT_PRIORITY: Record<InAppThreadAlertKind, number> = {
  waiting_for_input: 3,
  waiting_for_approval: 3,
  failed: 2,
  completed: 1,
};

function alertKind(phase: AgentAwarenessPhase | null): InAppThreadAlertKind | null {
  return phase !== null && phase in ALERT_PRIORITY ? (phase as InAppThreadAlertKind) : null;
}

/**
 * The same phase push notifications use, so an in-app alert means what a push would. Push
 * filters (settled, stopped, delegated results) apply here too, through the shared projection.
 */
export function inAppThreadAlertSnapshot(
  environmentId: EnvironmentId,
  thread: OrchestrationV2ThreadShell,
  subagentRequest: PendingSubagentRequest | null,
  live: boolean,
): InAppThreadAlertSnapshot {
  const awareness = projectThreadAwarenessV2({
    environmentId,
    project: { title: "" },
    thread,
    pendingSubagentRequest:
      subagentRequest === null
        ? null
        : {
            requestId: RuntimeRequestId.make(`subagent:${thread.id}`),
            updatedAt: thread.updatedAt,
            waitsForInput: subagentRequest === "user_input",
          },
  });
  const phase = awareness?.phase ?? null;
  const waiting = phase === "waiting_for_input" || phase === "waiting_for_approval";
  return {
    deepLink: `/threads/${encodeURIComponent(environmentId)}/${encodeURIComponent(thread.id)}`,
    title: thread.title,
    phase,
    // The parent's shell knows a subagent's request only by kind, so a child's next request of
    // the same kind, with no change in between, does not alert again.
    requestId: waiting
      ? (thread.pendingRuntimeRequest?.id ?? `subagent:${subagentRequest ?? ""}`)
      : null,
    live,
  };
}

/**
 * A thread's first live sighting is a silent baseline, so opening the app or reconnecting never
 * replays what already happened. Threads that are not live are forgotten until they are, and the
 * thread on screen only updates its baseline.
 */
export function nextInAppThreadAlerts(
  previous: InAppThreadAlertMemory,
  threads: ReadonlyArray<InAppThreadAlertSnapshot>,
  deepLinkOnScreen: string | null,
): { readonly memory: InAppThreadAlertMemory; readonly alerts: ReadonlyArray<InAppThreadAlert> } {
  const memory = new Map<string, MemoryEntry>();
  const alerts: InAppThreadAlert[] = [];
  for (const thread of threads) {
    if (!thread.live) continue;
    const before = previous.get(thread.deepLink);
    memory.set(thread.deepLink, { phase: thread.phase, requestId: thread.requestId });
    const kind = alertKind(thread.phase);
    if (before === undefined || kind === null || thread.deepLink === deepLinkOnScreen) continue;
    if (before.phase === thread.phase && before.requestId === thread.requestId) continue;
    alerts.push({ deepLink: thread.deepLink, title: thread.title, kind });
  }
  return { memory, alerts };
}

/**
 * The banners waiting to be shown, the first one on screen. Each thread keeps only its latest
 * alert, a thread waiting on the user goes ahead of one that finished without displacing an
 * equal one already showing, and an alert leaves once its thread moves on or comes on screen.
 */
export function nextInAppThreadAlertQueue(
  queue: ReadonlyArray<InAppThreadAlert>,
  alerts: ReadonlyArray<InAppThreadAlert>,
  threads: ReadonlyArray<InAppThreadAlertSnapshot>,
  deepLinkOnScreen: string | null,
): ReadonlyArray<InAppThreadAlert> {
  const phases = new Map(threads.map((thread) => [thread.deepLink, thread.phase] as const));
  const replaced = new Set(alerts.map((alert) => alert.deepLink));
  const kept = queue.filter(
    (alert) =>
      !replaced.has(alert.deepLink) &&
      alert.deepLink !== deepLinkOnScreen &&
      phases.get(alert.deepLink) === alert.kind,
  );
  const next = [...kept, ...alerts]
    .map((alert, index) => ({ alert, index }))
    .sort(
      (a, b) => ALERT_PRIORITY[b.alert.kind] - ALERT_PRIORITY[a.alert.kind] || a.index - b.index,
    )
    .map(({ alert }) => alert);
  return next.length === queue.length && next.every((alert, index) => alert === queue[index])
    ? queue
    : next;
}
