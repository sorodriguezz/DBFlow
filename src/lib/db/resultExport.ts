import { engineInfo, type DbColumn, type DbKind, type DbStatementResult } from "../../types/database";
import { quoteIdent, quoteLiteral } from "./valueFilter";

/**
 * Turning a result set into something you can paste elsewhere.
 *
 * The one rule that shapes all of it: **NULL and the empty string must not collapse.** They are
 * different values in every engine here, and an export that writes both as `` is an export that
 * silently corrupts the data on the way back in. So CSV writes NULL as an unquoted empty field and
 * `""` as a quoted one; JSON writes `null` and `""`; SQL writes `NULL` and `''`.
 */

export type ExportFormat = "csv" | "tsv" | "json" | "sql" | "markdown";

/** RFC 4180: quote when the value holds a delimiter, a quote or a newline; double the quotes. */
function csvField(value: string | null, delimiter: string): string {
  // Unquoted empty is NULL; `""` is an empty string. That is the only way CSV can carry both.
  if (value === null) return "";
  if (value === "") return '""';
  if (
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes("\n") ||
    value.includes("\r")
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function toDelimited(
  columns: DbColumn[],
  rows: (string | null)[][],
  delimiter: string,
): string {
  const header = columns.map((column) => csvField(column.name, delimiter)).join(delimiter);
  const body = rows.map((row) => row.map((cell) => csvField(cell, delimiter)).join(delimiter));
  return [header, ...body].join("\n");
}

export function toJson(columns: DbColumn[], rows: (string | null)[][]): string {
  const objects = rows.map((row) =>
    Object.fromEntries(columns.map((column, index) => [column.name, row[index] ?? null])),
  );
  return JSON.stringify(objects, null, 2);
}

/** Bytes the driver already renders as the engine's own hex literal; quoted, they would be text. */
function bytesLiteral(value: string, type: string, kind: DbKind): string | null {
  if (kind === "sqlite") return /blob|binary/i.test(type) && /^x'[0-9a-f]*'$/i.test(value) ? value : null;
  if (engineInfo(kind).databaseIsSchema)
    return /blob|binary|^bit/i.test(type) && /^(?:0x[0-9a-f]+|x'[0-9a-f]*')$/i.test(value) ? value : null;
  if (kind === "sqlserver") return /binary|varbin|image|^timestamp$|rowversion/i.test(type) && /^0x[0-9a-f]*$/i.test(value) ? value : null;
  return null;
}

/**
 * `INSERT` statements for the rows shown, in the engine's own quoting.
 *
 * Values follow the same rules as the backend's `sqlgen::literal`, and for the same reason: this
 * text is going to be pasted into a console, and a value must not be able to end the literal it
 * sits in. `table` goes in as given, already quoted if it needs it.
 */
export function toInsertStatements(
  table: string,
  columns: DbColumn[],
  rows: (string | null)[][],
  kind: DbKind,
): string {
  const names = columns.map((column) => quoteIdent(column.name, kind)).join(", ");
  const literal = (cell: string | null, index: number) =>
    cell === null ? "NULL" : (bytesLiteral(cell, columns[index]?.type_name ?? "", kind) ?? quoteLiteral(cell, kind));
  return rows.map((row) => `INSERT INTO ${table} (${names}) VALUES (${row.map(literal).join(", ")});`).join("\n");
}

/** The table a statement read, as its author wrote it: quoted only when it could not stand bare. */
export function insertTarget(source: string | null, kind: DbKind): string {
  if (source && /^[a-z_][\w$]*$/i.test(source)) return source;
  return quoteIdent(source ?? "table", kind);
}

/** A GitHub-flavoured table — for pasting a result into a pull request or an issue. */
export function toMarkdown(columns: DbColumn[], rows: (string | null)[][]): string {
  const escape = (value: string | null) =>
    value === null ? "_NULL_" : value.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const header = `| ${columns.map((column) => escape(column.name)).join(" | ")} |`;
  const divider = `| ${columns.map(() => "---").join(" | ")} |`;
  const body = rows.map((row) => `| ${row.map(escape).join(" | ")} |`);
  return [header, divider, ...body].join("\n");
}

export function formatResult(
  result: DbStatementResult,
  format: ExportFormat,
  kind: DbKind,
  table = quoteIdent("table", kind),
): string {
  switch (format) {
    case "csv":
      return toDelimited(result.columns, result.rows, ",");
    case "tsv":
      return toDelimited(result.columns, result.rows, "\t");
    case "json":
      // Mongo results already carry the real documents; flattening them into column/value pairs
      // would throw away the nesting that is the whole point of the engine.
      if (result.documents.length > 0) return `[\n${result.documents.join(",\n")}\n]`;
      return toJson(result.columns, result.rows);
    case "sql":
      return toInsertStatements(table, result.columns, result.rows, kind);
    case "markdown":
      return toMarkdown(result.columns, result.rows);
  }
}

export const EXPORT_EXTENSIONS: Record<ExportFormat, string> = {
  csv: "csv",
  tsv: "tsv",
  json: "json",
  sql: "sql",
  markdown: "md",
};

/** How a menu names each format. */
export const EXPORT_NAMES: Record<ExportFormat, string> = {
  csv: "CSV",
  tsv: "TSV",
  json: "JSON",
  sql: "SQL",
  markdown: "Markdown",
};
