export function userTopic(userId: string) {
  return `user:${userId}`;
}

export const LIVE_EVENTS = {
  changed: "changed",
  draftProgress: "draft-progress",
} as const;

export type InboxChange = {
  table: "events" | "drafts";
  op: "insert" | "update" | "delete";
  id: string;
  status: string;
  eventId: string;
};

export type DraftProgress = {
  eventId: string;
  reply: string;
};
