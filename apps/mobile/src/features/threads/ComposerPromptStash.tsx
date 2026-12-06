import { useAtomValue } from "@effect/atom-react";
import type { MenuAction } from "@react-native-menu/menu";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { msg, plural, part, useGT, useMessages } from "gt-react-native";
import { useEffect, useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { IconButton } from "../../components/ui/IconButton";
import { ListSection } from "../../components/ui/ListSection";
import { RowPressable } from "../../components/ui/RowPressable";
import { Sheet } from "../../components/ui/Sheet";
import { m } from "../../i18n/messages";
import { relativeTime } from "../../lib/time";
import { uuidv4 } from "../../lib/uuid";
import { appAtomRegistry } from "../../state/atom-registry";
import { promptStash, type PromptStashEntry } from "../../state/prompt-stash";
import {
  getComposerDraftSnapshot,
  mergeComposerDraftContent,
  setComposerDraftText,
  useComposerDraft,
} from "../../state/use-composer-drafts";

const STASH_ACTION_ID = "prompt-stash:stash";
const OPEN_STASH_ACTION_ID = "prompt-stash:open";

function stashEntrySnippet(entry: PromptStashEntry): string {
  return replaceComposerContextReferences(entry.prompt, (reference) => reference.label)
    .trim()
    .replace(/\s+/g, " ");
}

// A second tap before the first stash saves would read the same draft and stash it twice.
const stashingDraftKeys = new Set<string>();

async function stashDraft(draftKey: string): Promise<void> {
  if (stashingDraftKeys.has(draftKey)) return;
  stashingDraftKeys.add(draftKey);
  try {
    await stashDraftOnce(draftKey);
  } finally {
    stashingDraftKeys.delete(draftKey);
  }
}

async function stashDraftOnce(draftKey: string): Promise<void> {
  const draft = getComposerDraftSnapshot(draftKey);
  if (draft.text.trim().length === 0) return;
  // Attachments are files the draft store owns and cleans up, so the stash holds text only.
  if (draft.attachments.length > 0) {
    Dialog.alert(
      m(msg("Attachments can't be stashed")),
      m(msg("Remove the attachments to stash this prompt's text.")),
    );
    return;
  }
  const result = await promptStash.stash({
    id: uuidv4(),
    createdAt: new Date().toISOString(),
    prompt: draft.text,
    ...(draft.context?.records.length
      ? { context: { version: 1 as const, records: draft.context.records } }
      : {}),
  });
  if (result === "stashed") {
    // Text typed while the stash was saving stays; the stash already holds the earlier copy.
    if (getComposerDraftSnapshot(draftKey).text === draft.text) setComposerDraftText(draftKey, "");
    return;
  }
  Dialog.alert(
    result === "full" ? m(msg("Prompt stash is full")) : m(msg("Couldn't stash prompt")),
    result === "full"
      ? m(msg("Delete a stashed prompt to make room."))
      : m(msg("Your prompt is still in the composer.")),
  );
}

/**
 * Stash actions for the composer's add menu, plus the sheet that lists stashed prompts.
 * Restoring appends to the current draft, as on web.
 */
export function useComposerPromptStash(draftKey: string) {
  const gt = useGT();
  const entries = useAtomValue(promptStash.entriesAtom);
  const draftText = useComposerDraft(draftKey).text;
  const [sheetOpen, setSheetOpen] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the stash from native storage on first use
  useEffect(() => {
    promptStash.ensureLoaded().catch((error: unknown) => {
      console.warn("[prompt-stash] could not load stash", error);
    });
  }, []);

  const actions: MenuAction[] = [
    {
      id: STASH_ACTION_ID,
      title: gt`Stash prompt`,
      image: "tray.and.arrow.down",
      attributes: draftText.trim().length === 0 ? { disabled: true } : undefined,
    },
    ...(entries.length > 0
      ? [
          {
            id: OPEN_STASH_ACTION_ID,
            // Android menus drop subtitles, so the count lives in the title.
            title: gt`${plural(
              { count: entries.length },
              {
                one: part`${{ count: entries.length }} stashed prompt`,
                other: part`${{ count: entries.length }} stashed prompts`,
              },
            )}`,
            image: "tray.and.arrow.up",
          },
        ]
      : []),
  ];

  const onPressAction = (id: string): boolean => {
    if (id === STASH_ACTION_ID) {
      void stashDraft(draftKey);
      return true;
    }
    if (id === OPEN_STASH_ACTION_ID) {
      setSheetOpen(true);
      return true;
    }
    return false;
  };

  const sheet =
    sheetOpen && entries.length > 0 ? (
      <PromptStashSheet
        entries={entries}
        onClose={() => setSheetOpen(false)}
        onDelete={(entry) => {
          void promptStash.take(entry.id).then((taken) => {
            if (!taken) {
              Dialog.alert(m(msg("Couldn't delete stashed prompt")), m(msg("Try again.")));
            } else if (appAtomRegistry.get(promptStash.entriesAtom).length === 0) {
              // Close once the last entry goes, so a later stash doesn't reopen the sheet.
              setSheetOpen(false);
            }
          });
        }}
        onRestore={(entry) => {
          setSheetOpen(false);
          void restoreEntry(draftKey, entry);
        }}
      />
    ) : null;

  return { actions, onPressAction, sheet };
}

async function restoreEntry(draftKey: string, entry: PromptStashEntry): Promise<void> {
  const result = await promptStash.restore(entry, (restored) =>
    mergeComposerDraftContent(draftKey, {
      text: restored.prompt,
      ...(restored.context ? { context: restored.context } : {}),
      attachments: [],
    }),
  );
  if (result === "failed") {
    Dialog.alert(m(msg("Couldn't restore prompt")), m(msg("It's still in your stash.")));
  }
}

function PromptStashSheet(props: {
  readonly entries: ReadonlyArray<PromptStashEntry>;
  readonly onClose: () => void;
  readonly onRestore: (entry: PromptStashEntry) => void;
  readonly onDelete: (entry: PromptStashEntry) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const insets = useSafeAreaInsets();
  return (
    <Sheet title={gt`Stashed prompts`} onClose={props.onClose}>
      <ScrollView
        contentInsetAdjustmentBehavior={Platform.OS === "ios" ? "automatic" : "never"}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: Math.max(20, insets.bottom),
        }}
      >
        <ListSection footer={gt`Restoring adds the prompt to this composer.`}>
          {props.entries.map((entry, index) => {
            const snippet = stashEntrySnippet(entry);
            const age = relativeTime(entry.createdAt, undefined, messages);
            return (
              <View
                key={entry.id}
                className={
                  index === 0
                    ? "flex-row items-center pr-2"
                    : "flex-row items-center border-t border-border-subtle pr-2"
                }
              >
                <RowPressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Restore stashed prompt: ${{ snippet }}, ${{ age }}`}
                  accessibilityActions={[{ name: "delete", label: gt`Delete stashed prompt` }]}
                  onAccessibilityAction={(event) => {
                    if (event.nativeEvent.actionName === "delete") props.onDelete(entry);
                  }}
                  onPress={() => props.onRestore(entry)}
                  className="min-w-0 flex-1"
                >
                  <View className="gap-1 px-4 py-3">
                    <Text textRole="body" className="text-foreground" numberOfLines={3}>
                      {snippet}
                    </Text>
                    <Text textRole="footnote" className="text-foreground-muted">
                      {age}
                    </Text>
                  </View>
                </RowPressable>
                <IconButton
                  accessibilityLabel={gt`Delete stashed prompt`}
                  icon="trash"
                  variant="danger"
                  onPress={() => props.onDelete(entry)}
                />
              </View>
            );
          })}
        </ListSection>
      </ScrollView>
    </Sheet>
  );
}
