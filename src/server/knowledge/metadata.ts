import type { Json } from "@/db/types";

export type KnowledgeMeta = {
  source: string | null;
  price: string | null;
  document: boolean;
  chunk: {
    index: number;
    count: number;
    page: number;
    overlap: number;
    heading: string | null;
  } | null;
};

function record(value: Json | undefined): Record<string, Json | undefined> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, Json | undefined>)
    : {};
}

const int = (value: Json | undefined, fallback = 0) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : fallback;

export function knowledgeMeta(metadata: Json): KnowledgeMeta {
  const meta = record(metadata);
  const price = typeof meta.price === "string" ? meta.price.trim() : "";
  const chunk = record(meta.chunk);
  const hasChunk = typeof meta.chunk === "object" && meta.chunk !== null;
  return {
    source: typeof meta.source === "string" ? meta.source : null,
    price: price || null,
    document: meta.document === true,
    chunk: hasChunk
      ? {
          index: int(chunk.index),
          count: int(chunk.count, 1),
          page: int(chunk.page, 1),
          overlap: int(chunk.overlap),
          heading: typeof chunk.heading === "string" ? chunk.heading : null,
        }
      : null,
  };
}
