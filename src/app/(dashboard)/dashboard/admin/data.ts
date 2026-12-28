import "server-only";

import { requireAdmin } from "@/lib/auth/dal";
import { serverEnv } from "@/lib/server-env";
import { createAdminClient } from "@/lib/supabase/admin";
import { listAccess } from "@/server/access";
import { loadOverview } from "@/server/knowledge/retrieval";

const DAY = 24 * 60 * 60 * 1000;
export const CLIENTS_PER_PAGE = 20;

const count = { count: "exact", head: true } as const;

export async function getClients(page: number) {
  await requireAdmin();
  const db = createAdminClient();
  const { data, error } = await db.auth.admin.listUsers({
    page,
    perPage: CLIENTS_PER_PAGE,
  });
  if (error) throw new Error(`Listing accounts: ${error.message}`);

  const ids = data.users.map((user) => user.id);
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const [profiles, accounts, usage, access] = await Promise.all([
    db.from("profiles").select("id, full_name").in("id", ids),
    db
      .from("ig_accounts")
      .select("user_id, username, status, is_test")
      .in("user_id", ids)
      .neq("status", "disconnected")
      // A real account goes before the test one.
      .order("is_test"),
    Promise.all(
      ids.map(async (id) => {
        const [knowledge, messages, waiting] = await Promise.all([
          loadOverview(db, id),
          db
            .from("events")
            .select("id", count)
            .eq("user_id", id)
            .gte("received_at", since),
          db
            .from("drafts")
            .select("id", count)
            .eq("user_id", id)
            .eq("status", "pending"),
        ]);
        if (messages.error) {
          throw new Error(`Counting messages: ${messages.error.message}`);
        }
        if (waiting.error) {
          throw new Error(`Counting replies: ${waiting.error.message}`);
        }
        return {
          knowledge,
          messages: messages.count ?? 0,
          waiting: waiting.count ?? 0,
        };
      }),
    ),
    listAccess(db, ids),
  ]);
  if (profiles.error) {
    throw new Error(`Loading profiles: ${profiles.error.message}`);
  }
  if (accounts.error) {
    throw new Error(`Loading accounts: ${accounts.error.message}`);
  }

  const total = Math.max(
    data.total,
    (page - 1) * CLIENTS_PER_PAGE + data.users.length,
  );
  return {
    total,
    pages: Math.max(1, Math.ceil(total / CLIENTS_PER_PAGE)),
    clients: data.users.map((user, i) => ({
      id: user.id,
      email: user.email ?? "",
      name: profiles.data.find((p) => p.id === user.id)?.full_name ?? null,
      joinedAt: user.created_at,
      lastSeenAt: user.last_sign_in_at ?? null,
      instagram: accounts.data.find((a) => a.user_id === user.id) ?? null,
      access: access.get(user.id) ?? "waiting",
      ...usage[i]!,
    })),
  };
}

export type Client = Awaited<ReturnType<typeof getClients>>["clients"][number];

export async function getClientEmail(id: string): Promise<string | null> {
  await requireAdmin();
  const { data } = await createAdminClient().auth.admin.getUserById(id);
  return data.user?.email ?? null;
}

export async function getProblems(limit = 25) {
  await requireAdmin();
  const db = createAdminClient();
  const since = new Date(Date.now() - 7 * DAY).toISOString();
  const [drafting, sending] = await Promise.all([
    db
      .from("events")
      .select("id, user_id, status_reason, processed_at, received_at")
      .eq("status", "failed")
      .gte("received_at", since)
      .order("received_at", { ascending: false })
      .limit(limit),
    db
      .from("drafts")
      .select("id, user_id, error, updated_at")
      .eq("status", "failed")
      .gte("updated_at", since)
      .order("updated_at", { ascending: false })
      .limit(limit),
  ]);
  if (drafting.error) {
    throw new Error(`Loading failed messages: ${drafting.error.message}`);
  }
  if (sending.error) {
    throw new Error(`Loading failed replies: ${sending.error.message}`);
  }

  const problems = [
    ...drafting.data.map((event) => ({
      id: event.id,
      userId: event.user_id,
      what: "Writing a reply failed",
      error: event.status_reason,
      at: event.processed_at ?? event.received_at,
    })),
    ...sending.data.map((draft) => ({
      id: draft.id,
      userId: draft.user_id,
      what: "Sending a reply failed",
      error: draft.error,
      at: draft.updated_at,
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);

  const emails = new Map(
    await Promise.all(
      [...new Set(problems.map((p) => p.userId))].map(async (id) => {
        const { data } = await db.auth.admin.getUserById(id);
        return [id, data.user?.email ?? "Deleted account"] as const;
      }),
    ),
  );
  return problems.map((problem) => ({
    ...problem,
    email: emails.get(problem.userId) ?? "",
  }));
}

export async function getBacklog() {
  await requireAdmin();
  const db = createAdminClient();
  const overdue = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const dayAgo = new Date(Date.now() - DAY).toISOString();
  const [unwritten, unsent, unindexed] = await Promise.all([
    db
      .from("events")
      .select("id", count)
      .in("status", ["received", "processing"])
      .lt("received_at", overdue)
      .gt("received_at", dayAgo),
    db
      .from("drafts")
      .select("id", count)
      .in("status", ["approved", "edited", "sending"])
      .lt("decided_at", overdue),
    db
      .from("knowledge_base")
      .select("id", count)
      .neq("kind", "brand_profile")
      .or(
        `embedding.is.null,embedding_model.neq.${serverEnv.GEMINI_EMBEDDING_MODEL}`,
      ),
  ]);
  for (const result of [unwritten, unsent, unindexed]) {
    if (result.error) {
      throw new Error(`Loading the backlog: ${result.error.message}`);
    }
  }
  return {
    unwritten: unwritten.count ?? 0,
    unsent: unsent.count ?? 0,
    unindexed: unindexed.count ?? 0,
  };
}
