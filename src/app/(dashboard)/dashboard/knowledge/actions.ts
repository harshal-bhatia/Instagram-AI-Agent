"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { actionFailed } from "@/lib/action-failed";
import { type CurrentUser, getCurrentUser } from "@/lib/auth/dal";
import type { FormState } from "@/lib/form-state";
import { inngest, knowledgeChangedEvent } from "@/lib/inngest/client";
import {
  KNOWLEDGE_UPLOADS_BUCKET,
  isOwnUploadPath,
} from "@/lib/knowledge-uploads";
import { createClient } from "@/lib/supabase/server";
import { REPLY_LANGUAGES } from "@/server/ai/prompt";
import {
  ImportError,
  parseKnowledgeFile,
  type ImportedItem,
} from "@/server/knowledge/import";
import {
  MAX_KNOWLEDGE_ITEMS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  MAX_UPLOAD_MB,
} from "@/server/knowledge/limits";

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "Check the form and try again.";
}

const brandSchema = z.object({
  name: z.string().trim().min(1, "Enter your brand name.").max(100),
  about: z.string().trim().max(2000),
});

export async function saveBrandProfile(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  const parsed = brandSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const supabase = await createClient();
  const { data: existing, error: findError } = await supabase
    .from("knowledge_base")
    .select("id")
    .eq("user_id", user.id)
    .eq("kind", "brand_profile")
    .limit(1)
    .maybeSingle();
  if (findError) return actionFailed(user, "Loading the brand", findError);

  const values = { title: parsed.data.name, content: parsed.data.about };
  const { error } = existing
    ? await supabase.from("knowledge_base").update(values).eq("id", existing.id)
    : await supabase
        .from("knowledge_base")
        .insert({ ...values, user_id: user.id, kind: "brand_profile" });
  if (error) return actionFailed(user, "Saving the brand", error);

  refresh();
  return { ok: true, message: "Saved." };
}

const TONES = ["friendly", "professional", "playful", "concise"] as const;

const styleSchema = z.object({
  tone: z.enum(TONES),
  replyLanguage: z.enum(REPLY_LANGUAGES),
  blockedWords: z.string().max(2000),
});

export async function saveReplyStyle(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  const parsed = styleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const blockedWords = [
    ...new Set(
      parsed.data.blockedWords
        .split(/[,\n]/)
        .map((word) => word.trim())
        .filter(Boolean),
    ),
  ];

  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .update({
      tone: parsed.data.tone,
      reply_language: parsed.data.replyLanguage,
      blocked_words: blockedWords,
    })
    .eq("user_id", user.id);
  if (error) return actionFailed(user, "Saving the reply style", error);

  refresh();
  return { ok: true, message: "Saved." };
}

const itemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("product"),
    title: z.string().trim().min(1, "Enter the product name.").max(200),
    price: z.string().trim().max(50),
    content: z.string().trim().max(2000),
  }),
  z.object({
    kind: z.literal("faq"),
    title: z.string().trim().min(1, "Enter the question.").max(300),
    content: z.string().trim().min(1, "Enter the answer.").max(2000),
  }),
  z.object({
    kind: z.literal("policy"),
    title: z.string().trim().min(1, "Enter a title.").max(200),
    content: z.string().trim().min(1, "Enter the policy details.").max(4000),
  }),
]);

export async function addKnowledgeItem(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  const parsed = itemSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const item = parsed.data;
  const supabase = await createClient();
  const used = await countItems(supabase, user);
  if ("error" in used) return used;
  if (used.count + 1 > MAX_KNOWLEDGE_ITEMS) return tooMany(used.count);

  const { error } = await supabase.from("knowledge_base").insert({
    user_id: user.id,
    kind: item.kind,
    title: item.title,
    content: item.content,
    metadata:
      item.kind === "product" && item.price ? { price: item.price } : {},
  });
  if (error) return actionFailed(user, "Adding an entry", error);

  await requestIndexing(user.id);
  refresh();
  return { ok: true, message: "Added." };
}

export async function deleteKnowledgeItem(formData: FormData) {
  const user = await getCurrentUser();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return;

  const supabase = await createClient();
  await supabase
    .from("knowledge_base")
    .delete()
    .eq("id", id.data)
    .eq("user_id", user.id);
  refresh();
}

async function requestIndexing(userId: string) {
  try {
    await inngest.send(knowledgeChangedEvent(userId));
  } catch (error) {
    console.warn(
      "[knowledge] couldn't queue indexing; the safety net will retry",
      error instanceof Error ? error.message : error,
    );
  }
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function countItems(
  supabase: Supabase,
  user: CurrentUser,
  except?: { kind: ImportedItem["kind"]; source: string },
): Promise<{ count: number } | { error: string }> {
  const total = await supabase
    .from("knowledge_base")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);
  if (total.error) return actionFailed(user, "Counting entries", total.error);
  if (!except) return { count: total.count ?? 0 };

  const replaced = await supabase
    .from("knowledge_base")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("kind", except.kind)
    .eq("metadata->>source", except.source);
  if (replaced.error) {
    return actionFailed(user, "Counting entries", replaced.error);
  }
  return { count: (total.count ?? 0) - (replaced.count ?? 0) };
}

function tooMany(used: number): FormState {
  return {
    error: `That would take the knowledge base past ${MAX_KNOWLEDGE_ITEMS.toLocaleString("en-IN")} entries (it has ${used.toLocaleString("en-IN")}). Remove something you don't need first.`,
  };
}

const importKindSchema = z.enum(["product", "faq", "policy"]);

export type ImportResult = { file: string; ok: boolean; message: string };
export type ImportState = { error?: string; results?: ImportResult[] };

const uploadsSchema = z.object({
  kind: importKindSchema,
  files: z
    .array(
      z.object({
        path: z.string().min(1).max(200),
        name: z.string().trim().min(1).max(200),
      }),
    )
    .min(1, "Choose a file first.")
    .max(
      MAX_UPLOAD_FILES,
      `Upload at most ${MAX_UPLOAD_FILES} files at a time.`,
    ),
});

export async function importKnowledgeUploads(
  input: z.input<typeof uploadsSchema>,
): Promise<ImportState> {
  const user = await getCurrentUser();
  const parsed = uploadsSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Unknown upload." };
  }
  const { kind, files } = parsed.data;
  if (files.some((file) => !isOwnUploadPath(user.id, file.path))) {
    return { error: "Unknown upload." };
  }

  const supabase = await createClient();
  const storage = supabase.storage.from(KNOWLEDGE_UPLOADS_BUCKET);
  const results: ImportResult[] = [];
  let added = 0;

  try {
    for (const file of files) {
      const result = await importOne(supabase, storage, user, kind, file);
      if ("error" in result) return { error: result.error };
      results.push(result);
      if (result.ok) added++;
    }
  } finally {
    // Only the text is kept, so the files go whatever happened.
    const { error } = await storage.remove(files.map((file) => file.path));
    if (error)
      console.warn("[knowledge] couldn't delete uploads", error.message);
  }

  if (added > 0) await requestIndexing(user.id);
  refresh();
  return { results };
}

async function importOne(
  supabase: Supabase,
  storage: ReturnType<Supabase["storage"]["from"]>,
  user: CurrentUser,
  kind: ImportedItem["kind"],
  file: { path: string; name: string },
): Promise<ImportResult | { error: string }> {
  const failed = (message: string) => ({
    file: file.name,
    ok: false,
    message,
  });

  const { data: blob, error: downloadError } = await storage.download(
    file.path,
  );
  if (downloadError || !blob) {
    console.error("[knowledge] download failed", file.path, downloadError);
    return failed("The upload didn't arrive. Try again.");
  }
  if (blob.size > MAX_UPLOAD_BYTES) {
    return failed(`The file is larger than ${MAX_UPLOAD_MB} MB.`);
  }

  let items: ImportedItem[];
  try {
    items = await parseKnowledgeFile({
      kind,
      fileName: file.name,
      bytes: new Uint8Array(await blob.arrayBuffer()),
    });
  } catch (error) {
    if (!(error instanceof ImportError)) {
      console.error("[knowledge] import failed", file.name, error);
    }
    return failed(
      error instanceof ImportError
        ? error.message
        : "Couldn't be read. Check the file and try again.",
    );
  }

  const used = await countItems(supabase, user, { kind, source: file.name });
  if ("error" in used) return used;
  if (used.count + items.length > MAX_KNOWLEDGE_ITEMS) {
    return failed(tooMany(used.count).error ?? "Too many entries.");
  }

  const { data: old, error: oldError } = await supabase
    .from("knowledge_base")
    .select("id")
    .eq("user_id", user.id)
    .eq("kind", kind)
    .eq("metadata->>source", file.name)
    .limit(MAX_KNOWLEDGE_ITEMS);
  if (oldError) return actionFailed(user, "Finding the old upload", oldError);

  const { error: insertError } = await supabase.from("knowledge_base").insert(
    items.map((item) => ({
      user_id: user.id,
      kind: item.kind,
      title: item.title,
      content: item.content,
      metadata: {
        source: file.name,
        ...(item.price ? { price: item.price } : {}),
        ...(item.document ? { document: true } : {}),
        ...(item.chunk ? { chunk: item.chunk } : {}),
      },
    })),
  );
  if (insertError) return actionFailed(user, "Saving the file", insertError);

  const oldIds = (old ?? []).map((row) => row.id);
  for (let i = 0; i < oldIds.length; i += 200) {
    const { error: deleteError } = await supabase
      .from("knowledge_base")
      .delete()
      .in("id", oldIds.slice(i, i + 200));
    if (deleteError) {
      return actionFailed(user, "Replacing the old upload", deleteError);
    }
  }

  const [one, many] = {
    product: ["product", "products"],
    faq: ["question", "questions"],
    policy: ["policy", "policies"],
  }[kind];
  const what = items[0]?.document
    ? "Added"
    : `${items.length.toLocaleString("en-IN")} ${items.length === 1 ? one : many} added`;
  return {
    file: file.name,
    ok: true,
    message: `${what}${oldIds.length > 0 ? ", replacing the earlier upload" : ""}.`,
  };
}

export async function deleteKnowledgeSource(formData: FormData) {
  const user = await getCurrentUser();
  const kind = importKindSchema.safeParse(formData.get("kind"));
  const source = z.string().min(1).safeParse(formData.get("source"));
  if (!kind.success || !source.success) return;

  const supabase = await createClient();
  await supabase
    .from("knowledge_base")
    .delete()
    .eq("user_id", user.id)
    .eq("kind", kind.data)
    .eq("metadata->>source", source.data);
  refresh();
}
