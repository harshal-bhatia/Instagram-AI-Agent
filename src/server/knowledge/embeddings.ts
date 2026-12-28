import { embed, embedMany, type EmbeddingModel } from "ai";

export const EMBEDDING_DIMENSIONS = 768;

export const EMBEDDING_BATCH_SIZE = 50;

function options(taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY") {
  return {
    google: { outputDimensionality: EMBEDDING_DIMENSIONS, taskType },
  };
}

export function embeddingText(item: {
  title: string;
  content: string;
  price?: string | null;
}): string {
  return [item.title, item.price ? `Price: ${item.price}` : null, item.content]
    .filter(Boolean)
    .join("\n");
}

export async function embedDocuments(
  model: EmbeddingModel,
  texts: string[],
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const { embeddings } = await embedMany({
    model,
    values: texts,
    providerOptions: options("RETRIEVAL_DOCUMENT"),
    // The background job retries with a pause that suits Gemini's limits.
    maxRetries: 0,
    maxParallelCalls: 1,
  });
  return embeddings;
}

export async function embedQuery(
  model: EmbeddingModel,
  text: string,
): Promise<number[]> {
  const { embedding } = await embed({
    model,
    value: text,
    providerOptions: options("RETRIEVAL_QUERY"),
    maxRetries: 1,
  });
  return embedding;
}
