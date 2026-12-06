import { T, useGT } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppText as Text, AppTextInput } from "../../../components/ui/AppText";
import { IconButton } from "../../../components/ui/IconButton";
import { ListActionRow } from "../../../components/ui/ListActionRow";
import { ListRowLayout } from "../../../components/ui/ListRowLayout";
import { cn } from "../../../lib/cn";
import {
  MAX_QUICK_REPLIES,
  MAX_QUICK_REPLY_LENGTH,
  normalizeQuickReplies,
} from "../../../lib/quickReplies";
import type { Preferences } from "../../../persistence/mobile-preferences";
import { saveMobilePreferences } from "../../../state/preferences";
import { useAtomCommand } from "../../../state/use-atom-command";
import { useQuickReplyPreferences } from "../../threads/ComposerQuickReplies";
import { SettingsSection } from "./SettingsSection";
import { SettingsSwitchRow } from "./SettingsSwitchRow";

export function QuickRepliesSettingsSection() {
  const gt = useGT();
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const { ready, enabled, customized, replies } = useQuickReplyPreferences();
  const [newReply, setNewReply] = useState("");
  const full = replies.length >= MAX_QUICK_REPLIES;
  const save = (patch: Partial<Preferences>) => void savePreferences(patch);
  const saveReplies = (next: ReadonlyArray<string>) =>
    save({ quickReplies: normalizeQuickReplies(next) });
  const trimmedReply = newReply.trim();
  const duplicate = replies.includes(trimmedReply);
  const canAdd = ready && !full && trimmedReply.length > 0 && !duplicate;
  const addReply = () => {
    if (!canAdd) return;
    saveReplies([...replies, trimmedReply]);
    setNewReply("");
  };

  return (
    <SettingsSection
      title={gt`Quick replies`}
      footer={gt`Shown above the composer when the agent has finished and the message box is empty. Tap one to send it.`}
    >
      <SettingsSwitchRow
        label={gt`Show quick replies`}
        value={enabled}
        disabled={!ready}
        onValueChange={(value) => save({ quickRepliesEnabled: value })}
      />
      {enabled ? (
        <>
          {replies.map((reply) => (
            <View key={reply} className="border-t border-border-subtle">
              <ListRowLayout
                label={reply}
                disabled={!ready}
                accessory={
                  <IconButton
                    icon="xmark.circle.fill"
                    tintColorClassName="accent-icon-muted"
                    accessibilityLabel={gt`Remove ${{ reply }}`}
                    disabled={!ready}
                    onPress={() => saveReplies(replies.filter((other) => other !== reply))}
                  />
                }
              />
            </View>
          ))}
          <View
            className={cn(
              "flex-row items-center gap-2 border-t border-border-subtle py-3 pl-4 pr-2",
              full && "opacity-45",
            )}
          >
            <AppTextInput
              className="min-w-0 flex-1"
              accessibilityLabel={gt`New quick reply`}
              value={newReply}
              onChangeText={setNewReply}
              placeholder={
                full
                  ? gt`Up to ${{ count: MAX_QUICK_REPLIES }} quick replies`
                  : gt`Add a quick reply`
              }
              editable={ready && !full}
              maxLength={MAX_QUICK_REPLY_LENGTH}
              autoCapitalize="sentences"
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              onSubmitEditing={addReply}
            />
            <IconButton
              icon="plus"
              accessibilityLabel={gt({ context: "verb, adds a quick reply" })`Add`}
              disabled={!canAdd}
              onPress={addReply}
            />
          </View>
          {duplicate && trimmedReply.length > 0 ? (
            <Text textRole="footnote" className="px-4 pb-3 text-foreground-muted">
              <T>That reply is already in the list.</T>
            </Text>
          ) : null}
          {customized ? (
            <View className="border-t border-border-subtle">
              <ListActionRow
                icon="arrow.uturn.backward"
                label={gt`Restore default replies`}
                disabled={!ready}
                onPress={() => save({ quickReplies: null })}
              />
            </View>
          ) : null}
        </>
      ) : null}
    </SettingsSection>
  );
}
