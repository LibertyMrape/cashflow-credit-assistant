"use client";

import { FileSpreadsheet, FileText, FileType, UploadCloud, X } from "lucide-react";
import { useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { fileSize, isStatementFile, STATEMENT_ACCEPT, STATEMENT_FORMATS } from "@/lib/statement";
import { cn } from "@/lib/utils";

const MAX_BYTES = 10 * 1024 * 1024;

function FileIcon({ name }: { name: string | null }) {
  if (!name) return <UploadCloud className="size-5" />;
  if (/\.(xlsx|xlsm|csv)$/i.test(name)) return <FileSpreadsheet className="size-5" />;
  if (/\.pdf$/i.test(name)) return <FileType className="size-5" />;
  return <FileText className="size-5" />;
}

export function StatementDropzone({
  id,
  file,
  onChange,
  describedBy,
}: {
  id: string;
  file: File | null;
  onChange: (file: File | null) => void;
  describedBy?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const problemId = useId();

  function take(f: File | null | undefined) {
    if (!f) return;
    if (!isStatementFile(f)) {
      setProblem(`${f.name} isn't a PDF, Excel, Word or CSV file.`);
      return;
    }
    if (f.size > MAX_BYTES) {
      setProblem(`${f.name} is ${fileSize(f.size)}. The limit is 10 MB.`);
      return;
    }
    setProblem(null);
    onChange(f);
  }

  function clear() {
    onChange(null);
    if (inputRef.current) inputRef.current.value = "";
    inputRef.current?.focus();
  }

  return (
    <div className="grid gap-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          take(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "relative flex items-center gap-4 rounded-lg border border-dashed bg-muted/30 px-4 py-5 transition-colors",
          "focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50",
          dragging && "border-primary bg-brand-soft/60",
          file && "border-solid bg-card",
          problem && "border-destructive/60",
        )}
      >
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-md border bg-background",
            file ? "text-primary" : "text-muted-foreground",
          )}
          aria-hidden
        >
          <FileIcon name={file?.name ?? null} />
        </span>
        <div className="min-w-0 flex-1">
          {file ? (
            <>
              <p className="truncate text-sm font-medium">{file.name}</p>
              <p className="text-xs text-muted-foreground">{fileSize(file.size)} · ready to assess</p>
            </>
          ) : (
            <>
              <p className="text-sm font-medium">
                Drop a statement here, or{" "}
                <label htmlFor={id} className="cursor-pointer text-primary underline-offset-4 hover:underline">
                  browse
                </label>
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Accepted formats">
                {STATEMENT_FORMATS.map((f) => (
                  <span key={f} className="rounded border bg-background px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {f}
                  </span>
                ))}
                <span className="px-0.5 py-0.5 text-[11px] text-muted-foreground">up to 10 MB</span>
              </div>
            </>
          )}
        </div>
        {file ? (
          <Button type="button" variant="ghost" size="icon" onClick={clear} aria-label={`Remove ${file.name}`}>
            <X aria-hidden />
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
            Choose file
          </Button>
        )}
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={STATEMENT_ACCEPT}
          className="sr-only"
          aria-describedby={[describedBy, problem ? problemId : null].filter(Boolean).join(" ") || undefined}
          onChange={(e) => take(e.target.files?.[0])}
        />
      </div>
      {problem && (
        <p id={problemId} role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}
