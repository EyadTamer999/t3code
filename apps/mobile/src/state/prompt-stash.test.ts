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
  let failReads = false;
  const quarantined: string[] = [];
  const storage: PromptStashStorage = {
    read: async () => {
      if (failReads) throw new Error("I/O error");
      return contents;
    },
    write: async (next) => {
      if (failWrites) throw new Error("disk full");
      contents = next;
    },
    quarantine: async () => {
      if (contents !== null) quarantined.push(contents);
      contents = null;
    },
  };
  return {
    storage,
    contents: () => contents,
    quarantined,
    failWrites: (fail: boolean) => {
      failWrites = fail;
    },
    failReads: (fail: boolean) => {
      failReads = fail;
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

  it("moves an undecodable file aside before starting fresh", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const newerVersion = JSON.stringify({ schemaVersion: 2, entries: [] });
    for (const raw of ["{not json", newerVersion]) {
      const disk = memoryStorage(raw);
      const stash = makePromptStash(disk.storage, AtomRegistry.make());

      expect(await stash.stash(entry("fresh"))).toBe("stashed");
      expect(disk.quarantined).toEqual([raw]);
      expect(JSON.parse(disk.contents() ?? "")).toEqual({
        schemaVersion: 1,
        entries: [entry("fresh")],
      });
    }
    warn.mockRestore();
  });

  it("refuses writes after a failed read and retries the read next time", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const saved = JSON.stringify({ schemaVersion: 1, entries: [entry("saved")] });
    const disk = memoryStorage(saved);
    const registry = AtomRegistry.make();
    const stash = makePromptStash(disk.storage, registry);

    disk.failReads(true);
    expect(await stash.stash(entry("new"))).toBe("failed");
    expect(disk.contents()).toBe(saved);

    disk.failReads(false);
    expect(await stash.stash(entry("new"))).toBe("stashed");
    expect(registry.get(stash.entriesAtom).map((e) => e.id)).toEqual(["new", "saved"]);
    warn.mockRestore();
  });

  it("removes a restored entry only after the merge succeeds", async () => {
    const disk = memoryStorage();
    const registry = AtomRegistry.make();
    const stash = makePromptStash(disk.storage, registry);
    await stash.stash(entry("a"));

    const result = await stash.restore(entry("a"), async (restored) => {
      expect(restored).toEqual(entry("a"));
      expect(registry.get(stash.entriesAtom).map((e) => e.id)).toEqual(["a"]);
    });
    expect(result).toBe("restored");
    expect(registry.get(stash.entriesAtom)).toEqual([]);
  });

  it("keeps the entry when the merge fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const disk = memoryStorage();
    const registry = AtomRegistry.make();
    const stash = makePromptStash(disk.storage, registry);
    await stash.stash(entry("a"));

    const result = await stash.restore(entry("a"), async () => {
      throw new Error("drafts write failed");
    });
    expect(result).toBe("failed");
    expect(registry.get(stash.entriesAtom).map((e) => e.id)).toEqual(["a"]);
    const reopened = makePromptStash(disk.storage, AtomRegistry.make());
    await reopened.ensureLoaded();
    expect(await reopened.take("a")).toEqual(entry("a"));
    warn.mockRestore();
  });
});
