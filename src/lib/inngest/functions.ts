import "server-only";

import { APICallError } from "ai";
import { cron, NonRetriableError, RetryAfterError } from "inngest";

import {
  draftingProviderOptions,
  getDraftingModel,
  getEmbeddingModel,
} from "@/lib/ai";
import { getInstagramApi, getTokenCipher } from "@/lib/instagram";
import { KNOWLEDGE_UPLOADS_BUCKET } from "@/lib/knowledge-uploads";
import {
  emailPlan,
  isRetryableDeliveryError,
  loadPendingNotice,
  sendAdminProblemEmail,
  sendDraftEmail,
  sendOwnerProblemEmail,
  sendQuietHoursSummary,
  sendSignupEmail,
} from "@/lib/notifications";
import { MESSAGE_RETENTION_DAYS } from "@/lib/retention";
import { serverEnv } from "@/lib/server-env";
import { createAdminClient } from "@/lib/supabase/admin";
import { isDailyQuotaError, streamDraft } from "@/server/ai/drafter";
import { applyGuardrails } from "@/server/ai/guardrails";
import { formatKnowledge, PROMPT_VERSION } from "@/server/ai/prompt";
import { shouldAutoSend } from "@/server/approval/rules";
import {
  claimDraftForSending,
  decideDraft,
  extendDeadline,
  findDraftsPastDeadline,
  findStuckApprovedDrafts,
  markExpired,
  markSendFailed,
  markSent,
} from "@/server/approval/store";
import { InstagramApiError } from "@/server/instagram/api";
import { captionNeedsFetching, savePost } from "@/server/instagram/posts";
import {
  approvedUserIds,
  getAccess,
  NOT_APPROVED_REASON,
} from "@/server/access";
import { draftsAnsweredInInstagram } from "@/server/drafting/answered";
import {
  type DraftJob,
  findStuckEvents,
  loadDraftJob,
  saveDraft,
  setEventStatus,
} from "@/server/drafting/store";
import {
  EMBEDDING_BATCH_SIZE,
  embedQuery,
} from "@/server/knowledge/embeddings";
import {
  embedPendingBatch,
  findUsersNeedingEmbeddings,
} from "@/server/knowledge/indexing";
import { selectKnowledge } from "@/server/knowledge/retrieval";
import { removeStaleUploads } from "@/server/knowledge/upload-cleanup";
import {
  PROBLEM_EMAIL_PERIOD,
  type ProblemKind,
  PROBLEMS,
} from "@/server/notifications/problems";
import { createDraftProgressSender } from "@/server/realtime/draft-progress";
import { STOPPED_REASON } from "@/server/stopped-senders";
import {
  findAccountsNeedingRefresh,
  markTokenExpired,
  saveRefreshedToken,
} from "@/server/instagram/store";

import {
  draftReady,
  draftReadyEvent,
  draftRequest,
  eventReceived,
  inngest,
  knowledgeChanged,
  knowledgeChangedEvent,
  problemEvent,
  problemFound,
  quietHoursEvent,
  quietHoursHeld,
  sendRequest,
  sendRequested,
  signedUp,
} from "./client";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

const isLocal = process.env.NODE_ENV === "development";
const safetyNet = (production: string, local: string) =>
  cron(isLocal ? local : production);

const STUCK_AFTER = isLocal ? MINUTE : 5 * MINUTE;

async function reportProblem(
  userId: string | null,
  kind: ProblemKind,
  detail: string,
) {
  if (!userId) return;
  try {
    await inngest.send(problemEvent(userId, kind, detail));
  } catch (error) {
    console.error("[problems] reporting failed", kind, error);
  }
}

async function withEmailRetries<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (isRetryableDeliveryError(error)) throw error;
    throw new NonRetriableError(
      error instanceof Error ? error.message : String(error),
      { cause: error },
    );
  }
}

export const draftReply = inngest.createFunction(
  {
    id: "draft-reply",
    name: "Draft a reply",
    triggers: [eventReceived],
    retries: 4,
    throttle: {
      limit: serverEnv.GEMINI_REQUESTS_PER_MINUTE,
      period: "1m",
    },
    onFailure: async ({ event, error }) => {
      const eventId = (event.data.event.data as { eventId?: string }).eventId;
      if (!eventId) return;
      const userId = await setEventStatus(
        createAdminClient(),
        eventId,
        "failed",
        error.message.slice(0, 500),
      );
      await reportProblem(userId, "draft_failed", error.message);
    },
  },
  async ({ event, step }) => {
    const { eventId } = event.data;
    const db = createAdminClient();

    const job = await step.run("load-context", () => loadDraftJob(db, eventId));
    if (!job) return { skipped: "The event no longer exists." };
    if (job.alreadyDrafted) return { skipped: "Already drafted." };

    // Checked before anything else, so these cost no AI requests.
    const skipReason = !job.accountActive
      ? "The Instagram account was disconnected."
      : job.access !== "approved"
        ? NOT_APPROVED_REASON[job.access]
        : job.senderStopped
          ? STOPPED_REASON
          : !job.text?.trim()
            ? "The message has no text (photo, video or sticker)."
            : null;
    if (skipReason) {
      await step.run("mark-ignored", () =>
        setEventStatus(db, eventId, "ignored", skipReason),
      );
      return { skipped: skipReason };
    }

    if (!getDraftingModel()) {
      throw new NonRetriableError(
        "No Gemini API key: set GOOGLE_GENERATIVE_AI_API_KEY in .env.local and restart the server.",
      );
    }

    await step.run("mark-processing", () =>
      setEventStatus(db, eventId, "processing"),
    );

    // Comments: what the post is about, asked from Instagram once per post.
    const postCaption = await step.run("find-post-caption", () =>
      findPostCaption(db, job),
    );

    const knowledge = await step.run("find-knowledge", () => {
      const embedder = getEmbeddingModel();
      return selectKnowledge(
        {
          db,
          embedQuery: embedder ? (text) => embedQuery(embedder, text) : null,
        },
        {
          userId: job.userId,
          message: job.context.message,
          history: job.context.history,
          postCaption,
          smartSearchFromTokens: serverEnv.SMART_SEARCH_FROM_TOKENS,
          minSimilarity: serverEnv.SEARCH_MIN_SIMILARITY,
          similarityMargin: serverEnv.SEARCH_SIMILARITY_MARGIN,
        },
      );
    });
    const context = {
      ...job.context,
      postCaption,
      knowledge: knowledge.items,
      knowledgeMode: knowledge.mode,
      catalogueSummary: knowledge.summary,
    };

    const output = await step.run("generate-draft", async () => {
      const progress = createDraftProgressSender(db, {
        userId: job.userId,
        eventId,
      });
      try {
        return await streamDraft(getDraftingModel()!, context, {
          providerOptions: draftingProviderOptions(),
          onReply: (replySoFar) => progress.push(replySoFar),
        });
      } catch (error) {
        if (
          APICallError.isInstance(error) &&
          error.statusCode === 429 &&
          isDailyQuotaError(error)
        ) {
          throw new NonRetriableError(
            "Gemini's daily request limit is used up. It resets at midnight Pacific time (about 1:30 PM in India).",
            { cause: error },
          );
        }
        if (APICallError.isInstance(error) && error.statusCode === 429) {
          throw new RetryAfterError("Gemini rate limit reached", "60s", {
            cause: error,
          });
        }
        throw error;
      } finally {
        // Let the last piece reach the browser before the draft is saved.
        await progress.flush();
      }
    });

    const result = applyGuardrails({
      output,
      channel: job.channel,
      knowledgeText: formatKnowledge(context),
      blockedWords: context.blockedWords,
    });

    if (result.action === "ignore") {
      await step.run("mark-spam", () =>
        setEventStatus(db, eventId, "ignored", result.reason),
      );
      return { ignored: result.reason };
    }

    const draftId = await step.run("save-draft", () =>
      saveDraft(db, {
        job,
        reply: result.reply,
        intent: result.intent,
        confidence: result.confidence,
        needsHuman: result.needsHuman,
        reason: result.reasons.join(" "),
        language: output.language,
        model: serverEnv.GEMINI_MODEL,
        promptVersion: PROMPT_VERSION,
        knowledge: {
          mode: knowledge.mode,
          search: knowledge.search,
          items: knowledge.items.length,
          chars: knowledge.chars,
          ids: knowledge.ids,
        },
      }),
    );

    const autoSend = shouldAutoSend(
      {
        channel: job.channel,
        intent: result.intent,
        confidence: result.confidence,
        needsHuman: result.needsHuman,
      },
      job.approval,
    );
    if (autoSend) {
      const approved = await step.run("auto-approve", async () => {
        if ((await draftsAnsweredInInstagram(db, [draftId])).has(draftId)) {
          return "answered" as const;
        }
        return decideDraft(db, {
          draftId,
          userId: job.userId,
          actorId: null,
          via: "auto",
          decision: { kind: "approve", editedText: null },
        });
      });
      if (approved === "answered") {
        await step.sendEvent("notify", draftReadyEvent(draftId));
      } else if (approved) {
        await step.sendEvent("send", sendRequest(draftId));
      }
    } else {
      // Waits for the owner: tell them by email.
      await step.sendEvent("notify", draftReadyEvent(draftId));
    }

    return {
      draftId,
      intent: result.intent,
      needsHuman: result.needsHuman,
      autoSend,
    };
  },
);

async function findPostCaption(
  db: ReturnType<typeof createAdminClient>,
  job: Pick<DraftJob, "post" | "isTestAccount" | "igAccountId" | "userId">,
): Promise<string | null> {
  const { post } = job;
  if (!post) return null;
  if (job.isTestAccount || !captionNeedsFetching(post.fetchedAt)) {
    return post.caption;
  }
  const api = getInstagramApi();
  if (!api) return post.caption;

  try {
    const { data: account, error } = await db
      .from("ig_accounts")
      .select("access_token_encrypted")
      .eq("id", job.igAccountId)
      .single();
    if (error) throw new Error(error.message);
    if (!account.access_token_encrypted) return post.caption;
    const media = await api.getMedia(
      getTokenCipher().decrypt(account.access_token_encrypted),
      post.mediaId,
    );
    const details = {
      caption: media.caption ?? null,
      mediaType: media.media_type ?? null,
      permalink: media.permalink ?? null,
    };
    await savePost(db, {
      userId: job.userId,
      igAccountId: job.igAccountId,
      mediaId: post.mediaId,
      ...details,
    });
    return details.caption;
  } catch (error) {
    // The next comment on this post tries again.
    console.warn(
      "[drafting] couldn't load the post's caption",
      error instanceof Error ? error.message : error,
    );
    return post.caption;
  }
}

export const sendReply = inngest.createFunction(
  {
    id: "send-reply",
    name: "Send a reply",
    triggers: [sendRequested],
    retries: 3,
    concurrency: { limit: 5 },
    onFailure: async ({ event, error }) => {
      const draftId = (event.data.event.data as { draftId?: string }).draftId;
      if (!draftId) return;
      const userId = await markSendFailed(
        createAdminClient(),
        draftId,
        error.message,
      );
      await reportProblem(userId, "send_failed", error.message);
    },
  },
  async ({ event, step }) => {
    const db = createAdminClient();
    const job = await step.run("claim", () =>
      claimDraftForSending(db, event.data.draftId),
    );
    if (!job) return { skipped: "Not waiting to be sent." };

    if (job.deadline && new Date(job.deadline).getTime() < Date.now()) {
      await step.run("mark-expired", () =>
        markExpired(db, job.draftId, job.userId),
      );
      return { expired: true };
    }
    if (job.account.status !== "active") {
      throw new NonRetriableError(
        job.account.status === "token_expired"
          ? "Instagram access expired. Reconnect the account and try again."
          : "The Instagram account is disconnected.",
      );
    }

    const messageId = await step.run("send", async () => {
      if (job.account.isTest) return `test_${crypto.randomUUID()}`;

      const api = getInstagramApi();
      if (!api || !job.account.tokenEncrypted) {
        throw new NonRetriableError(
          "Instagram isn't set up on this server, so the reply can't be sent.",
        );
      }
      const token = getTokenCipher().decrypt(job.account.tokenEncrypted);
      try {
        switch (job.replyType) {
          case "dm":
            return (
              await api.sendMessage(token, { id: job.recipientId }, job.text)
            ).message_id;
          case "private_reply":
            return (
              await api.sendMessage(
                token,
                { comment_id: job.commentId },
                job.text,
              )
            ).message_id;
          case "comment_reply":
            return (
              await api.replyToComment(token, job.topLevelCommentId, job.text)
            ).id;
        }
      } catch (error) {
        if (
          error instanceof InstagramApiError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.status !== 429
        ) {
          throw new NonRetriableError(error.message, { cause: error });
        }
        throw error;
      }
    });

    await step.run("mark-sent", () => markSent(db, job, messageId));
    return { sent: true, messageId };
  },
);

export const expireDrafts = inngest.createFunction(
  {
    id: "expire-drafts",
    name: "Expire replies past Instagram's window",
    triggers: [cron("TZ=UTC 15 * * * *")],
  },
  async ({ step }) =>
    step.run("expire", async () => {
      const db = createAdminClient();
      const now = new Date();
      const candidates = await findDraftsPastDeadline(db, now);
      let expired = 0;
      for (const draft of candidates) {
        if (draft.deadline && new Date(draft.deadline) > now) {
          await extendDeadline(db, draft.id, draft.deadline);
        } else {
          await markExpired(db, draft.id, draft.userId);
          expired++;
        }
      }
      return { checked: candidates.length, expired };
    }),
);

export const requeueStuckEvents = inngest.createFunction(
  {
    id: "requeue-stuck-events",
    name: "Re-queue messages without a draft",
    triggers: [safetyNet("5 * * * *", "*/2 * * * *")],
  },
  async ({ step }) => {
    const ids = await step.run("find-stuck-events", () =>
      findStuckEvents(createAdminClient(), {
        olderThan: new Date(Date.now() - STUCK_AFTER),
        newerThan: new Date(Date.now() - DAY),
      }),
    );
    if (ids.length > 0) {
      await step.sendEvent(
        "requeue",
        ids.map((id) => draftRequest(id)),
      );
    }

    // Approved replies whose send request never arrived.
    const drafts = await step.run("find-unsent-approved", () =>
      findStuckApprovedDrafts(
        createAdminClient(),
        new Date(Date.now() - STUCK_AFTER),
      ),
    );
    if (drafts.length > 0) {
      await step.sendEvent(
        "resend",
        drafts.map((id) => sendRequest(id)),
      );
    }
    return { requeued: ids.length, resent: drafts.length };
  },
);

export const refreshInstagramTokens = inngest.createFunction(
  {
    id: "refresh-instagram-tokens",
    name: "Renew Instagram tokens",
    triggers: [cron("TZ=UTC 0 3 * * *")],
  },
  async ({ step }) => {
    const api = getInstagramApi();
    if (!api) return { skipped: "Instagram app is not configured." };

    const accounts = await step.run("find-accounts", () =>
      findAccountsNeedingRefresh(
        createAdminClient(),
        new Date(Date.now() + 10 * DAY),
      ),
    );

    let renewed = 0;
    for (const account of accounts) {
      const ok = await step.run(`renew-${account.id}`, async () => {
        const db = createAdminClient();
        const cipher = getTokenCipher();
        try {
          const token = cipher.decrypt(account.access_token_encrypted!);
          const fresh = await api.refreshLongLivedToken(token);
          await saveRefreshedToken(
            db,
            account.id,
            cipher.encrypt(fresh.access_token),
            fresh.expires_in,
          );
          return true;
        } catch (error) {
          console.error("[tokens] renewal failed", account.id, error);
          const left =
            new Date(account.token_expires_at).getTime() - Date.now();
          if (left < 0) {
            await markTokenExpired(db, account.id, account.user_id);
          }
          // A single failed day is normal; a week of them isn't.
          if (left < 3 * DAY) {
            await reportProblem(
              account.user_id,
              "instagram_access",
              error instanceof Error ? error.message : String(error),
            );
          }
          return false;
        }
      });
      if (ok) renewed++;
    }
    return { checked: accounts.length, renewed };
  },
);

const MAX_EMBEDDING_BATCHES = 120;

export const embedKnowledge = inngest.createFunction(
  {
    id: "embed-knowledge",
    name: "Index knowledge for smart search",
    triggers: [knowledgeChanged],
    debounce: { key: "event.data.userId", period: "5s", timeout: "1m" },
    concurrency: { key: "event.data.userId", limit: 1 },
    retries: 6,
    onFailure: async ({ event, error }) => {
      const userId = (event.data.event.data as { userId?: string }).userId;
      await reportProblem(userId ?? null, "indexing_failed", error.message);
    },
  },
  async ({ event, step }) => {
    const { userId } = event.data;
    if (!getEmbeddingModel()) {
      return { skipped: "No Gemini API key, so entries can't be indexed yet." };
    }
    const access = await step.run("check-access", () =>
      getAccess(createAdminClient(), userId),
    );
    if (access !== "approved") return { skipped: NOT_APPROVED_REASON[access] };

    let indexed = 0;
    for (let batch = 0; batch < MAX_EMBEDDING_BATCHES; batch++) {
      const { found, saved } = await step.run(
        `embed-batch-${batch}`,
        async () => {
          try {
            return await embedPendingBatch(createAdminClient(), {
              userId,
              model: getEmbeddingModel()!,
              modelId: serverEnv.GEMINI_EMBEDDING_MODEL,
            });
          } catch (error) {
            if (APICallError.isInstance(error) && error.statusCode === 429) {
              if (isDailyQuotaError(error)) {
                throw new NonRetriableError(
                  "Gemini's daily embedding limit is used up (each entry counts as one request). It resets at midnight Pacific time (about 1:30 PM in India), and indexing then continues by itself.",
                  { cause: error },
                );
              }
              // Per-minute limit: try again in a minute.
              throw new RetryAfterError(
                "Gemini embedding limit reached",
                "60s",
                { cause: error },
              );
            }
            throw error;
          }
        },
      );
      indexed += saved;
      if (found < EMBEDDING_BATCH_SIZE || saved === 0) break;
    }
    return { indexed };
  },
);

export const indexMissingKnowledge = inngest.createFunction(
  {
    id: "index-missing-knowledge",
    name: "Index knowledge that has no vectors",
    triggers: [safetyNet("35 * * * *", "*/15 * * * *")],
  },
  async ({ step }) => {
    if (!getEmbeddingModel()) return { skipped: "No Gemini API key." };
    const users = await step.run("find-users", async () => {
      const db = createAdminClient();
      const waiting = await findUsersNeedingEmbeddings(
        db,
        serverEnv.GEMINI_EMBEDDING_MODEL,
      );
      const approved = await approvedUserIds(db, waiting);
      return waiting.filter((id) => approved.has(id));
    });
    if (users.length > 0) {
      await step.sendEvent(
        "index",
        users.map((userId) => knowledgeChangedEvent(userId)),
      );
    }
    return { users: users.length };
  },
);

export const notifyDraft = inngest.createFunction(
  {
    id: "notify-draft",
    name: "Tell the owner about a new draft",
    triggers: [draftReady],
    retries: 3,
  },
  async ({ event, step }) => {
    const { draftId } = event.data;
    const plan = await step.run("load", async () => {
      const db = createAdminClient();
      const notice = await loadPendingNotice(db, draftId);
      if (!notice) return null;
      return { notice, email: await emailPlan(db, notice.userId) };
    });
    if (!plan) return { skipped: "The draft is no longer waiting." };
    if (!plan.email.on) return { skipped: "Email notifications are off." };

    const { quiet } = plan.email;
    if (quiet) {
      // A draft saved just before quiet hours can get here just after.
      const since = new Date(new Date(quiet.start).getTime() - 5 * MINUTE);
      await step.sendEvent(
        "hold",
        quietHoursEvent(plan.notice.userId, since.toISOString(), quiet.end),
      );
      return { heldUntil: quiet.end };
    }

    await step.run("email", () =>
      withEmailRetries(() => sendDraftEmail(createAdminClient(), plan.notice)),
    );
    return { emailed: true };
  },
);

export const quietHoursSummary = inngest.createFunction(
  {
    id: "quiet-hours-summary",
    name: "Email a summary after quiet hours",
    triggers: [quietHoursHeld],
    retries: 3,
  },
  async ({ event, step }) => {
    const { userId, since, until } = event.data;
    await step.sleepUntil("quiet-hours-end", until);
    const waiting = await step.run("email", async () => {
      const db = createAdminClient();
      // Email may have been switched off in the meantime.
      if (!(await emailPlan(db, userId)).on) return 0;
      return withEmailRetries(() =>
        sendQuietHoursSummary(db, userId, { since, until }),
      );
    });
    return { waiting };
  },
);

const problemRateLimit = {
  key: 'event.data.userId + "-" + event.data.kind',
  limit: 1,
  period: PROBLEM_EMAIL_PERIOD,
} as const;

export const notifyProblem = inngest.createFunction(
  {
    id: "notify-problem",
    name: "Tell the owner about a problem",
    triggers: [problemFound],
    retries: 3,
    rateLimit: problemRateLimit,
  },
  async ({ event, step, runId }) => {
    const { userId, kind } = event.data;
    if (!PROBLEMS[kind].owner) return { skipped: "For the admin only." };
    const plan = await step.run("load", () =>
      emailPlan(createAdminClient(), userId),
    );
    if (!plan.on) return { skipped: "Email notifications are off." };
    if (plan.quiet) await step.sleepUntil("quiet-hours-end", plan.quiet.end);
    const skipped = await step.run("email", () =>
      withEmailRetries(() =>
        sendOwnerProblemEmail(createAdminClient(), userId, kind, runId),
      ),
    );
    return skipped ? { skipped } : { emailed: kind };
  },
);

export const alertAdmin = inngest.createFunction(
  {
    id: "alert-admin",
    name: "Tell the admin about a problem",
    triggers: [problemFound],
    retries: 3,
    rateLimit: problemRateLimit,
  },
  async ({ event, step, runId }) => {
    const { userId, kind, detail } = event.data;
    const skipped = await step.run("email", () =>
      withEmailRetries(() =>
        sendAdminProblemEmail(createAdminClient(), userId, kind, detail, runId),
      ),
    );
    return skipped ? { skipped } : { emailed: kind };
  },
);

export const notifySignup = inngest.createFunction(
  {
    id: "notify-signup",
    name: "Tell the admin about a new sign-up",
    triggers: [signedUp],
    retries: 3,
  },
  async ({ event, step }) =>
    step.run("email", () => sendSignupEmail(event.data)),
);

export const clearOldMessages = inngest.createFunction(
  {
    id: "clear-old-messages",
    name: "Clear messages older than 30 days",
    triggers: [cron("TZ=UTC 0 2 * * *")],
  },
  async ({ step }) =>
    step.run("clear", async () => {
      const { data, error } = await createAdminClient().rpc(
        "clear_old_messages",
        { p_days: MESSAGE_RETENTION_DAYS },
      );
      // PGRST202: the migration hasn't been run yet.
      if (error?.code === "PGRST202") {
        return { skipped: "Run 20261219150000_clear_old_messages.sql." };
      }
      if (error) throw new Error(`Clearing old messages: ${error.message}`);
      return data;
    }),
);

export const cleanUpUploads = inngest.createFunction(
  {
    id: "clean-up-uploads",
    name: "Delete leftover uploads",
    triggers: [cron("TZ=UTC 30 3 * * *")],
  },
  async ({ step }) =>
    step.run("delete", async () => ({
      deleted: await removeStaleUploads(
        createAdminClient().storage.from(KNOWLEDGE_UPLOADS_BUCKET),
        new Date(Date.now() - DAY),
      ),
    })),
);

export const functions = [
  draftReply,
  sendReply,
  expireDrafts,
  requeueStuckEvents,
  refreshInstagramTokens,
  embedKnowledge,
  indexMissingKnowledge,
  notifyDraft,
  quietHoursSummary,
  notifyProblem,
  alertAdmin,
  cleanUpUploads,
  clearOldMessages,
  notifySignup,
];
