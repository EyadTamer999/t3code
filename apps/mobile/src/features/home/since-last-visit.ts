import { toServerClock } from "@t3tools/client-runtime/clock";
import { threadKey } from "@t3tools/client-runtime/state/entities";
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

/**
 * The newest child request inside the window, else any of them so the window check drops the
 * thread. A child in an environment this device cannot read leaves the parent's own time.
 */
function childRequestAt(
  times: ReadonlyArray<number> | undefined,
  inWindow: (at: number) => boolean,
): number | undefined {
  if (times === undefined || times.length === 0) return undefined;
  const inside = times.filter(inWindow);
  return Math.max(...(inside.length > 0 ? inside : times));
}

function itemFor(
  thread: EnvironmentThreadShell,
  subagentRequestAt: number | undefined,
): Omit<SinceLastVisitItem, "key"> | null {
  const { source } = thread;
  const subagentRequest = thread.pendingSubagentRequest ?? null;
  const subagentAt = subagentRequestAt ?? DateTime.toEpochMillis(source.updatedAt);
  const awareness = projectThreadAwarenessV2({
    environmentId: thread.environmentId,
    project: { title: "" },
    thread: source,
    pendingSubagentRequest:
      subagentRequest === null
        ? null
        : {
            requestId: RuntimeRequestId.make(`${source.id}:subagent`),
            updatedAt: DateTime.makeUnsafe(subagentAt),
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
        at:
          source.pendingRuntimeRequest === null
            ? subagentAt
            : DateTime.toEpochMillis(source.pendingRuntimeRequest.createdAt),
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
  /** `pendingChildRequestTimes` over every thread, including the unlisted children. */
  readonly childRequestTimes: ReadonlyMap<string, ReadonlyArray<number>>;
}): ReadonlyArray<SinceLastVisitItem> {
  const { since, until } = input.window;
  const items: SinceLastVisitItem[] = [];
  for (const thread of input.threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    const key = scopedThreadKey(thread.environmentId, thread.id);
    if (input.openedKeys.has(key)) continue;
    const from = toServerClock(thread.environmentId, since);
    const to = toServerClock(thread.environmentId, until);
    const inWindow = (at: number) => at > from && at <= to;
    const item = itemFor(
      thread,
      childRequestAt(
        input.childRequestTimes.get(
          threadKey({ environmentId: thread.environmentId, threadId: thread.id }),
        ),
        inWindow,
      ),
    );
    if (item === null || !inWindow(item.at)) continue;
    if (thread.snoozedUntil !== null && Date.parse(thread.snoozedUntil) > to) {
      continue;
    }
    if (thread.lastVisitedAt != null && Date.parse(thread.lastVisitedAt) >= item.at) continue;
    items.push({ key, ...item });
  }
  return items.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.at - a.at);
}
