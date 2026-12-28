import type { SupabaseClient } from "@supabase/supabase-js";
import type { EmbeddingModel } from "ai";

import type { Database } from "@/db/types";

import {
  EMBEDDING_BATCH_SIZE,
  embedDocuments,
  embeddingText,
} from "./embeddings";
import { knowledgeMeta } from "./metadata";

type Db = SupabaseClient<Database>;

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

function needsEmbedding(modelId: string) {
  return `embedding.is.null,embedding_model.neq.${modelId}`;
}

export async function embedPendingBatch(
  db: Db,
  {
    userId,
    model,
    modelId,
  }: { userId: string; model: EmbeddingModel; modelId: string },
): Promise<{ found: number; saved: number }> {
  const { data: rows, error } = await db
    .from("knowledge_base")
    .select("id, title, content, metadata, updated_at")
    .eq("user_id", userId)
    .neq("kind", "brand_profile")
    .or(needsEmbedding(modelId))
    .order("created_at")
    .order("id")
    .limit(EMBEDDING_BATCH_SIZE);
  if (error) fail("Finding entries to index", error);
  if (!rows || rows.length === 0) return { found: 0, saved: 0 };

  const vectors = await embedDocuments(
    model,
    rows.map((row) =>
      embeddingText({ ...row, price: knowledgeMeta(row.metadata).price }),
    ),
  );

  const results = await Promise.all(
    rows.map((row, i) =>
      db
        .from("knowledge_base")
        .update({ embedding: vectors[i]!, embedding_model: modelId })
        .eq("id", row.id)
        .eq("updated_at", row.updated_at)
        .select("id"),
    ),
  );
  const failed = results.find((result) => result.error);
  if (failed?.error) fail("Saving vectors", failed.error);
  const saved = results.reduce((sum, r) => sum + (r.data?.length ?? 0), 0);
  return { found: rows.length, saved };
}

export async function findUsersNeedingEmbeddings(
  db: Db,
  modelId: string,
): Promise<string[]> {
  const { data, error } = await db
    .from("knowledge_base")
    .select("user_id")
    .neq("kind", "brand_profile")
    .or(needsEmbedding(modelId))
    .limit(1000);
  if (error) fail("Finding entries to index", error);
  return [...new Set((data ?? []).map((row) => row.user_id))];
}
