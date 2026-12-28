import { FileSpreadsheet, FileText, Trash2 } from "lucide-react";

import { AdminOnly } from "@/components/admin/admin-only";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { joinChunks } from "@/server/knowledge/chunk";
import { knowledgeMeta } from "@/server/knowledge/metadata";

import { deleteKnowledgeSource } from "./actions";
import { charsOf, type Item } from "./items";
import { formatTokens } from "./size-panel";

const NOUNS = {
  product: ["product", "products"],
  faq: ["question", "questions"],
  policy: ["policy", "policies"],
} as const;

const PREVIEW_ROWS = 10;

export function UploadedFiles({
  kind,
  items,
}: {
  kind: "product" | "faq" | "policy";
  items: Item[];
}) {
  const files = new Map<string, Item[]>();
  for (const item of items) {
    const { source } = knowledgeMeta(item.metadata);
    if (source) files.set(source, [...(files.get(source) ?? []), item]);
  }
  if (files.size === 0) return null;
  const [one, many] = NOUNS[kind];

  return (
    <ul className="flex flex-col gap-2">
      {[...files].map(([source, rows]) => {
        const document = knowledgeMeta(rows[0]!.metadata).document;
        const Icon = document ? FileText : FileSpreadsheet;
        return (
          <li key={source} className="rounded-lg border bg-card">
            <div className="flex items-center gap-2 px-3.5 py-2 text-sm">
              <Icon
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <span className="min-w-0 truncate font-medium">{source}</span>
              <span className="text-xs whitespace-nowrap text-muted-foreground">
                {document
                  ? "Document"
                  : `${rows.length.toLocaleString("en-IN")} ${rows.length === 1 ? one : many}`}
                <AdminOnly>
                  {" · "}
                  {document && `${rows.length} sections · `}
                  {formatTokens(
                    rows.reduce((sum, row) => sum + charsOf(row), 0),
                  )}{" "}
                  tokens
                </AdminOnly>
              </span>
              <ConfirmButton
                action={deleteKnowledgeSource}
                fields={{ kind, source }}
                title={`Remove ${source}?`}
                description="The AI will stop using everything this file added. You can upload it again later."
                confirmLabel="Remove file"
                variant="ghost"
                size="sm"
                className="ml-auto"
                aria-label={`Remove ${source}`}
              >
                <Trash2 aria-hidden />
                Remove
              </ConfirmButton>
            </div>
            <details className="border-t">
              <summary className="cursor-pointer px-3 py-1.5 text-xs text-muted-foreground select-none hover:text-foreground">
                Preview
              </summary>
              {document ? (
                <p className="max-h-60 overflow-y-auto px-3 pb-3 text-sm whitespace-pre-line text-muted-foreground">
                  {documentPreview(rows)}
                </p>
              ) : (
                <div className="flex flex-col gap-2 px-3 pb-3">
                  <table className="w-full table-fixed text-left text-sm">
                    <tbody className="divide-y">
                      {rows.slice(0, PREVIEW_ROWS).map((row) => {
                        const { price } = knowledgeMeta(row.metadata);
                        return (
                          <tr key={row.id} className="align-top">
                            <td className="w-2/5 py-1.5 pr-3 font-medium">
                              {row.title}
                              {price && (
                                <span className="ml-1.5 font-normal text-muted-foreground">
                                  {price}
                                </span>
                              )}
                            </td>
                            <td className="truncate py-1.5 text-muted-foreground">
                              {row.content}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className="text-xs text-muted-foreground">
                    {rows.length > PREVIEW_ROWS &&
                      `Showing ${PREVIEW_ROWS} of ${rows.length.toLocaleString("en-IN")}. `}
                    To change anything, edit the file and upload it again with
                    the same name: it replaces this one.
                  </p>
                </div>
              )}
            </details>
          </li>
        );
      })}
    </ul>
  );
}

const PREVIEW_CHARS = 6000;

function documentPreview(rows: Item[]) {
  const sections = rows
    .map((row) => ({ row, chunk: knowledgeMeta(row.metadata).chunk }))
    .sort((a, b) => (a.chunk?.index ?? 0) - (b.chunk?.index ?? 0));
  const text = joinChunks(
    sections.map(({ row, chunk }) => ({
      content: row.content,
      overlap: chunk?.overlap ?? 0,
    })),
  );
  return text.length > PREVIEW_CHARS
    ? `${text.slice(0, PREVIEW_CHARS)}…\n\n(Preview cut short; the AI can use the whole document.)`
    : text;
}
