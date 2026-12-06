import type { MenuAction } from "@react-native-menu/menu";
import { msg, useGT, useMessages } from "gt-react-native";
import { Pressable } from "react-native";

import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import { SymbolView } from "../../components/ui/AppSymbol";
import { Menu } from "../../components/ui/Menu";

const ATTACHMENT_MENU_ACTIONS: MenuAction[] = [
  { id: "photos", title: msg("Photo Library"), image: "photo" },
  { id: "files", title: msg("Choose Files"), image: "folder" },
];

export function ComposerAttachmentButton(props: {
  readonly disabled?: boolean;
  readonly size?: "regular" | "large";
  readonly supportsFiles: boolean;
  readonly onPickMedia: () => Promise<void>;
  readonly onPickFiles: () => Promise<void>;
  /** Appended after the attachment actions, such as the prompt stash. */
  readonly extraActions?: ReadonlyArray<MenuAction>;
  readonly onPressExtraAction?: (id: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { scale } = useAndroidControlSizing();
  const extraActions = props.extraActions ?? [];
  const showsMenu = !props.disabled && (props.supportsFiles || extraActions.length > 0);
  const button = (
    <Pressable
      accessibilityLabel={gt`Add attachment`}
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled }}
      className="size-[44px] shrink-0 items-center justify-center rounded-full active:opacity-70 disabled:opacity-50"
      disabled={props.disabled}
      onPress={showsMenu ? undefined : () => void props.onPickMedia()}
    >
      <SymbolView
        name="plus"
        size={Math.round((props.size === "large" ? 26 : 20) * scale)}
        weight="regular"
        tintColorClassName="accent-icon"
        type="monochrome"
      />
    </Pressable>
  );

  if (!showsMenu) {
    return button;
  }
  const attachmentActions = props.supportsFiles
    ? ATTACHMENT_MENU_ACTIONS
    : ATTACHMENT_MENU_ACTIONS.filter((action) => action.id === "photos");

  return (
    <Menu
      accessible
      accessibilityLabel={gt`Add attachment`}
      accessibilityRole="button"
      actions={[
        ...attachmentActions.map((action) => ({ ...action, title: m(action.title) })),
        ...extraActions,
      ]}
      onPressAction={({ nativeEvent }) => {
        if (nativeEvent.event === "photos") {
          void props.onPickMedia();
        } else if (nativeEvent.event === "files") {
          void props.onPickFiles();
        } else {
          props.onPressExtraAction?.(nativeEvent.event);
        }
      }}
    >
      {button}
    </Menu>
  );
}
