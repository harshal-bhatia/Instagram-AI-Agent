import { generateText, Output, streamText, type LanguageModel } from "ai";

import {
  buildSystemPrompt,
  buildUserPrompt,
  type DraftContext,
} from "./prompt";
import { draftOutputSchema, type DraftOutput } from "./schema";

type ProviderOptions = Parameters<typeof generateText>[0]["providerOptions"];

function draftRequest(
  model: LanguageModel,
  context: DraftContext,
  providerOptions?: ProviderOptions,
) {
  return {
    model,
    providerOptions,
    system: buildSystemPrompt(context),
    prompt: buildUserPrompt(context),
    output: Output.object({ schema: draftOutputSchema }),
    temperature: 0.4,
    maxRetries: 0,
  };
}

export async function generateDraft(
  model: LanguageModel,
  context: DraftContext,
  providerOptions?: ProviderOptions,
): Promise<DraftOutput> {
  const { output } = await generateText(
    draftRequest(model, context, providerOptions),
  );
  return output;
}

export async function streamDraft(
  model: LanguageModel,
  context: DraftContext,
  {
    providerOptions,
    onReply,
  }: {
    providerOptions?: ProviderOptions;
    onReply?: (replySoFar: string) => void;
  } = {},
): Promise<DraftOutput> {
  let failure: unknown;
  const result = streamText({
    ...draftRequest(model, context, providerOptions),
    onError: ({ error }) => {
      failure ??= error;
    },
  });

  let replySoFar = "";
  try {
    for await (const partial of result.partialOutputStream) {
      const reply = partial.reply;
      if (typeof reply === "string" && reply !== replySoFar) {
        replySoFar = reply;
        onReply?.(reply);
      }
    }
    const output = await result.output;
    if (failure) throw failure;
    return output;
  } catch (error) {
    throw failure ?? error;
  }
}

export function isDailyQuotaError(error: {
  message: string;
  responseBody?: string;
}): boolean {
  return /per ?day/i.test(`${error.responseBody ?? ""} ${error.message}`);
}
