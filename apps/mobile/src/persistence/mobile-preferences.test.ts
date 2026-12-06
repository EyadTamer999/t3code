import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { vi } from "vite-plus/test";

vi.mock("expo-secure-store", () => ({}));

import * as MobileDatabase from "./mobile-database";
import * as MobilePreferences from "./mobile-preferences";
import * as MobileSecureStorage from "./mobile-secure-storage";

function makeStoreLayer(initialPayload: string | null) {
  let stored: MobileDatabase.StoredPreferencesJson | null =
    initialPayload === null ? null : { payload: initialPayload, updatedAt: 1 };
  const database = {
    loadPreferencesJson: Effect.sync(() => Option.fromNullishOr(stored)),
    savePreferencesJson: (payload: string, updatedAt: number) =>
      Effect.sync(() => {
        stored = { payload, updatedAt };
      }),
  } as unknown as MobileDatabase.MobileDatabase["Service"];
  const secureStorage = MobileSecureStorage.MobileSecureStorage.of({
    getItem: () => Effect.succeed(null),
    setItem: () => Effect.void,
    removeItem: () => Effect.void,
  });
  return MobilePreferences.layer.pipe(
    Layer.provide(Layer.succeed(MobileDatabase.MobileDatabase, database)),
    Layer.provide(Layer.succeed(MobileSecureStorage.MobileSecureStorage, secureStorage)),
  );
}

describe("quick reply preferences", () => {
  it.effect("persist an edited list and toggle, then restore the defaults", () =>
    Effect.gen(function* () {
      const store = yield* MobilePreferences.MobilePreferencesStore;
      expect(yield* store.load).toEqual({});

      yield* store.savePatch({ quickRepliesEnabled: false, quickReplies: ["Continue", "Ship it"] });
      expect(yield* store.load).toEqual({
        quickRepliesEnabled: false,
        quickReplies: ["Continue", "Ship it"],
      });

      yield* store.savePatch({ quickReplies: null });
      expect((yield* store.load).quickReplies).toBeUndefined();
    }).pipe(Effect.provide(makeStoreLayer(null))),
  );

  it.effect("drop invalid stored values", () =>
    Effect.gen(function* () {
      const store = yield* MobilePreferences.MobilePreferencesStore;
      expect(yield* store.load).toEqual({ quickReplies: ["Continue"] });
    }).pipe(
      Effect.provide(
        makeStoreLayer(
          JSON.stringify({ quickRepliesEnabled: "yes", quickReplies: [" Continue ", 3, ""] }),
        ),
      ),
    ),
  );
});
