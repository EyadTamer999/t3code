import { writeFileAtomically } from "../lib/atomic-file";

async function getPromptStashFile() {
  const { Directory, File, Paths } = await import("expo-file-system");
  const directory = new Directory(Paths.document, "prompt-stash");
  directory.create({ idempotent: true, intermediates: true });
  return new File(directory, "stash.json");
}

export interface PromptStashStorage {
  /** Null when nothing has been stashed yet. */
  readonly read: () => Promise<string | null>;
  readonly write: (contents: string) => Promise<void>;
  /** Moves an undecodable file aside so the next write cannot destroy it. */
  readonly quarantine: () => Promise<void>;
}

export const filePromptStashStorage: PromptStashStorage = {
  read: async () => {
    const file = await getPromptStashFile();
    return file.exists ? file.text() : null;
  },
  write: async (contents) => writeFileAtomically(await getPromptStashFile(), contents),
  quarantine: async () => {
    const { File } = await import("expo-file-system");
    const file = await getPromptStashFile();
    file.moveSync(new File(file.parentDirectory, `${file.name}.corrupt-${Date.now()}`));
  },
};
