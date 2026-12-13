/** Statement files the API can read. The server checks the file's own bytes again. */
export const STATEMENT_ACCEPT = [
  ".pdf",
  ".xlsx",
  ".xlsm",
  ".docx",
  ".csv",
  ".txt",
  ".json",
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/csv",
  "text/plain",
  "application/json",
].join(",");

export const STATEMENT_FORMATS = ["PDF", "Excel", "Word", "CSV"] as const;

const EXTENSIONS = /\.(pdf|xlsx|xlsm|docx|csv|txt|json)$/i;

export function isStatementFile(file: File): boolean {
  return EXTENSIONS.test(file.name);
}

/** "march-statement.xlsx" -> "march-statement" */
export function stripStatementExtension(name: string): string {
  return name.replace(EXTENSIONS, "");
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
