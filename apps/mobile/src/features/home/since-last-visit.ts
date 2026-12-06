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

const asksParent = (thread: EnvironmentThreadShell["source"]) =>
  thread.lineage.relationshipToParent === "subagent" || thread.lineage.sideChat === true;

/**
 * When the newest request still pending in each thread's subagents and side chats was made,
 * keyed by the ancestor it rolls up to. The shell only says a child is asking, not since when.
 */
export function subagentRequestTimes(
  threads: ReadonlyArray<Pick<EnvironmentThreadShell, "environmentId" | "source">>,
): ReadonlyMap<string, number> {
  const times = new Map<string, number>();
  let byKey: Map<string, EnvironmentThreadShell["source"]> | undefined;
  for (const { environmentId, source } of threads) {
    const request = source.pendingRuntimeRequest;
    if (request === null || request.kind === "auth_refresh" || !asksParent(source)) continue;
    byKey ??= new Map(
      threads.map((thread) => [
        scopedThreadKey(thread.environmentId, thread.source.id),
        thread.source,
      ]),
    );
    const at = DateTime.toEpochMillis(request.createdAt);
    const seen = new Set<string>();
    let current = source;
    while (asksParent(current) && current.lineage.parentThreadId !== null) {
      const parentKey = scopedThreadKey(environmentId, current.lineage.parentThreadId);
      if (seen.has(parentKey)) break;
      seen.add(parentKey);
      times.set(parentKey, Math.max(times.get(parentKey) ?? 0, at));
      const parent = byKey.get(parentKey);
      if (parent === undefined) break;
      current = parent;
    }
  }
  return times;
}

function itemFor(
  thread: EnvironmentThreadShell,
  subagentRequestAt: number | undefined,
): Omit<SinceLastVisitItem, "key"> | null {
  const { source } = thread;
  const subagentRequest = thread.pendingSubagentRequest ?? null;
  // A task delegated to a linked environment asks from there, out of reach; its parent's time stands in.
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
  /** From `subagentRequestTimes` over every thread, including the unlisted children. */
  readonly subagentRequestTimes: ReadonlyMap<string, number>;
}): ReadonlyArray<SinceLastVisitItem> {
  const { since, until } = input.window;
  const items: SinceLastVisitItem[] = [];
  for (const thread of input.threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    const key = scopedThreadKey(thread.environmentId, thread.id);
    if (input.openedKeys.has(key)) continue;
    const item = itemFor(thread, input.subagentRequestTimes.get(key));
    if (item === null) continue;
    if (
      item.at <= toServerClock(thread.environmentId, since) ||
      item.at > toServerClock(thread.environmentId, until)
    ) {
      continue;
    }
    if (
      thread.snoozedUntil !== null &&
      Date.parse(thread.snoozedUntil) > toServerClock(thread.environmentId, until)
    ) {
      continue;
    }
    if (thread.lastVisitedAt != null && Date.parse(thread.lastVisitedAt) >= item.at) continue;
    items.push({ key, ...item });
  }
  return items.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.at - a.at);
}
