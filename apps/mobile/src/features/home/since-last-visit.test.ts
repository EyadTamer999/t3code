import { presentThreadShell } from "@t3tools/client-runtime/state/shell";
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

const completed = (
  id: string,
  completedAt: string,
  input: Partial<OrchestrationV2ThreadShell> = {},
) => thread(id, { status: "completed", latestRunCompletedAt: at(completedAt), ...input });

const derive = (
  threads: ReadonlyArray<ReturnType<typeof thread>>,
  openedKeys: ReadonlySet<string> = new Set(),
) =>
  deriveSinceLastVisitItems({ threads, window, openedKeys }).map((item) => [
    item.thread.id,
    item.kind,
  ]);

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
    const request = (createdAt: string, kind: "user_input" | "permission") => ({
      id: RuntimeRequestId.make(`request-${createdAt}`),
      kind,
      createdAt: at(createdAt),
    });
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

  it("puts waits first, then failures, then completions, newest first within each", () => {
    expect(
      derive([
        completed("done-early", "2026-01-01T10:01:00.000Z"),
        completed("done-late", "2026-01-01T10:08:00.000Z"),
        thread("failed", {
          status: "failed",
          latestRunCompletedAt: at("2026-01-01T10:03:00.000Z"),
        }),
        thread("child-asks", { status: "completed" }, "user_input"),
      ]),
    ).toEqual([
      ["child-asks", "input"],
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
