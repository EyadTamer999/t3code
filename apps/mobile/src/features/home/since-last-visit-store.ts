import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { loadPreferences, savePreferencesPatch } from "../../persistence/imperative";
import type { SinceLastVisitWindow } from "./since-last-visit";

interface SinceLastVisitState {
  /** Null before the previous visit is known, on a first launch, and after a dismissal. */
  readonly window: SinceLastVisitWindow | null;
  readonly openedKeys: ReadonlySet<string>;
}

let state: SinceLastVisitState = { window: null, openedKeys: new Set() };
const listeners = new Set<() => void>();
let visitStartedAt: number | null = null;
let lastVisitEndedAt: number | null = null;

function setState(next: SinceLastVisitState) {
  state = next;
  for (const listener of listeners) listener();
}

function startVisit() {
  const startedAt = Date.now();
  visitStartedAt = startedAt;
  setState({ window: null, openedKeys: new Set() });
  if (lastVisitEndedAt !== null) {
    setState({ ...state, window: { since: lastVisitEndedAt, until: startedAt } });
    return;
  }
  void loadPreferences().then(
    (preferences) => {
      const since = Date.parse(preferences.lastVisitEndedAt ?? "");
      // A background trip during the read starts another visit with its own window.
      if (visitStartedAt !== startedAt || !Number.isFinite(since)) return;
      setState({ ...state, window: { since, until: startedAt } });
    },
    () => undefined,
  );
}

function endVisit() {
  const endedAt = Date.now();
  visitStartedAt = null;
  lastVisitEndedAt = endedAt;
  void savePreferencesPatch({ lastVisitEndedAt: new Date(endedAt).toISOString() }).catch(
    () => undefined,
  );
}

/** Tracks visits for the home screen's "Since your last visit" summary. App-lifetime. */
export function installSinceLastVisit(): () => void {
  // Launched in the background, such as for a notification, the visit starts when the app opens.
  if (AppState.currentState !== "background") startVisit();
  const subscription = AppState.addEventListener("change", (appState) => {
    if (appState === "background") {
      if (visitStartedAt !== null) endVisit();
    } else if (appState === "active" && visitStartedAt === null) {
      startVisit();
    }
  });
  return () => subscription.remove();
}

export function dismissSinceLastVisit() {
  setState({ ...state, window: null });
}

export function markSinceLastVisitOpened(key: string) {
  if (state.openedKeys.has(key)) return;
  setState({ ...state, openedKeys: new Set([...state.openedKeys, key]) });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readSinceLastVisitState(): SinceLastVisitState {
  return state;
}

export function useSinceLastVisitState(): SinceLastVisitState {
  return useSyncExternalStore(subscribe, readSinceLastVisitState);
}
