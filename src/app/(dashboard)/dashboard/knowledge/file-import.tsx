"use client";

import { CircleAlert, CircleCheck, LoaderCircle, Upload } from "lucide-react";
import { useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import {
  KNOWLEDGE_UPLOADS_BUCKET,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  MAX_UPLOAD_MB,
  uploadPath,
} from "@/lib/knowledge-uploads";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

import { importKnowledgeUploads, type ImportResult } from "./actions";

export function FileImport({
  userId,
  kind,
  accept,
  title,
  hint,
  templateHref,
}: {
  userId: string;
  kind: "product" | "faq" | "policy";
  accept: string;
  title: string;
  hint: string;
  templateHref?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [phase, setPhase] = useState<"uploading" | "reading">("uploading");
  const [busy, setBusy] = useState<string[]>([]);
  const [results, setResults] = useState<ImportResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const extensions = accept.split(",").map((ext) => ext.replace(".", ""));

  function upload(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (inputRef.current) inputRef.current.value = "";
    if (files.length === 0) return;

    setResults([]);
    if (files.length > MAX_UPLOAD_FILES) {
      setError(`Upload at most ${MAX_UPLOAD_FILES} files at a time.`);
      return;
    }
    // Problems we can spot without uploading.
    const early: ImportResult[] = [];
    const ready: { file: File; extension: string }[] = [];
    for (const file of files) {
      const extension = file.name.toLowerCase().split(".").pop() ?? "";
      if (!extensions.includes(extension)) {
        early.push({
          file: file.name,
          ok: false,
          message: `Use one of these file types: ${accept.replaceAll(",", ", ")}.`,
        });
      } else if (file.size > MAX_UPLOAD_BYTES) {
        early.push({
          file: file.name,
          ok: false,
          message: `The file is larger than ${MAX_UPLOAD_MB} MB.`,
        });
      } else if (file.size === 0) {
        early.push({
          file: file.name,
          ok: false,
          message: "The file is empty.",
        });
      } else {
        ready.push({ file, extension });
      }
    }
    setError(null);
    if (ready.length === 0) {
      setResults(early);
      return;
    }
    setBusy(ready.map(({ file }) => file.name));
    setPhase("uploading");

    startTransition(async () => {
      const storage = createClient().storage.from(KNOWLEDGE_UPLOADS_BUCKET);
      const uploaded = await Promise.all(
        ready.map(async ({ file, extension }) => {
          const path = uploadPath(userId, extension);
          const { error: uploadError } = await storage.upload(path, file, {
            contentType: file.type || "application/octet-stream",
          });
          return { file, path, error: uploadError?.message ?? null };
        }),
      );

      const failedUploads: ImportResult[] = uploaded
        .filter((u) => u.error)
        .map((u) => ({
          file: u.file.name,
          ok: false,
          message: uploadErrorMessage(u.error!),
        }));
      const toImport = uploaded.filter((u) => !u.error);

      let imported: ImportResult[] = [];
      if (toImport.length > 0) {
        setPhase("reading");
        try {
          const state = await importKnowledgeUploads({
            kind,
            files: toImport.map((u) => ({ path: u.path, name: u.file.name })),
          });
          if (state.error) setError(state.error);
          imported = state.results ?? [];
        } catch {
          setError("Something went wrong while reading the files. Try again.");
        }
      }
      setResults([...early, ...failedUploads, ...imported]);
      setBusy([]);
    });
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!pending) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!pending) upload(e.dataTransfer.files);
      }}
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-dashed border-input bg-muted/40 p-4 transition-colors",
        dragging && "border-primary bg-primary/5",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => upload(e.target.files)}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-1 items-start gap-3">
          <Upload className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
          <div className="flex flex-col gap-0.5">
            <p className="text-sm font-medium">{title}</p>
            <p className="text-xs text-muted-foreground">
              {hint}{" "}
              {templateHref && (
                <a
                  href={templateHref}
                  download
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  Download a template
                </a>
              )}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={pending}
          onClick={() => inputRef.current?.click()}
        >
          {pending ? (
            <LoaderCircle className="animate-spin" aria-hidden />
          ) : (
            <Upload aria-hidden />
          )}
          {pending ? "Uploading…" : "Choose files"}
        </Button>
      </div>

      <div role="status" className="flex flex-col gap-1.5 empty:hidden">
        {pending &&
          busy.map((name) => (
            <FileLine key={name} name={name} tone="busy">
              {phase === "uploading" ? "Uploading…" : "Reading the file…"}
            </FileLine>
          ))}
        {error && (
          <p className="flex items-center gap-2 text-sm text-destructive">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}
        {!pending &&
          results.map((result, i) => (
            <FileLine
              key={`${result.file}-${i}`}
              name={result.file}
              tone={result.ok ? "ok" : "error"}
            >
              {result.message}
            </FileLine>
          ))}
      </div>
    </div>
  );
}

function uploadErrorMessage(message: string) {
  console.error("[knowledge] upload failed:", message);
  if (/exceeded the maximum allowed size|payload too large/i.test(message)) {
    return `The file is larger than ${MAX_UPLOAD_MB} MB.`;
  }
  if (/row-level security|unauthorized|jwt/i.test(message)) {
    return "Please log out and back in, then try again.";
  }
  return "This file couldn't be uploaded. Please try again in a few minutes.";
}

function FileLine({
  name,
  tone,
  children,
}: {
  name: string;
  tone: "busy" | "ok" | "error";
  children: React.ReactNode;
}) {
  const Icon =
    tone === "busy" ? LoaderCircle : tone === "ok" ? CircleCheck : CircleAlert;
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-md px-2.5 py-1.5 text-sm",
        tone === "error" ? "bg-destructive/5" : "bg-muted/60",
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          tone === "busy" && "animate-spin text-muted-foreground",
          tone === "ok" && "text-success",
          tone === "error" && "text-destructive",
        )}
        aria-hidden
      />
      <span>
        <span className="font-medium">{name}</span>
        <span
          className={
            tone === "error" ? "text-destructive" : "text-muted-foreground"
          }
        >
          {": "}
          {children}
        </span>
      </span>
    </p>
  );
}
