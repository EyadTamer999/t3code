import { ComposerContextRecord, ForwardCompatibleArray } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { Atom, AtomRegistry } from "effect/reactivity";

import { SerializedAsyncQueue } from "../lib/serialized-async-queue";
import { filePromptStashStorage } from "../persistence/prompt-stash-storage";
import { appAtomRegistry } from "./atom-registry";

const PROMPT_STASH_SCHEMA_VERSION = 1;

// A sanity bound, as on web; the user decides what to remove, so a full stash refuses new entries.
export const MAX_STASH_ENTRIES = 100;

const PromptStashEntrySchema = Schema.Struct({
  id: Schema.String,
  createdAt: Schema.String,
  prompt: Schema.String,
  context: Schema.optional(
    Schema.Struct({
      version: Schema.Literal(1),
      records: ForwardCompatibleArray(ComposerContextRecord),
    }),
  ),
});
export type PromptStashEntry = typeof PromptStashEntrySchema.Type;

const PersistedPromptStashSchema = Schema.Struct({
  schemaVersion: Schema.Literal(PROMPT_STASH_SCHEMA_VERSION),
  entries: Schema.Array(PromptStashEntrySchema),
});
const decodePersistedPromptStash = Schema.decodeUnknownSync(
  Schema.fromJsonString(PersistedPromptStashSchema),
);

export interface PromptStashStorage {
  /** Null when nothing has been stashed yet. */
  readonly read: () => Promise<string | null>;
  readonly write: (contents: string) => Promise<void>;
  /** Moves an undecodable file aside so the next write cannot destroy it. */
  readonly quarantine: () => Promise<void>;
}

export type StashResult = "stashed" | "full" | "failed";
export type RestoreResult = "restored" | "failed";

export function makePromptStash(storage: PromptStashStorage, registry: AtomRegistry.AtomRegistry) {
  const entriesAtom = Atom.make<ReadonlyArray<PromptStashEntry>>([]).pipe(
    Atom.keepAlive,
    Atom.withLabel("mobile:prompt-stash"),
  );
  const queue = new SerializedAsyncQueue();
  let loading: Promise<void> | null = null;

  const ensureLoaded = (): Promise<void> => {
    loading ??= queue.run(async () => {
      let raw: string | null;
      try {
        raw = await storage.read();
      } catch (error) {
        // Writing now would overwrite entries we could not read; the next call retries the read.
        loading = null;
        throw error;
      }
      if (raw === null) return;
      try {
        registry.set(entriesAtom, decodePersistedPromptStash(raw).entries);
      } catch (error) {
        // Corrupt, or written by a newer app version after a downgrade: keep it, start fresh.
        console.warn("[prompt-stash] could not decode stash; moving it aside", error);
        try {
          await storage.quarantine();
        } catch (quarantineError) {
          loading = null;
          throw quarantineError;
        }
      }
    });
    return loading;
  };

  // Mutations are serialized and only publish after a durable write, so a failed write keeps
  // the composer (stash) or the entry (take/remove) where the user can still see it.
  const commit = (
    update: (entries: ReadonlyArray<PromptStashEntry>) => ReadonlyArray<PromptStashEntry> | null,
  ): Promise<boolean> =>
    ensureLoaded().then(() =>
      queue.run(async () => {
        const next = update(registry.get(entriesAtom));
        if (next === null) return false;
        await storage.write(
          JSON.stringify({ schemaVersion: PROMPT_STASH_SCHEMA_VERSION, entries: next }),
        );
        registry.set(entriesAtom, next);
        return true;
      }),
    );

  const stash = async (entry: PromptStashEntry): Promise<StashResult> => {
    let full = false;
    try {
      const written = await commit((entries) => {
        full = entries.length >= MAX_STASH_ENTRIES;
        return full ? null : [entry, ...entries];
      });
      return written ? "stashed" : full ? "full" : "failed";
    } catch (error) {
      console.warn("[prompt-stash] could not stash prompt", error);
      return "failed";
    }
  };

  /** Removes the entry and returns it; null when it is gone or the removal was not saved. */
  const take = async (entryId: string): Promise<PromptStashEntry | null> => {
    let taken: PromptStashEntry | null = null;
    try {
      await commit((entries) => {
        taken = entries.find((entry) => entry.id === entryId) ?? null;
        return taken ? entries.filter((entry) => entry.id !== entryId) : null;
      });
      return taken;
    } catch (error) {
      console.warn("[prompt-stash] could not remove stashed prompt", error);
      return null;
    }
  };

  /**
   * Merges the entry into a draft, then removes it. A failed merge keeps the entry, and a failed
   * removal leaves a duplicate in the stash: either way the prompt is never lost.
   */
  const restore = async (
    entry: PromptStashEntry,
    merge: (entry: PromptStashEntry) => Promise<unknown>,
  ): Promise<RestoreResult> => {
    try {
      await merge(entry);
    } catch (error) {
      console.warn("[prompt-stash] could not restore stashed prompt", error);
      return "failed";
    }
    await take(entry.id);
    return "restored";
  };

  return { entriesAtom, ensureLoaded, stash, take, restore };
}

export type PromptStash = ReturnType<typeof makePromptStash>;

export const promptStash = makePromptStash(filePromptStashStorage, appAtomRegistry);
