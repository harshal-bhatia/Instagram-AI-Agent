import { Sparkles } from "lucide-react";

import { AdminOnly } from "@/components/admin/admin-only";
import { Badge } from "@/components/ui/badge";
import { serverEnv } from "@/lib/server-env";
import {
  CORE_BUDGET_CHARS,
  estimateTokens,
  SEARCH_BUDGET_CHARS,
} from "@/server/knowledge/limits";
import { chooseCorePolicies, fitsWhole } from "@/server/knowledge/retrieval";

import { charsOf, type Item } from "./items";

export const formatTokens = (chars: number) =>
  estimateTokens(chars).toLocaleString("en-IN");

export function SizePanel({
  items,
  migrated,
}: {
  items: Item[];
  migrated: boolean;
}) {
  const total = (list: Item[]) => list.reduce((sum, i) => sum + charsOf(i), 0);
  const searchable = items.filter((item) => item.kind !== "brand_profile");
  const policies = items
    .filter((item) => item.kind === "policy")
    .map((item) => ({
      id: item.id,
      chars: charsOf(item),
      metadata: item.metadata,
    }));
  const coreIds = new Set(chooseCorePolicies(policies, CORE_BUDGET_CHARS));
  const coreChars = policies
    .filter((p) => coreIds.has(p.id))
    .reduce((sum, p) => sum + p.chars, 0);
  const profileChars = total(items.filter((i) => i.kind === "brand_profile"));

  return (
    <AdminOnly>
      <SizeMeter
        chars={total(items)}
        entries={items.length}
        smartSearchFromTokens={serverEnv.SMART_SEARCH_FROM_TOKENS}
        perReplyChars={coreChars + SEARCH_BUDGET_CHARS + profileChars}
        index={{
          migrated,
          hasKey: Boolean(serverEnv.GOOGLE_GENERATIVE_AI_API_KEY),
          searchable: searchable.length,
          ready: searchable.filter(
            (item) => item.embedding_model === serverEnv.GEMINI_EMBEDDING_MODEL,
          ).length,
        }}
      />
    </AdminOnly>
  );
}

function SizeMeter({
  chars,
  entries,
  smartSearchFromTokens,
  perReplyChars,
  index,
}: {
  chars: number;
  entries: number;
  smartSearchFromTokens: number;
  perReplyChars: number;
  index: {
    migrated: boolean;
    hasKey: boolean;
    searchable: number;
    ready: number;
  };
}) {
  const whole = fitsWhole(
    {
      items: entries,
      chars,
      searchable: 0,
      embedded: 0,
      counts: {},
      priceMin: null,
      priceMax: null,
      cheapest: [],
    },
    smartSearchFromTokens,
  );
  const smart = !whole && index.migrated;
  const limitChars = smartSearchFromTokens * 4;
  const percent =
    limitChars === 0
      ? 100
      : Math.min(100, Math.round((chars / limitChars) * 100));
  const waiting = index.searchable - index.ready;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-dashed border-input p-4 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">Knowledge size</span>
        <Badge variant="accent">Admin</Badge>
        <span className="ml-auto text-muted-foreground">
          about {formatTokens(chars)} tokens · {entries.toLocaleString("en-IN")}{" "}
          entries
        </span>
      </div>

      {smart ? (
        <p className="flex items-start gap-2 rounded-lg bg-primary/5 px-3 py-2">
          <Sparkles
            className="mt-0.5 size-4 shrink-0 text-primary"
            aria-hidden
          />
          <span>
            <span className="font-medium">Smart search is on.</span> Each reply
            reads up to about {formatTokens(perReplyChars)} tokens instead of{" "}
            {formatTokens(chars)}: your brand, short policies, a catalogue
            overview, and the entries that best match the customer&apos;s
            message.
          </span>
        </p>
      ) : (
        <>
          <div
            className="h-2 overflow-hidden rounded-full bg-muted"
            role="meter"
            aria-label="Knowledge size, up to the point where smart search starts"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            The AI reads all of this with every message, so nothing can be
            missed.{" "}
            {index.migrated
              ? `Past about ${smartSearchFromTokens.toLocaleString("en-IN")} tokens (the SMART_SEARCH_FROM_TOKENS setting) it switches to smart search on its own, reading only what matches each message.`
              : "Run the smart knowledge migration in Supabase to switch on smart search for a larger knowledge base."}
          </p>
        </>
      )}

      {index.migrated && index.searchable > 0 && (
        <p className="text-xs text-muted-foreground">
          {!index.hasKey
            ? "Search index: waiting for a Gemini API key. Until then, smart search matches by words only."
            : waiting === 0
              ? `Search index: all ${index.searchable.toLocaleString("en-IN")} entries ready.`
              : `Search index: ${index.ready.toLocaleString("en-IN")} of ${index.searchable.toLocaleString("en-IN")} entries ready. The rest are indexed in the background within a few minutes; until then they're matched by words.`}
        </p>
      )}
    </div>
  );
}
