import type { HistoryMessage } from "../ai/prompt";

export const HISTORY_MAX_LINES = 20;

export type HistoryInput = {
  customerMessages: {
    text: string | null;
    at: string;
    username?: string | null;
  }[];
  sentReplies: { text: string; at: string; igMessageId: string | null }[];
  ownerReplies: { text: string | null; at: string; igMessageId: string }[];
};

export function mergeHistory(input: HistoryInput): HistoryMessage[] {
  const sentIds = new Set(
    input.sentReplies.flatMap((r) => (r.igMessageId ? [r.igMessageId] : [])),
  );
  type Line = { at: string; message: HistoryMessage };
  const line = (
    at: string,
    from: HistoryMessage["from"],
    text: string,
    username?: string | null,
  ): Line => ({
    at,
    message: username ? { from, text, username } : { from, text },
  });
  const lines: Line[] = [
    ...input.customerMessages.flatMap((m) =>
      m.text ? [line(m.at, "customer", m.text, m.username)] : [],
    ),
    // Cleared after 30 days: empty, so left out.
    ...input.sentReplies.flatMap((r) =>
      r.text ? [line(r.at, "brand", r.text)] : [],
    ),
    ...input.ownerReplies.flatMap((r) =>
      r.text && !sentIds.has(r.igMessageId)
        ? [line(r.at, "brand", r.text)]
        : [],
    ),
  ];

  return lines
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-HISTORY_MAX_LINES)
    .map((line) => line.message);
}
