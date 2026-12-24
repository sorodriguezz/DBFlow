import { describe, expect, it } from "vitest";
import { formatResult, insertTarget, toDelimited, toInsertStatements, toJson, toMarkdown } from "./resultExport";
import type { DbColumn, DbStatementResult } from "../../types/database";

const columns: DbColumn[] = [
  { name: "id", type_name: "int" },
  { name: "note", type_name: "text" },
];

describe("resultExport", () => {
  it("keeps NULL and the empty string apart in every format", () => {
    const rows = [["1", null], ["2", ""]];
    expect(toDelimited(columns, rows, ",")).toBe('id,note\n1,\n2,""');
    expect(JSON.parse(toJson(columns, rows))).toEqual([{ id: "1", note: null }, { id: "2", note: "" }]);
    expect(toInsertStatements("t", columns, rows, "postgres")).toBe(
      `INSERT INTO t ("id", "note") VALUES ('1', NULL);\nINSERT INTO t ("id", "note") VALUES ('2', '');`,
    );
  });

  it("quotes what would break a field, a literal or a table", () => {
    expect(toDelimited(columns, [["1", 'say "hi", twice']], ",")).toBe('id,note\n1,"say ""hi"", twice"');
    expect(toInsertStatements("t", columns, [["1", "O'Brien"]], "postgres")).toContain("'O''Brien'");
    expect(toMarkdown(columns, [["1", "a|b"]])).toContain("a\\|b");
  });

  it("writes each engine's own quoting, so the script runs where it came from", () => {
    const typed: DbColumn[] = [{ name: "id", type_name: "int" }, { name: "foto", type_name: "BLOB" }, { name: "nota", type_name: "text" }];
    const row = [["1", "0x00FF", "ñ \\' OR 1=1"]];
    expect(toInsertStatements("`t`", typed, row, "mysql")).toBe("INSERT INTO `t` (`id`, `foto`, `nota`) VALUES ('1', 0x00FF, 'ñ \\\\'' OR 1=1');");
    expect(toInsertStatements("[t]", typed, row, "sqlserver")).toContain("([id], [foto], [nota]) VALUES ('1', '0x00FF', N'ñ \\'' OR 1=1');");
    for (const type of ["varbinary", "BigVarBin", "image"]) {
      expect(toInsertStatements("[t]", [{ name: "b", type_name: type }], [["0x00FF"]], "sqlserver")).toContain("VALUES (0x00FF)");
    }
    expect(toInsertStatements("t", typed, [["1", "X'00FF'", "X'00FF'"]], "sqlite")).toContain("('1', X'00FF', 'X''00FF''')");
    expect(insertTarget("notas", "oracle")).toBe("notas");
    expect(insertTarget("mis notas", "mysql")).toBe("`mis notas`");
  });

  it("exports Mongo documents as themselves, nesting kept", () => {
    const result: DbStatementResult = {
      statement: "db.c.find({})",
      columns,
      rows: [["1", null]],
      documents: ['{"_id": 1, "a": {"b": 2}}'],
      rows_affected: null,
      duration_ms: 1,
      truncated: false,
      messages: [],
      error: null,
    };
    expect(JSON.parse(formatResult(result, "json", "mongodb"))).toEqual([{ _id: 1, a: { b: 2 } }]);
  });
});
