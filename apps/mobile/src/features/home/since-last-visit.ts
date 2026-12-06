import { toServerClock } from "@t3tools/client-runtime/clock";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { RuntimeRequestId } from "@t3tools/contracts";
import { projectThreadAwarenessV2 } from "@t3tools/shared/agentAwareness";
import * as DateTime from "effect/DateTime";

import { scopedThreadKey } from "../../lib/scopedEntities";

export type SinceLastVisitKind = "input" | "approval" | "failed" | "completed";

export interface SinceLastVisitItem {
  readonly key: string;
  readonly kind: SinceLastVisitKind;
  readonly thread: EnvironmentThreadShell;
  /** Server time the thread entered `kind`, in epoch milliseconds. */
  readonly at: number;
}

export interface SinceLastVisitWindow {
  /** Device time the previous visit ended. */
  readonly since: number;
  /** Device time this visit started; later changes are on screen as they happen. */
  readonly until: number;
}

const KIND_ORDER: Record<SinceLastVisitKind, number> = {
  input: 0,
  approval: 1,
  failed: 2,
  completed: 3,
};

function itemFor(thread: EnvironmentThreadShell): Omit<SinceLastVisitItem, "key"> | null {
  const { source } = thread;
  const subagentRequest = thread.pendingSubagentRequest ?? null;
  const awareness = projectThreadAwarenessV2({
    environmentId: thread.environmentId,
    project: { title: "" },
    thread: source,
    pendingSubagentRequest:
      subagentRequest === null
        ? null
        : {
            requestId: RuntimeRequestId.make(`${source.id}:subagent`),
            updatedAt: source.updatedAt,
            waitsForInput: subagentRequest === "user_input",
          },
  });
  if (awareness === null) return null;
  switch (awareness.phase) {
    case "waiting_for_input":
    case "waiting_for_approval":
      return {
        kind: awareness.phase === "waiting_for_input" ? "input" : "approval",
        thread,
        at: DateTime.toEpochMillis(source.pendingRuntimeRequest?.createdAt ?? source.updatedAt),
      };
    case "failed":
    case "completed":
      return {
        kind: awareness.phase,
        thread,
        at: DateTime.toEpochMillis(source.latestRunCompletedAt ?? source.updatedAt),
      };
    default:
      return null;
  }
}

/**
 * Threads that finished, failed, or started waiting on the user between two visits,
 * minus the ones already opened since, most urgent first.
 */
export function deriveSinceLastVisitItems(input: {
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly window: SinceLastVisitWindow;
  readonly openedKeys: ReadonlySet<string>;
}): ReadonlyArray<SinceLastVisitItem> {
  const { since, until } = input.window;
  const items: SinceLastVisitItem[] = [];
  for (const thread of input.threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    const key = scopedThreadKey(thread.environmentId, thread.id);
    if (input.openedKeys.has(key)) continue;
    const item = itemFor(thread);
    if (item === null) continue;
    if (
      item.at <= toServerClock(thread.environmentId, since) ||
      item.at > toServerClock(thread.environmentId, until)
    ) {
      continue;
    }
    if (thread.snoozedUntil !== null && Date.parse(thread.snoozedUntil) > until) continue;
    if (thread.lastVisitedAt != null && Date.parse(thread.lastVisitedAt) >= item.at) continue;
    items.push({ key, ...item });
  }
  return items.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.at - a.at);
}
