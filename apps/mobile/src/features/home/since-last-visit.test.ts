import { presentThreadShell } from "@t3tools/client-runtime/state/shell";
import { pendingChildRequestTimes } from "@t3tools/client-runtime/state/threads";
import {
  EnvironmentId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { makeRawThreadShell } from "../../test-fixtures";
import { deriveSinceLastVisitItems } from "./since-last-visit";

const environmentId = EnvironmentId.make("environment-test");
const at = (iso: string) => DateTime.makeUnsafe(iso);
const window = {
  since: Date.parse("2026-01-01T10:00:00.000Z"),
  until: Date.parse("2026-01-01T10:10:00.000Z"),
};

function thread(
  id: string,
  input: Partial<OrchestrationV2ThreadShell> = {},
  pendingSubagentRequest: "approval" | "user_input" | null = null,
) {
  return presentThreadShell(
    environmentId,
    makeRawThreadShell({
      id: ThreadId.make(id),
      title: id,
      latestRunId: RunId.make(`run-${id}`),
      updatedAt: at("2026-01-01T10:05:00.000Z"),
      ...input,
    }),
    pendingSubagentRequest,
  );
}

const request = (createdAt: string, kind: "user_input" | "permission") => ({
  id: RuntimeRequestId.make(`request-${createdAt}`),
  kind,
  createdAt: at(createdAt),
});

const child = (
  id: string,
  parentId: string,
  requestedAt: string,
  kind: "user_input" | "permission" = "permission",
  input: Partial<OrchestrationV2ThreadShell> = {},
) =>
  thread(id, {
    status: "running",
    lineage: {
      rootThreadId: ThreadId.make(parentId),
      parentThreadId: ThreadId.make(parentId),
      relationshipToParent: "subagent",
    },
    pendingRuntimeRequest: request(requestedAt, kind),
    ...input,
  });

const completed = (
  id: string,
  completedAt: string,
  input: Partial<OrchestrationV2ThreadShell> = {},
) => thread(id, { status: "completed", latestRunCompletedAt: at(completedAt), ...input });

const derive = (
  threads: ReadonlyArray<ReturnType<typeof thread>>,
  openedKeys: ReadonlySet<string> = new Set(),
) =>
  deriveSinceLastVisitItems({
    threads,
    window,
    openedKeys,
    childRequestTimes: pendingChildRequestTimes(threads),
  }).map((item) => [item.thread.id, item.kind]);

describe("deriveSinceLastVisitItems", () => {
  it("lists only changes between the previous visit and this one", () => {
    expect(
      derive([
        completed("before", "2026-01-01T09:59:00.000Z"),
        completed("during", "2026-01-01T10:04:00.000Z"),
        completed("after", "2026-01-01T10:11:00.000Z"),
      ]),
    ).toEqual([["during", "completed"]]);
  });

  it("dates a wait by its request, not by later thread updates", () => {
    expect(
      derive([
        thread("old-wait", {
          status: "running",
          pendingRuntimeRequest: request("2026-01-01T09:00:00.000Z", "user_input"),
        }),
        thread("new-wait", {
          status: "running",
          pendingRuntimeRequest: request("2026-01-01T10:02:00.000Z", "permission"),
        }),
      ]),
    ).toEqual([["new-wait", "approval"]]);
  });

  it("dates a subagent's wait by the child's request, not the parent's last update", () => {
    const parentBefore = {
      status: "completed",
      updatedAt: at("2026-01-01T09:50:00.000Z"),
    } as const;
    expect(
      derive([
        thread("asked-while-away", parentBefore, "approval"),
        child("child-away", "asked-while-away", "2026-01-01T10:05:00.000Z"),
        thread("asked-during-visit", parentBefore, "approval"),
        child("child-now", "asked-during-visit", "2026-01-01T10:11:00.000Z"),
      ]),
    ).toEqual([["asked-while-away", "approval"]]);
  });

  it("dates a parent by the children that flag it, inside the window", () => {
    const parentBefore = {
      status: "completed",
      updatedAt: at("2026-01-01T09:50:00.000Z"),
    } as const;
    expect(
      derive([
        thread("parent", parentBefore, "approval"),
        child("asks-approval", "parent", "2026-01-01T10:05:00.000Z"),
        // The coordinator answers this one, and it came after the visit started.
        child("asks-coordinator", "parent", "2026-01-01T10:11:00.000Z", "user_input"),
        thread("asked-again", parentBefore, "approval"),
        child("approval-away", "asked-again", "2026-01-01T10:02:00.000Z"),
        child("approval-now", "asked-again", "2026-01-01T10:12:00.000Z"),
        thread("seen-before", parentBefore, "approval"),
        child("old-approval", "seen-before", "2026-01-01T09:55:00.000Z"),
        // A stale request on a child whose run ended no longer flags the parent.
        child("finished", "seen-before", "2026-01-01T10:05:00.000Z", "permission", {
          status: "completed",
          activityRunStatus: null,
        }),
      ]),
    ).toEqual([
      ["parent", "approval"],
      ["asked-again", "approval"],
    ]);
  });

  it("puts waits first, then failures, then completions, newest first within each", () => {
    expect(
      derive([
        completed("done-early", "2026-01-01T10:01:00.000Z"),
        completed("done-late", "2026-01-01T10:08:00.000Z"),
        thread("failed", {
          status: "failed",
          latestRunCompletedAt: at("2026-01-01T10:03:00.000Z"),
        }),
        thread("child-asks", { status: "completed" }, "approval"),
        child("child", "child-asks", "2026-01-01T10:02:00.000Z"),
      ]),
    ).toEqual([
      ["child-asks", "approval"],
      ["failed", "failed"],
      ["done-late", "completed"],
      ["done-early", "completed"],
    ]);
  });

  it("drops threads already seen, put away, or no longer in a reportable state", () => {
    expect(
      derive(
        [
          completed("visited", "2026-01-01T10:04:00.000Z", {
            lastVisitedAt: at("2026-01-01T10:06:00.000Z"),
          }),
          completed("opened", "2026-01-01T10:04:00.000Z"),
          completed("archived", "2026-01-01T10:04:00.000Z", {
            archivedAt: at("2026-01-01T10:06:00.000Z"),
          }),
          completed("snoozed", "2026-01-01T10:04:00.000Z", {
            snoozedUntil: at("2026-01-02T00:00:00.000Z"),
          }),
          completed("stopped", "2026-01-01T10:04:00.000Z", { latestRunStopRequested: true }),
          completed("settled", "2026-01-01T10:04:00.000Z", { settledOverride: "settled" }),
          thread("running", { status: "running" }),
          completed("kept", "2026-01-01T10:04:00.000Z", {
            lastVisitedAt: at("2026-01-01T10:01:00.000Z"),
          }),
        ],
        new Set([`${environmentId}:opened`]),
      ),
    ).toEqual([["kept", "completed"]]);
  });
});
