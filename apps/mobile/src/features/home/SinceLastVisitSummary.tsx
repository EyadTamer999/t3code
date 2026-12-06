import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { msg, plural, part, useGT, useMessages, type Msg } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { RowPressable } from "../../components/ui/RowPressable";
import { cn } from "../../lib/cn";
import type { SinceLastVisitItem, SinceLastVisitKind } from "./since-last-visit";

const VISIBLE_ITEM_LIMIT = 4;

// Same words and colors as the thread rows' status, so the summary reads like the list below it.
const KIND_PRESENTATION: Record<
  SinceLastVisitKind,
  {
    readonly label: string | Msg;
    readonly icon: AppSymbolName;
    readonly className: string;
    readonly iconTintClassName: string;
  }
> = {
  input: {
    label: msg({ context: "thread status, waiting for user input" })`Input`,
    icon: "questionmark.bubble",
    className: "text-adaptive-indigo-600-300",
    iconTintClassName: "accent-adaptive-indigo-600-300",
  },
  approval: {
    label: msg({ context: "thread status, waiting for approval" })`Approval`,
    icon: "exclamationmark.shield",
    className: "text-warning-foreground",
    iconTintClassName: "accent-warning-foreground",
  },
  failed: {
    label: msg({ context: "thread status" })`Failed`,
    icon: "exclamationmark.circle",
    className: "text-danger-foreground",
    iconTintClassName: "accent-danger-foreground",
  },
  completed: {
    label: msg({ context: "thread status, turn finished" })`Done`,
    icon: "checkmark.circle",
    className: "text-adaptive-emerald-700-300",
    iconTintClassName: "accent-adaptive-emerald-700-300",
  },
};

export function SinceLastVisitSummary(props: {
  readonly items: ReadonlyArray<SinceLastVisitItem>;
  readonly pane: "screen" | "sidebar";
  readonly onSelectThread: (thread: EnvironmentThreadShell) => void;
  readonly onDismiss: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const hiddenCount = Math.max(0, props.items.length - VISIBLE_ITEM_LIMIT);
  return (
    <View
      className={cn(
        "mb-3 overflow-hidden rounded-2xl border border-border bg-card",
        props.pane === "sidebar" ? "mx-1" : "mx-4",
      )}
    >
      <View className="flex-row items-center gap-2 pb-1 pl-3.5 pr-2 pt-2.5">
        <Text
          accessibilityRole="header"
          textRole="footnote"
          className="min-w-0 flex-1 font-t3-bold text-foreground"
        >
          {gt`Since your last visit`}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Dismiss summary`}
          onPress={props.onDismiss}
          hitSlop={8}
          className="h-7 w-7 items-center justify-center active:opacity-60"
        >
          <SymbolView name="xmark" size={13} tintColorClassName="accent-icon-muted" />
        </Pressable>
      </View>
      {props.items.slice(0, VISIBLE_ITEM_LIMIT).map((item) => {
        const presentation = KIND_PRESENTATION[item.kind];
        const label = m(presentation.label);
        return (
          <RowPressable
            key={item.key}
            accessibilityRole="button"
            accessibilityLabel={gt({
              context: "accessibility label of a thread row: the thread's title, then its status",
            })`${{ title: item.thread.title }}, ${{ status: label }}`}
            onPress={() => props.onSelectThread(item.thread)}
            className="min-h-10 flex-row items-center gap-2.5 px-3.5 py-2"
          >
            <SymbolView
              name={presentation.icon}
              size={15}
              tintColorClassName={presentation.iconTintClassName}
            />
            <Text numberOfLines={1} textRole="footnote" className="min-w-0 flex-1 text-foreground">
              {item.thread.title}
            </Text>
            <Text textRole="label" className={cn("font-t3-medium", presentation.className)}>
              {label}
            </Text>
          </RowPressable>
        );
      })}
      {hiddenCount > 0 ? (
        <Text textRole="label" className="px-3.5 pb-2.5 pt-0.5 text-foreground-muted">
          {gt`${plural(
            { count: hiddenCount },
            {
              one: part`${{ count: hiddenCount }} more thread changed`,
              other: part`${{ count: hiddenCount }} more threads changed`,
            },
          )}`}
        </Text>
      ) : (
        <View className="h-1.5" />
      )}
    </View>
  );
}
