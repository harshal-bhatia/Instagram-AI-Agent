import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Json, KnowledgeKind } from "@/db/types";

import type { HistoryMessage, KnowledgeItem } from "../ai/prompt";
import { joinChunks } from "./chunk";
import {
  CORE_BUDGET_CHARS,
  FULL_CONTEXT_MAX_ITEMS,
  SEARCH_BUDGET_CHARS,
  SEARCH_MAX_ITEMS,
  SEARCH_MIN_SIMILARITY,
  SEARCH_SIMILARITY_MARGIN,
  itemChars,
} from "./limits";
import { knowledgeMeta } from "./metadata";

type Db = SupabaseClient<Database>;

export type KnowledgeOverview = {
  items: number;
  chars: number;
  searchable: number;
  embedded: number;
  counts: Partial<Record<KnowledgeKind, number>>;
  priceMin: number | null;
  priceMax: number | null;
  cheapest: { title: string; price: string }[];
};

export type KnowledgeSelection = {
  mode: "full" | "search";
  items: KnowledgeItem[];
  summary: string | null;
  search: "hybrid" | "keywords" | null;
  ids: string[];
  chars: number;
};

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

export function parseOverview(json: Json): KnowledgeOverview {
  const o =
    json && typeof json === "object" && !Array.isArray(json)
      ? (json as Record<string, Json | undefined>)
      : {};
  const num = (v: Json | undefined) =>
    typeof v === "number" ? v : typeof v === "string" ? Number(v) || 0 : 0;
  const maybe = (v: Json | undefined) =>
    v === null || v === undefined ? null : num(v);
  const counts: Partial<Record<KnowledgeKind, number>> = {};
  const rawCounts = o.counts;
  if (rawCounts && typeof rawCounts === "object" && !Array.isArray(rawCounts)) {
    for (const [kind, n] of Object.entries(rawCounts)) {
      counts[kind as KnowledgeKind] = num(n);
    }
  }
  const cheapest = Array.isArray(o.cheapest)
    ? o.cheapest.flatMap((entry) => {
        const e =
          entry && typeof entry === "object" && !Array.isArray(entry)
            ? entry
            : {};
        return typeof e.title === "string" && typeof e.price === "string"
          ? [{ title: e.title, price: e.price }]
          : [];
      })
    : [];
  return {
    items: num(o.items),
    chars: num(o.chars),
    searchable: num(o.searchable),
    embedded: num(o.embedded),
    counts,
    priceMin: maybe(o.priceMin),
    priceMax: maybe(o.priceMax),
    cheapest,
  };
}

export async function loadOverview(
  db: Db,
  userId: string,
): Promise<KnowledgeOverview> {
  const { data, error } = await db.rpc("knowledge_overview", {
    p_user_id: userId,
  });
  if (error?.code === "PGRST202") {
    throw new Error(
      "Smart knowledge search isn't set up: run supabase/migrations/20261216090000_smart_knowledge.sql in the Supabase SQL editor.",
    );
  }
  if (error) fail("Measuring the knowledge base", error);
  return parseOverview(data);
}

export function fitsWhole(
  overview: KnowledgeOverview,
  smartSearchFromTokens: number,
): boolean {
  if (overview.items === 0) return true;
  return (
    overview.chars <= smartSearchFromTokens * 4 &&
    overview.items <= FULL_CONTEXT_MAX_ITEMS
  );
}

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export function catalogueSummary(overview: KnowledgeOverview): string {
  const products = overview.counts.product ?? 0;
  const faqs = overview.counts.faq ?? 0;
  const parts: string[] = [];
  if (products > 0) {
    let line = plural(products, "product", "products");
    const { priceMin, priceMax, cheapest } = overview;
    if (priceMin !== null && priceMax !== null) {
      const range =
        priceMin === priceMax
          ? `all ${rupees(priceMin)}`
          : `prices ${rupees(priceMin)} to ${rupees(priceMax)}`;
      const lowest = cheapest.length
        ? `; lowest priced: ${cheapest.map((c) => `${c.title} (${c.price})`).join(", ")}`
        : "";
      line += ` (${range}${lowest})`;
    }
    parts.push(line);
  }
  if (faqs > 0) parts.push(plural(faqs, "FAQ", "FAQs"));
  return parts.length
    ? `The full catalogue has ${parts.join(" and ")}.`
    : "The knowledge base has no products or FAQs yet.";
}

export const SEARCH_CAPTION_CHARS = 200;

export function searchText(
  message: string,
  history: HistoryMessage[],
  postCaption: string | null = null,
) {
  const earlier = history
    .filter((m) => m.from === "customer")
    .slice(-2)
    .map((m) => m.text);
  const caption = postCaption?.trim().slice(0, SEARCH_CAPTION_CHARS);
  return [...earlier, message, ...(caption ? [caption] : [])]
    .join("\n")
    .slice(-1000);
}

const STOPWORDS = new Set(
  (
    "a an and are as at be but by can could do does did for from had has have hi hello hey how i if in " +
    "is it its me my no not of on or our please pls plz so than that the their them then there these " +
    "they this to too us very was we what when where which who why will with would you your yours " +
    "want need know tell get give any some much many also just ok okay thanks thank dear sir mam " +
    "hai hain ho hoga kya ka ki ke ko se me mein mai main aap ap kaise kitna kitne kab bhi ye yeh " +
    "wo woh tha thi the na nahi nhi haan han ji bhai"
  ).split(" "),
);

export function keywordsOf(text: string): string[] {
  // \p{M} keeps Hindi vowel signs inside their words.
  const words = text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const out = new Set<string>();
  for (const word of words) {
    if (STOPWORDS.has(word)) continue;
    if (word.length < 2 && !/\d/.test(word)) continue;
    if (/^[\p{L}\p{M}]+$/u.test(word) && word.length > 3) {
      out.add(`${word.endsWith("s") ? word.slice(0, -1) : word}:*`);
    } else {
      out.add(word);
    }
    if (out.size >= 24) break;
  }
  return [...out];
}

export type Match = {
  id: string;
  kind: KnowledgeKind;
  title: string;
  content: string;
  metadata: Json;
  chars: number;
  semantic_rank: number | null;
  keyword_rank: number | null;
  similarity?: number | null;
};

export function codesIn(keywords: string[]): string[] {
  return keywords.filter((k) => /\d/.test(k) && /[\p{L}]/u.test(k));
}

export function applyCutoff<T extends Match>(
  matches: T[],
  options: { minSimilarity: number; margin: number; codes: string[] },
): T[] {
  const scored = matches.filter((m) => typeof m.similarity === "number");
  if (scored.length === 0) return matches;
  const best = Math.max(...scored.map((m) => m.similarity!));
  const floor = Math.max(options.minSimilarity, best - options.margin);
  const hasCode = (m: Match) => {
    const text = `${m.title}\n${m.content}`.toLowerCase();
    return options.codes.some((code) => text.includes(code));
  };
  return matches.filter((m) =>
    typeof m.similarity === "number"
      ? m.similarity >= floor || hasCode(m)
      : m.keyword_rank !== null,
  );
}

export function fuseRankings<T extends Match>(matches: T[]): T[] {
  const score = (m: Match) =>
    (m.semantic_rank ? 1 / (60 + m.semantic_rank) : 0) +
    (m.keyword_rank ? 1 / (60 + m.keyword_rank) : 0);
  return [...matches].sort((a, b) => score(b) - score(a));
}

export function closestFirst<T extends Match>(ranked: T[]): T[] {
  let closest = -1;
  ranked.forEach((m, i) => {
    if (
      typeof m.similarity === "number" &&
      (closest === -1 || m.similarity > ranked[closest]!.similarity!)
    ) {
      closest = i;
    }
  });
  if (closest <= 0) return ranked;
  return [ranked[closest]!, ...ranked.filter((_, i) => i !== closest)];
}

export function pickWithinBudget<T extends { chars: number }>(
  ranked: T[],
  budgetChars: number,
  maxItems: number,
): T[] {
  const picked: T[] = [];
  let used = 0;
  for (const item of ranked) {
    if (picked.length >= maxItems) break;
    if (used + item.chars > budgetChars) continue;
    picked.push(item);
    used += item.chars;
  }
  return picked;
}

export function chooseCorePolicies(
  policies: { id: string; chars: number; metadata: Json }[],
  budgetChars: number,
): string[] {
  const groups = new Map<string, { ids: string[]; chars: number }>();
  for (const p of policies) {
    const { source } = knowledgeMeta(p.metadata);
    const key = source ? `file:${source}` : `item:${p.id}`;
    const group = groups.get(key) ?? { ids: [], chars: 0 };
    group.ids.push(p.id);
    group.chars += p.chars;
    groups.set(key, group);
  }
  const core: string[] = [];
  let used = 0;
  for (const group of [...groups.values()].sort((a, b) => a.chars - b.chars)) {
    if (used + group.chars > budgetChars) continue;
    core.push(...group.ids);
    used += group.chars;
  }
  return core;
}

type Row = {
  id: string;
  kind: KnowledgeKind;
  title: string;
  content: string;
  metadata: Json;
};

function toItem(row: Row): KnowledgeItem {
  const meta = knowledgeMeta(row.metadata);
  return {
    kind: row.kind,
    title: row.title,
    content: row.content,
    price: meta.price,
    document: meta.document,
  };
}

export function rowsToItems(rows: Row[]): KnowledgeItem[] {
  const items: KnowledgeItem[] = [];
  const files = new Map<string, Row[]>();
  for (const row of rows) {
    const meta = knowledgeMeta(row.metadata);
    if (meta.document && meta.source && meta.chunk) {
      const key = `${row.kind}:${meta.source}`;
      files.set(key, [...(files.get(key) ?? []), row]);
    } else {
      items.push(toItem(row));
    }
  }
  for (const sections of files.values()) {
    const sorted = sections
      .map((row) => ({ row, chunk: knowledgeMeta(row.metadata).chunk! }))
      .sort((a, b) => a.chunk.index - b.chunk.index);
    const complete =
      sorted.length === sorted[0]!.chunk.count &&
      sorted.every((s, i) => s.chunk.index === i);
    if (!complete) {
      items.push(...sorted.map((s) => toItem(s.row)));
      continue;
    }
    const first = sorted[0]!.row;
    items.push({
      kind: first.kind,
      title: knowledgeMeta(first.metadata).source!,
      content: joinChunks(
        sorted.map((s) => ({
          content: s.row.content,
          overlap: s.chunk.overlap,
        })),
      ),
      price: null,
      document: true,
    });
  }
  return items;
}

const totalChars = (items: KnowledgeItem[]) =>
  items.reduce((sum, item) => sum + itemChars(item), 0);

const SEARCHED_KINDS: KnowledgeKind[] = ["product", "faq", "policy"];

export async function selectKnowledge(
  deps: {
    db: Db;
    embedQuery: ((text: string) => Promise<number[]>) | null;
  },
  input: {
    userId: string;
    message: string;
    history: HistoryMessage[];
    postCaption?: string | null;
    smartSearchFromTokens: number;
    coreBudgetChars?: number;
    minSimilarity?: number;
    similarityMargin?: number;
  },
): Promise<KnowledgeSelection> {
  const { db } = deps;
  const overview = await loadOverview(db, input.userId);

  if (fitsWhole(overview, input.smartSearchFromTokens)) {
    const { data, error } = await db
      .from("knowledge_base")
      .select("id, kind, title, content, metadata")
      .eq("user_id", input.userId)
      .in("kind", SEARCHED_KINDS)
      .order("created_at");
    if (error) fail("Loading the knowledge base", error);
    const items = rowsToItems(data ?? []);
    return {
      mode: "full",
      items,
      summary: null,
      search: null,
      ids: [],
      chars: totalChars(items),
    };
  }

  // 1. Policies that fit in the core budget, sent every time.
  const { data: policies, error: policyError } = await db
    .from("knowledge_base")
    .select("id, chars, metadata")
    .eq("user_id", input.userId)
    .eq("kind", "policy")
    .limit(1000);
  if (policyError) fail("Loading policies", policyError);
  const coreIds = chooseCorePolicies(
    policies ?? [],
    input.coreBudgetChars ?? CORE_BUDGET_CHARS,
  );
  let core: Row[] = [];
  if (coreIds.length > 0) {
    const { data, error } = await db
      .from("knowledge_base")
      .select("id, kind, title, content, metadata")
      .in("id", coreIds);
    if (error) fail("Loading policies", error);
    core = data ?? [];
  }

  // 2. The best matches for the message, by meaning and by words.
  const query = searchText(
    input.message,
    input.history,
    input.postCaption ?? null,
  );
  let embedding: number[] | null = null;
  if (deps.embedQuery) {
    try {
      embedding = await deps.embedQuery(query);
    } catch (error) {
      console.warn(
        "[knowledge] couldn't embed the message; searching by keywords only",
        error instanceof Error ? error.message : error,
      );
    }
  }
  const keywords = keywordsOf(query);
  const { data: matches, error: matchError } = await db.rpc("match_knowledge", {
    p_user_id: input.userId,
    p_kinds: SEARCHED_KINDS,
    p_keywords: keywords,
    p_embedding: embedding,
    p_exclude: coreIds,
    p_count: SEARCH_MAX_ITEMS * 2,
  });
  if (matchError) fail("Searching the knowledge base", matchError);
  const kept = applyCutoff(matches ?? [], {
    minSimilarity: input.minSimilarity ?? SEARCH_MIN_SIMILARITY,
    margin: input.similarityMargin ?? SEARCH_SIMILARITY_MARGIN,
    codes: codesIn(keywords),
  });
  const picked = pickWithinBudget(
    closestFirst(fuseRankings(kept)),
    SEARCH_BUDGET_CHARS,
    SEARCH_MAX_ITEMS,
  );

  const items = [...rowsToItems(core), ...picked.map(toItem)];
  return {
    mode: "search",
    items,
    summary: catalogueSummary(overview),
    search: embedding ? "hybrid" : "keywords",
    ids: [...core.map((r) => r.id), ...picked.map((m) => m.id)],
    chars: totalChars(items),
  };
}
