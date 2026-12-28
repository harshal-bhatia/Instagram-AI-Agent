export {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  MAX_UPLOAD_MB,
} from "@/lib/knowledge-uploads";

export const MAX_SPREADSHEET_ROWS = 2000;

export const MAX_DOCUMENT_CHARS = 400_000;

export const MAX_KNOWLEDGE_ITEMS = 5000;

export const FULL_CONTEXT_MAX_ITEMS = 1000;

export const CORE_BUDGET_CHARS = 16_000;

export const SEARCH_BUDGET_CHARS = 12_000;

export const SEARCH_MAX_ITEMS = 12;

export const SEARCH_MIN_SIMILARITY = 0.62;

export const SEARCH_SIMILARITY_MARGIN = 0.05;

export function estimateTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

export function itemChars(item: {
  title: string;
  content: string;
  price?: string | null;
}): number {
  return item.title.length + item.content.length + (item.price?.length ?? 0);
}
