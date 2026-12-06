import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const native = vi.hoisted(() => ({
  currentState: "active" as string,
  listeners: new Set<(state: string) => void>(),
  stored: undefined as string | undefined,
  pendingLoads: [] as Array<() => void>,
  deferLoads: false,
  saved: [] as Array<string | undefined>,
}));

vi.mock("react-native", () => ({
  AppState: {
    get currentState() {
      return native.currentState;
    },
    addEventListener: (_event: string, listener: (state: string) => void) => {
      native.listeners.add(listener);
      return { remove: () => native.listeners.delete(listener) };
    },
  },
}));

vi.mock("../../persistence/imperative", () => ({
  loadPreferences: () =>
    new Promise((resolve) => {
      const load = () => resolve({ lastVisitEndedAt: native.stored });
      if (native.deferLoads) native.pendingLoads.push(load);
      else load();
    }),
  savePreferencesPatch: (patch: { readonly lastVisitEndedAt?: string }) => {
    native.saved.push(patch.lastVisitEndedAt);
    native.stored = patch.lastVisitEndedAt;
    return Promise.resolve(patch);
  },
}));

const T0 = Date.parse("2026-01-01T10:00:00.000Z");

function changeAppState(state: string) {
  native.currentState = state;
  for (const listener of native.listeners) listener(state);
}

async function install() {
  vi.resetModules();
  const store = await import("./since-last-visit-store");
  const dispose = store.installSinceLastVisit();
  await Promise.resolve();
  return { ...store, dispose, read: () => store.readSinceLastVisitState() };
}

describe("since last visit store", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 });
    native.currentState = "active";
    native.listeners.clear();
    native.stored = undefined;
    native.pendingLoads = [];
    native.deferLoads = false;
    native.saved = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows nothing on a first launch, then the trip just made once the app returns", async () => {
    const store = await install();
    expect(store.read().window).toBeNull();

    vi.setSystemTime(T0 + 60_000);
    changeAppState("background");
    expect(native.saved).toEqual([new Date(T0 + 60_000).toISOString()]);

    vi.setSystemTime(T0 + 300_000);
    changeAppState("active");
    expect(store.read().window).toEqual({ since: T0 + 60_000, until: T0 + 300_000 });
    store.dispose();
  });

  it("starts a cold launch from the stored end of the previous visit", async () => {
    native.stored = new Date(T0 - 600_000).toISOString();
    const store = await install();
    await Promise.resolve();
    expect(store.read().window).toEqual({ since: T0 - 600_000, until: T0 });
    store.dispose();
  });

  it("waits for the app to open when launched in the background", async () => {
    native.currentState = "background";
    native.stored = new Date(T0 - 600_000).toISOString();
    const store = await install();
    expect(store.read().window).toBeNull();

    vi.setSystemTime(T0 + 5_000);
    changeAppState("active");
    await Promise.resolve();
    expect(store.read().window).toEqual({ since: T0 - 600_000, until: T0 + 5_000 });
    store.dispose();
  });

  it("does not count Control Center or the app switcher as leaving", async () => {
    const store = await install();
    vi.setSystemTime(T0 + 60_000);
    changeAppState("inactive");
    vi.setSystemTime(T0 + 120_000);
    changeAppState("active");
    expect(native.saved).toEqual([]);
    expect(store.read().window).toBeNull();
    store.dispose();
  });

  it("drops a stored read that lands after the app went away again", async () => {
    native.stored = new Date(T0 - 600_000).toISOString();
    native.deferLoads = true;
    const store = await install();

    vi.setSystemTime(T0 + 60_000);
    changeAppState("background");
    vi.setSystemTime(T0 + 120_000);
    changeAppState("active");
    expect(store.read().window).toEqual({ since: T0 + 60_000, until: T0 + 120_000 });

    for (const load of native.pendingLoads) load();
    await Promise.resolve();
    await Promise.resolve();
    expect(store.read().window).toEqual({ since: T0 + 60_000, until: T0 + 120_000 });
    store.dispose();
  });

  it("forgets a dismissal and opened threads on the next visit", async () => {
    native.stored = new Date(T0 - 600_000).toISOString();
    const store = await install();
    await Promise.resolve();
    store.markSinceLastVisitOpened("environment:thread");
    store.dismissSinceLastVisit();
    expect(store.read().window).toBeNull();
    expect(store.read().openedKeys).toEqual(new Set(["environment:thread"]));

    vi.setSystemTime(T0 + 60_000);
    changeAppState("background");
    vi.setSystemTime(T0 + 120_000);
    changeAppState("active");
    expect(store.read()).toEqual({
      window: { since: T0 + 60_000, until: T0 + 120_000 },
      openedKeys: new Set(),
    });
    store.dispose();
  });
});
