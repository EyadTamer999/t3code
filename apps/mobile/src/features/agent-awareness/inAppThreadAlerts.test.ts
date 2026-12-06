import { EnvironmentId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { makeRawThreadShell } from "../../test-fixtures";
import {
  type InAppThreadAlertMemory,
  type InAppThreadAlertSnapshot,
  inAppThreadAlertSnapshot,
  nextInAppThreadAlerts,
  pickInAppThreadAlert,
} from "./inAppThreadAlerts";

const environmentId = EnvironmentId.make("env");

function snapshot(
  name: string,
  phase: InAppThreadAlertSnapshot["phase"],
  requestId: string | null = null,
): InAppThreadAlertSnapshot {
  return { deepLink: `/threads/env/${name}`, title: name, phase, requestId };
}

function step(
  memory: InAppThreadAlertMemory,
  threads: ReadonlyArray<InAppThreadAlertSnapshot>,
  onScreen: string | null = null,
) {
  return nextInAppThreadAlerts(memory, threads, onScreen);
}

describe("nextInAppThreadAlerts", () => {
  it("stays silent on a thread's first sighting", () => {
    const { alerts } = step(new Map(), [snapshot("a", "completed"), snapshot("b", "failed")]);
    expect(alerts).toEqual([]);
  });

  it("alerts when another thread completes, fails or starts waiting", () => {
    const { memory } = step(new Map(), [
      snapshot("a", "running"),
      snapshot("b", "running"),
      snapshot("c", "running"),
      snapshot("d", "running"),
    ]);
    const { alerts } = step(memory, [
      snapshot("a", "completed"),
      snapshot("b", "failed"),
      snapshot("c", "waiting_for_input", "q1"),
      snapshot("d", "waiting_for_approval", "r1"),
    ]);
    expect(alerts.map((alert) => [alert.title, alert.kind])).toEqual([
      ["a", "completed"],
      ["b", "failed"],
      ["c", "waiting_for_input"],
      ["d", "waiting_for_approval"],
    ]);
  });

  it("ignores moves into starting, running or no phase, and unchanged phases", () => {
    const { memory } = step(new Map(), [
      snapshot("a", null),
      snapshot("b", "completed"),
      snapshot("c", "running"),
    ]);
    const { alerts } = step(memory, [
      snapshot("a", "starting"),
      snapshot("b", "completed"),
      snapshot("c", null),
    ]);
    expect(alerts).toEqual([]);
  });

  it("never alerts for the thread on screen, and keeps its baseline current", () => {
    const first = step(new Map(), [snapshot("a", "running")]);
    const onScreen = step(first.memory, [snapshot("a", "completed")], "/threads/env/a");
    expect(onScreen.alerts).toEqual([]);
    // Leaving the thread afterwards does not replay its completion.
    expect(step(onScreen.memory, [snapshot("a", "completed")]).alerts).toEqual([]);
  });

  it("alerts again for a new request while still waiting", () => {
    const first = step(new Map(), [snapshot("a", "waiting_for_approval", "r1")]);
    expect(step(first.memory, [snapshot("a", "waiting_for_approval", "r1")]).alerts).toEqual([]);
    expect(
      step(first.memory, [snapshot("a", "waiting_for_approval", "r2")]).alerts.map((a) => a.kind),
    ).toEqual(["waiting_for_approval"]);
  });

  it("forgets threads that leave, so a reconnect is a silent baseline", () => {
    const first = step(new Map(), [snapshot("a", "running")]);
    const disconnected = step(first.memory, []);
    expect(step(disconnected.memory, [snapshot("a", "completed")]).alerts).toEqual([]);
  });
});

describe("pickInAppThreadAlert", () => {
  it("prefers a thread waiting on the user over a finished one", () => {
    const picked = pickInAppThreadAlert([
      { deepLink: "/a", title: "a", kind: "completed" },
      { deepLink: "/b", title: "b", kind: "failed" },
      { deepLink: "/c", title: "c", kind: "waiting_for_input" },
    ]);
    expect(picked?.title).toBe("c");
    expect(pickInAppThreadAlert([])).toBeNull();
  });
});

describe("inAppThreadAlertSnapshot", () => {
  const id = ThreadId.make("thread-1");

  it("reads the push phase and the pending request", () => {
    const waiting = inAppThreadAlertSnapshot(
      environmentId,
      makeRawThreadShell({
        id,
        status: "waiting",
        pendingRuntimeRequest: {
          id: RuntimeRequestId.make("question"),
          kind: "user_input",
          createdAt: DateTime.makeUnsafe("2026-01-01T00:00:00.000Z"),
        },
      }),
      null,
    );
    expect(waiting).toMatchObject({
      deepLink: "/threads/env/thread-1",
      phase: "waiting_for_input",
      requestId: "question",
    });
    expect(
      inAppThreadAlertSnapshot(environmentId, makeRawThreadShell({ id, status: "failed" }), null),
    ).toMatchObject({ phase: "failed", requestId: null });
  });

  it("counts a subagent's question as the parent waiting", () => {
    expect(
      inAppThreadAlertSnapshot(
        environmentId,
        makeRawThreadShell({ id, status: "running" }),
        "approval",
      ),
    ).toMatchObject({ phase: "waiting_for_approval", requestId: "subagent:approval" });
  });

  it("stays quiet for a completion the user stopped or already settled", () => {
    expect(
      inAppThreadAlertSnapshot(
        environmentId,
        makeRawThreadShell({ id, status: "completed", latestRunStopRequested: true }),
        null,
      ).phase,
    ).toBeNull();
    expect(
      inAppThreadAlertSnapshot(
        environmentId,
        makeRawThreadShell({ id, status: "completed", settledOverride: "settled" }),
        null,
      ).phase,
    ).toBeNull();
  });
});
