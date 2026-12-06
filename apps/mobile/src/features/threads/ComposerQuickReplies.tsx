import { useAtomValue } from "@effect/atom-react";
import { AsyncResult } from "effect/reactivity";
import { useGT, useMessages } from "gt-react-native";
import { ScrollView, View } from "react-native";
import Animated, { FadeIn, FadeOut, ReduceMotion } from "react-native-reanimated";

import { Chip } from "../../components/ui/Chip";
import { DEFAULT_QUICK_REPLIES } from "../../lib/quickReplies";
import { mobilePreferencesAtom } from "../../state/preferences";

export function useQuickReplyPreferences() {
  const m = useMessages();
  const preferencesResult = useAtomValue(mobilePreferencesAtom);
  const preferences = AsyncResult.isSuccess(preferencesResult) ? preferencesResult.value : null;
  return {
    ready: preferences !== null && !preferencesResult.waiting,
    enabled: preferences?.quickRepliesEnabled ?? true,
    customized: preferences?.quickReplies != null,
    replies: preferences?.quickReplies ?? DEFAULT_QUICK_REPLIES.map((reply) => m(reply)),
  };
}

export function ComposerQuickReplies(props: {
  readonly replies: ReadonlyArray<string>;
  readonly onSend: (reply: string) => void;
}) {
  const gt = useGT();
  return (
    <Animated.View
      entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)}
      exiting={FadeOut.duration(120).reduceMotion(ReduceMotion.System)}
    >
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        accessibilityLabel={gt`Quick replies`}
        className="grow-0"
      >
        {/* The padding keeps each chip's hit slop, for a 44pt target, inside the scroll view. */}
        <View className="flex-row gap-2 px-1 pb-2 pt-1.5">
          {props.replies.map((reply) => (
            <Chip
              key={reply}
              glass
              label={reply}
              accessibilityLabel={gt`Send ${{ reply }}`}
              onPress={() => props.onSend(reply)}
            />
          ))}
        </View>
      </ScrollView>
    </Animated.View>
  );
}
