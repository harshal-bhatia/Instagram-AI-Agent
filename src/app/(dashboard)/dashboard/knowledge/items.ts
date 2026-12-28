import "server-only";

import type { Json, KnowledgeKind } from "@/db/types";
import type { createClient } from "@/lib/supabase/server";
import { itemChars } from "@/server/knowledge/limits";
import { knowledgeMeta } from "@/server/knowledge/metadata";

export type Item = {
  id: string;
  kind: KnowledgeKind;
  title: string;
  content: string;
  metadata: Json;
  embedding_model?: string | null;
};

type Supabase = Awaited<ReturnType<typeof createClient>>;

export async function loadItems(
  supabase: Supabase,
  userId: string,
): Promise<{ items: Item[]; migrated: boolean }> {
  const page = 1000;
  const read = async (columns: string) => {
    const items: Item[] = [];
    for (let from = 0; ; from += page) {
      const { data, error } = await supabase
        .from("knowledge_base")
        .select(columns)
        .eq("user_id", userId)
        .order("created_at")
        .order("id")
        .range(from, from + page - 1)
        .overrideTypes<Item[], { merge: false }>();
      if (error) return { error };
      items.push(...data);
      if (data.length < page) return { items };
    }
  };
  const full = await read(
    "id, kind, title, content, metadata, embedding_model",
  );
  if ("items" in full && full.items)
    return { items: full.items, migrated: true };
  // 42703: undefined column, i.e. the migration hasn't been run.
  if (full.error?.code !== "42703") {
    throw new Error(`Loading the knowledge base: ${full.error?.message}`);
  }
  const basic = await read("id, kind, title, content, metadata");
  if (!("items" in basic) || !basic.items) {
    throw new Error(`Loading the knowledge base: ${basic.error?.message}`);
  }
  return { items: basic.items, migrated: false };
}

export const charsOf = (item: Item) =>
  itemChars({ ...item, price: knowledgeMeta(item.metadata).price });
