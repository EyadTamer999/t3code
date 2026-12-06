import { AtomRegistry } from "effect/reactivity";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  MAX_STASH_ENTRIES,
  makePromptStash,
  type PromptStashEntry,
  type PromptStashStorage,
} from "./prompt-stash";

function memoryStorage(initial: string | null = null) {
  let contents = initial;
  let failWrites = false;
  const storage: PromptStashStorage = {
    read: async () => contents,
    write: async (next) => {
      if (failWrites) throw new Error("disk full");
      contents = next;
    },
  };
  return {
    storage,
    contents: () => contents,
    failWrites: (fail: boolean) => {
      failWrites = fail;
    },
  };
}

const entry = (id: string, prompt = `prompt ${id}`): PromptStashEntry => ({
  id,
  createdAt: "2026-12-06T00:00:00.000Z",
  prompt,
});

describe("prompt stash", () => {
  it("keeps stashed prompts newest first across restarts and removes taken ones", async () => {
    const disk = memoryStorage();
    const first = makePromptStash(disk.storage, AtomRegistry.make());
    expect(await first.stash(entry("a"))).toBe("stashed");
    expect(await first.stash(entry("b"))).toBe("stashed");

    const registry = AtomRegistry.make();
    const reopened = makePromptStash(disk.storage, registry);
    await reopened.ensureLoaded();
    expect(registry.get(reopened.entriesAtom).map((e) => e.id)).toEqual(["b", "a"]);

    expect(await reopened.take("a")).toEqual(entry("a"));
    expect(await reopened.take("a")).toBeNull();
    const afterRestart = makePromptStash(disk.storage, AtomRegistry.make());
    await afterRestart.ensureLoaded();
    expect(await afterRestart.take("b")).toEqual(entry("b"));
  });

  it("loads before the first write so a stash never clobbers saved entries", async () => {
    const disk = memoryStorage();
    await makePromptStash(disk.storage, AtomRegistry.make()).stash(entry("saved"));

    const registry = AtomRegistry.make();
    const stash = makePromptStash(disk.storage, registry);
    await stash.stash(entry("new"));
    expect(registry.get(stash.entriesAtom).map((e) => e.id)).toEqual(["new", "saved"]);
  });

  it("refuses a new entry when full instead of dropping an old one", async () => {
    const entries = Array.from({ length: MAX_STASH_ENTRIES }, (_, index) => entry(String(index)));
    const disk = memoryStorage(JSON.stringify({ schemaVersion: 1, entries }));
    const registry = AtomRegistry.make();
    const stash = makePromptStash(disk.storage, registry);

    expect(await stash.stash(entry("overflow"))).toBe("full");
    expect(registry.get(stash.entriesAtom)).toHaveLength(MAX_STASH_ENTRIES);
  });

  it("publishes nothing when a write fails, so the caller keeps its copy", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const disk = memoryStorage();
    const registry = AtomRegistry.make();
    const stash = makePromptStash(disk.storage, registry);
    await stash.stash(entry("kept"));

    disk.failWrites(true);
    expect(await stash.stash(entry("lost"))).toBe("failed");
    expect(await stash.take("kept")).toBeNull();
    expect(registry.get(stash.entriesAtom).map((e) => e.id)).toEqual(["kept"]);
    warn.mockRestore();
  });

  it("starts empty from an unreadable file and replaces it on the next write", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const disk = memoryStorage("{not json");
    const registry = AtomRegistry.make();
    const stash = makePromptStash(disk.storage, registry);

    expect(await stash.stash(entry("fresh"))).toBe("stashed");
    expect(JSON.parse(disk.contents() ?? "")).toEqual({
      schemaVersion: 1,
      entries: [entry("fresh")],
    });
    warn.mockRestore();
  });
});
