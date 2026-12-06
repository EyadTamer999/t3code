import { writeFileAtomically } from "../lib/atomic-file";
import type { PromptStashStorage } from "../state/prompt-stash";

async function getPromptStashFile() {
  const { Directory, File, Paths } = await import("expo-file-system");
  const directory = new Directory(Paths.document, "prompt-stash");
  directory.create({ idempotent: true, intermediates: true });
  return new File(directory, "stash.json");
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
