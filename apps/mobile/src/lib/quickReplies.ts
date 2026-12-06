export const MAX_QUICK_REPLIES = 8;
export const MAX_QUICK_REPLY_LENGTH = 120;

/** English like other text sent to an agent; users can replace them in Settings. */
export const DEFAULT_QUICK_REPLIES: ReadonlyArray<string> = [
  "Continue",
  "Yes, do it",
  "Looks good, ship it",
];

/** Trimmed, non-empty, unique and capped: the list a user can save. */
export function normalizeQuickReplies(values: ReadonlyArray<unknown>): string[] {
  const replies: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const reply = value.trim().slice(0, MAX_QUICK_REPLY_LENGTH);
    if (reply.length === 0 || replies.includes(reply)) continue;
    replies.push(reply);
    if (replies.length === MAX_QUICK_REPLIES) break;
  }
  return replies;
}

export interface QuickReplyVisibilityInput {
  /** Until preferences load, a disabled or edited list would flash the defaults. */
  readonly ready: boolean;
  readonly enabled: boolean;
  readonly replyCount: number;
  /** A new-task draft has no run to follow up on. */
  readonly isDraft: boolean;
  readonly hasLatestRun: boolean;
  readonly runActive: boolean;
  /** Text, attachments, focus or dictation: the user is writing their own message. */
  readonly composing: boolean;
  /** Sending would answer a pending approval or question instead of following up. */
  readonly awaitingResponse: boolean;
  readonly queued: boolean;
  readonly canSend: boolean;
}

export function shouldShowQuickReplies(input: QuickReplyVisibilityInput): boolean {
  return (
    input.ready &&
    input.enabled &&
    input.replyCount > 0 &&
    !input.isDraft &&
    input.hasLatestRun &&
    !input.runActive &&
    !input.composing &&
    !input.awaitingResponse &&
    !input.queued &&
    input.canSend
  );
}
