import type { AddressInfo } from "node:net";

import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";
import { selectKnowledge } from "@/server/knowledge/retrieval";

import { SECRET_KEY } from "../e2e/settings";
import { startSupabase } from "../e2e/stand-ins/supabase";
import { catalogue, type SearchCase } from "./catalogue";

export type ShopEntry = {
  kind: "product" | "faq" | "policy";
  title: string;
  content: string;
  price?: string;
};

export async function openSearchShop(
  vectors: number[][] | null,
  entries: ShopEntry[] = catalogue,
) {
  const { db, addUser, server } = await startSupabase(0);
  const { id: userId } = await addUser("shop@example.test", "password");
  const { port } = server.address() as AddressInfo;
  const supabase = createClient<Database>(
    `http://127.0.0.1:${port}`,
    SECRET_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  for (const [i, { kind, title, content, price }] of entries.entries()) {
    await db.rows(
      `insert into public.knowledge_base (user_id, kind, title, content, metadata, embedding)
       values ($1, $2, $3, $4, $5, $6)`,
      [
        userId,
        kind,
        title,
        content,
        price ? { price } : {},
        vectors ? JSON.stringify(vectors[i]) : null,
      ],
    );
  }

  return {
    async search(
      { message, before }: SearchCase,
      embedQuery: ((text: string) => Promise<number[]>) | null,
    ) {
      const selection = await selectKnowledge(
        { db: supabase, embedQuery },
        {
          userId,
          message,
          history: before ? [{ from: "customer", text: before }] : [],
          smartSearchFromTokens: 0,
          coreBudgetChars: 0,
        },
      );
      const found = selection.items.map((item) => item.title);
      return { found, how: selection.search };
    },
    async close() {
      server.closeAllConnections();
      server.close();
      await db.close();
    },
  };
}

export const positionOf = (found: string[], { expected }: SearchCase) =>
  found.findIndex((title) => expected.test(title)) + 1;
