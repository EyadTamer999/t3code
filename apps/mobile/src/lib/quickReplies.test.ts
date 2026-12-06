import { describe, expect, it } from "vite-plus/test";

import {
  MAX_QUICK_REPLIES,
  MAX_QUICK_REPLY_LENGTH,
  normalizeQuickReplies,
  shouldShowQuickReplies,
  type QuickReplyVisibilityInput,
} from "./quickReplies";

const settled: QuickReplyVisibilityInput = {
  ready: true,
  enabled: true,
  replyCount: 3,
  isDraft: false,
  hasLatestRun: true,
  runActive: false,
  composing: false,
  awaitingResponse: false,
  queued: false,
  canSend: true,
};

describe("shouldShowQuickReplies", () => {
  it("shows once the latest run has settled and the composer is empty", () => {
    expect(shouldShowQuickReplies(settled)).toBe(true);
  });

  it.each([
    ["preferences are still loading", { ready: false }],
    ["a run is active", { runActive: true }],
    ["the user is composing", { composing: true }],
    ["quick replies are turned off", { enabled: false }],
    ["the list is empty", { replyCount: 0 }],
    ["the thread has not run yet", { hasLatestRun: false }],
    ["it is a new-task draft", { isDraft: true }],
    ["an approval or question is pending", { awaitingResponse: true }],
    ["messages are queued", { queued: true }],
    ["sending is unavailable", { canSend: false }],
  ] satisfies ReadonlyArray<[string, Partial<QuickReplyVisibilityInput>]>)(
    "hides while %s",
    (_reason, change) => {
      expect(shouldShowQuickReplies({ ...settled, ...change })).toBe(false);
    },
  );
});

describe("normalizeQuickReplies", () => {
  it("trims, drops blanks, non-strings and duplicates, and caps length and count", () => {
    const long = "x".repeat(MAX_QUICK_REPLY_LENGTH + 10);
    expect(normalizeQuickReplies([" Continue ", "", "  ", 4, null, "Continue", long])).toEqual([
      "Continue",
      "x".repeat(MAX_QUICK_REPLY_LENGTH),
    ]);
    const many = Array.from({ length: MAX_QUICK_REPLIES + 3 }, (_, index) => `Reply ${index}`);
    expect(normalizeQuickReplies(many)).toHaveLength(MAX_QUICK_REPLIES);
  });
});
