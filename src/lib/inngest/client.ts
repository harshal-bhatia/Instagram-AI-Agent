import { eventType, Inngest } from "inngest";
import { z } from "zod";

import {
  PROBLEM_KINDS,
  type ProblemKind,
} from "@/server/notifications/problems";

export const inngest = new Inngest({
  id: "insta-reply-agent",
  isDev: process.env.NODE_ENV === "development" ? true : undefined,
});

export const eventReceived = eventType("instagram/event.received", {
  schema: z.object({ eventId: z.string() }),
});

export function draftRequest(eventId: string, attempt?: string) {
  return eventReceived.create(
    { eventId },
    { id: attempt ? `draft-${eventId}-${attempt}` : `draft-${eventId}` },
  );
}

export const sendRequested = eventType("instagram/reply.send-requested", {
  schema: z.object({ draftId: z.string() }),
});

export function sendRequest(draftId: string, attempt?: string) {
  return sendRequested.create(
    { draftId },
    { id: attempt ? `send-${draftId}-${attempt}` : `send-${draftId}` },
  );
}

export const knowledgeChanged = eventType("knowledge/changed", {
  schema: z.object({ userId: z.string() }),
});

export function knowledgeChangedEvent(userId: string) {
  return knowledgeChanged.create({ userId });
}

export const draftReady = eventType("drafts/ready", {
  schema: z.object({ draftId: z.string() }),
});

export function draftReadyEvent(draftId: string) {
  return draftReady.create({ draftId }, { id: `notify-${draftId}` });
}

export const quietHoursHeld = eventType("notifications/quiet-hours.held", {
  schema: z.object({
    userId: z.string(),
    since: z.string(),
    until: z.string(),
  }),
});

export function quietHoursEvent(userId: string, since: string, until: string) {
  return quietHoursHeld.create(
    { userId, since, until },
    { id: `quiet-${userId}-${until}` },
  );
}

export const problemFound = eventType("problems/found", {
  schema: z.object({
    userId: z.string(),
    kind: z.enum(PROBLEM_KINDS),
    detail: z.string(),
  }),
});

export function problemEvent(
  userId: string,
  kind: ProblemKind,
  detail: string,
) {
  return problemFound.create({ userId, kind, detail: detail.slice(0, 500) });
}

export const signedUp = eventType("accounts/signed-up", {
  schema: z.object({ userId: z.string(), name: z.string(), email: z.string() }),
});

export function signedUpEvent(userId: string, name: string, email: string) {
  return signedUp.create(
    { userId, name, email },
    { id: `signed-up-${userId}` },
  );
}
