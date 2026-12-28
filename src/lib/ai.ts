import "server-only";

import { createGoogle } from "@ai-sdk/google";

import { serverEnv } from "./server-env";

export function draftingProviderOptions() {
  const level = serverEnv.GEMINI_THINKING_LEVEL;
  return level === "default"
    ? undefined
    : { google: { thinkingConfig: { thinkingLevel: level } } };
}

export function getDraftingModel() {
  const apiKey = serverEnv.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return null;
  return createGoogle({ apiKey, baseURL: serverEnv.GEMINI_BASE_URL })(
    serverEnv.GEMINI_MODEL,
  );
}

export function getEmbeddingModel() {
  const apiKey = serverEnv.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) return null;
  return createGoogle({
    apiKey,
    baseURL: serverEnv.GEMINI_BASE_URL,
  }).embedding(serverEnv.GEMINI_EMBEDDING_MODEL);
}
