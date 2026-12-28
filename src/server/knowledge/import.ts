import Papa from "papaparse";
import { readSheet } from "read-excel-file/node";
import { extractText, getDocumentProxy } from "unpdf";

import { chunkDocument, cleanText } from "./chunk";
import {
  MAX_DOCUMENT_CHARS,
  MAX_SPREADSHEET_ROWS,
  MAX_UPLOAD_BYTES,
} from "./limits";

export type ImportKind = "product" | "faq" | "policy";

export type ImportedItem = {
  kind: ImportKind;
  title: string;
  content: string;
  price: string | null;
  document: boolean;
  chunk?: {
    index: number;
    count: number;
    page: number;
    overlap: number;
    heading: string | null;
  };
};

export class ImportError extends Error {
  override name = "ImportError";
}

type FileType = "xlsx" | "csv" | "pdf" | "txt";

export const ACCEPTED_TYPES: Record<ImportKind, FileType[]> = {
  product: ["xlsx", "csv", "pdf"],
  faq: ["xlsx", "csv", "pdf"],
  policy: ["pdf", "txt", "xlsx", "csv"],
};

export function fileTypeOf(fileName: string): FileType | null {
  const ext = fileName.toLowerCase().split(".").pop();
  return ext === "xlsx" || ext === "csv" || ext === "pdf" || ext === "txt"
    ? ext
    : null;
}

export async function parseKnowledgeFile({
  kind,
  fileName,
  bytes,
}: {
  kind: ImportKind;
  fileName: string;
  bytes: Uint8Array;
}): Promise<ImportedItem[]> {
  const type = fileTypeOf(fileName);
  if (!type || !ACCEPTED_TYPES[kind].includes(type)) {
    const accepted = ACCEPTED_TYPES[kind].map((t) => `.${t}`).join(", ");
    throw new ImportError(`Use one of these file types: ${accepted}.`);
  }
  if (bytes.byteLength === 0) throw new ImportError("The file is empty.");
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new ImportError("The file is larger than 10 MB.");
  }

  switch (type) {
    case "xlsx":
      return rowsToItems(kind, await readXlsx(bytes));
    case "csv":
      return rowsToItems(kind, readCsv(bytes));
    case "pdf":
      return documentItems(kind, fileName, await readPdf(bytes));
    case "txt":
      return documentItems(kind, fileName, [new TextDecoder().decode(bytes)]);
  }
}

type Cell = string | number | boolean | Date | null;

async function readXlsx(bytes: Uint8Array): Promise<Cell[][]> {
  try {
    return await readSheet(bytes);
  } catch {
    throw new ImportError(
      "Couldn't read this spreadsheet. Save it as .xlsx or .csv and try again.",
    );
  }
}

function readCsv(bytes: Uint8Array): Cell[][] {
  const text = new TextDecoder().decode(bytes).replace(/^﻿/, "");
  const result = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
  if (result.errors.length > 0 && result.data.length === 0) {
    throw new ImportError("Couldn't read this CSV file.");
  }
  return result.data;
}

async function readPdf(bytes: Uint8Array): Promise<string[]> {
  let text: string[];
  try {
    // PDF.js takes ownership of the buffer, so give it a copy.
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    try {
      ({ text } = await extractText(pdf, { mergePages: false }));
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch {
    throw new ImportError(
      "Couldn't read this PDF. It may be damaged or password-protected.",
    );
  }
  return text;
}

function documentItems(
  kind: ImportKind,
  fileName: string,
  pages: string[],
): ImportedItem[] {
  const length = pages.reduce((sum, page) => sum + cleanText(page).length, 0);
  if (length === 0) {
    throw new ImportError(
      "No text found. If it's a scanned image, export a text PDF or type the details in instead.",
    );
  }
  if (length > MAX_DOCUMENT_CHARS) {
    throw new ImportError(
      `This file has ${length.toLocaleString("en-IN")} characters of text; the limit is ${MAX_DOCUMENT_CHARS.toLocaleString("en-IN")} (about 100 pages). Split it into smaller files.`,
    );
  }

  const chunks = chunkDocument(pages);
  return chunks.map((chunk, index) => ({
    kind,
    title:
      chunks.length === 1
        ? fileName
        : `${fileName} › ${chunk.heading ?? `part ${index + 1}`}`.slice(0, 300),
    content: chunk.content,
    price: null,
    document: true,
    chunk: {
      index,
      count: chunks.length,
      page: chunk.page,
      overlap: chunk.overlap,
      heading: chunk.heading,
    },
  }));
}

const COLUMNS: Record<
  ImportKind,
  { title: string[]; price?: string[]; content: string[]; label: string }
> = {
  product: {
    title: ["name", "product", "product name", "item", "item name", "title"],
    price: ["price", "mrp", "cost", "rate", "selling price", "price (inr)"],
    content: ["description", "details", "detail", "info", "about", "notes"],
    label: "Name, Price, Description",
  },
  faq: {
    title: ["question", "questions", "q", "faq"],
    content: ["answer", "answers", "a", "reply"],
    label: "Question, Answer",
  },
  policy: {
    title: ["title", "policy", "topic", "name"],
    content: ["details", "description", "content", "policy details", "text"],
    label: "Title, Details",
  },
};

function cellText(cell: Cell): string {
  if (cell === null) return "";
  if (cell instanceof Date) return cell.toISOString().slice(0, 10);
  if (typeof cell === "number") return cell.toLocaleString("en-IN");
  return String(cell).trim();
}

function rowsToItems(kind: ImportKind, rows: Cell[][]): ImportedItem[] {
  const filled = rows.filter((row) => row.some((cell) => cellText(cell)));
  const [header, ...body] = filled;
  const spec = COLUMNS[kind];
  if (!header) throw new ImportError("The spreadsheet is empty.");

  const headers = header.map((cell) => cellText(cell).toLowerCase());
  const find = (names: string[] | undefined) =>
    names ? headers.findIndex((h) => names.includes(h)) : -1;
  const titleCol = find(spec.title);
  const priceCol = find(spec.price);
  const contentCol = find(spec.content);

  if (titleCol === -1) {
    throw new ImportError(
      `The first row must be column headings: ${spec.label}. Download the template to see the layout.`,
    );
  }
  if (kind !== "product" && contentCol === -1) {
    throw new ImportError(
      `Missing a column for the ${kind === "faq" ? "answer" : "details"}. Expected headings: ${spec.label}.`,
    );
  }
  if (body.length === 0) {
    throw new ImportError("The spreadsheet has headings but no rows.");
  }
  if (body.length > MAX_SPREADSHEET_ROWS) {
    throw new ImportError(
      `The spreadsheet has ${body.length} rows; the limit is ${MAX_SPREADSHEET_ROWS}.`,
    );
  }

  const known = new Set([titleCol, priceCol, contentCol]);
  const extraCols = headers
    .map((name, index) => ({ name: cellText(header[index]), index }))
    .filter(({ name, index }) => name && !known.has(index));

  const items: ImportedItem[] = [];
  for (const row of body) {
    const title = cellText(row[titleCol] ?? null);
    if (!title) continue;
    const details = contentCol === -1 ? "" : cellText(row[contentCol] ?? null);
    const extras = extraCols
      .map(({ name, index }) => {
        const value = cellText(row[index] ?? null);
        return value ? `${name}: ${value}` : null;
      })
      .filter((part) => part !== null);
    const content = [details, ...extras]
      .filter(Boolean)
      .map((part) =>
        extras.length > 0 && !/[.!?]$/.test(part) ? `${part}.` : part,
      )
      .join(" ");
    if (kind !== "product" && !content) continue;

    items.push({
      kind,
      title: title.slice(0, 300),
      content: content.slice(0, 4000),
      price: priceCol === -1 ? null : cellText(row[priceCol] ?? null) || null,
      document: false,
    });
  }

  if (items.length === 0) {
    throw new ImportError("No usable rows found in the spreadsheet.");
  }
  return items;
}
