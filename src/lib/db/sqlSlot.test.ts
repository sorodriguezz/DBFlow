import { describe, expect, it } from "vitest";
import { dialectOf, functionsOf, needsQuotes, referencedRelations, scopeAt, slotAt } from "./sqlSlot";

const pg = dialectOf("postgres");
/** What a slot asks for, in one line: `tables`, `columns`, `*`, then its first keywords. */
function next(before: string, dialect = pg): string {
  const slot = slotAt(before, dialect);
  return [slot.relations && "tables", slot.star && "*", slot.columns && "columns", ...slot.keywords.slice(0, 3)].filter(Boolean).join(" ");
}

describe("what a statement needs next", () => {
  it.each([
    ["", "SELECT INSERT INTO UPDATE"],
    ["SELECT ", "* columns DISTINCT CASE"],
    ["SELECT DISTINCT ", "* columns CASE"],
    ["SELECT id, ", "* columns CASE"],
    ["SELECT * ", "FROM"],
    ["SELECT count(*) ", "FROM AS OVER"],
    ["SELECT count(", "* columns DISTINCT CASE"],
    ["SELECT id ", "FROM AS"],
    ["SELECT id AS ", ""],
    ["SELECT a * ", "columns CASE"],
    ["SELECT * FROM a WHERE (x = 1 OR ", "columns SELECT NOT EXISTS"],
    ["SELECT * FROM public.", "tables"],
    ["SELECT * FROM a x WHERE x.", "columns NOT EXISTS CASE"],
    ["SELECT extract(year FROM ", "columns CASE"],
    ["SELECT CAST(a AS ", "INTEGER BIGINT NUMERIC"],
    ["SELECT sum(x) OVER (", "PARTITION BY ORDER BY"],
    ["SELECT sum(x) OVER (PARTITION BY ", "columns"],
    ["SELECT CASE ", "columns WHEN"],
    ["SELECT CASE WHEN a = 1 ", "THEN AND OR"],
    ["SELECT CASE WHEN a = 1 THEN 2 ", "WHEN ELSE END"],
    ["SELECT * FROM ", "tables"],
    ["SELECT * FROM a, ", "tables"],
    ["SELECT * FROM a ", "WHERE JOIN LEFT JOIN"],
    ["SELECT * FROM a LEFT ", "JOIN OUTER JOIN"],
    ["SELECT * FROM a LEFT JOIN ", "tables"],
    ["SELECT * FROM a JOIN b ", "ON USING AS"],
    ["SELECT * FROM a JOIN b x ", "ON USING"],
    ["SELECT * FROM a JOIN b ON ", "columns NOT EXISTS CASE"],
    ["SELECT * FROM a JOIN b ON a.x = b.x ", "AND OR WHERE"],
    ["SELECT * FROM a JOIN b USING (", "columns"],
    ["SELECT * FROM (", "SELECT"],
    ["SELECT * FROM (SELECT ", "* columns DISTINCT CASE"],
    ["SELECT * FROM (SELECT 1) ", "WHERE JOIN LEFT JOIN"],
    ["SELECT * FROM a WHERE ", "columns NOT EXISTS CASE"],
    ["SELECT * FROM a WHERE x ", "= <> >"],
    ["SELECT * FROM a WHERE x = ", "columns NULL TRUE FALSE"],
    ["SELECT * FROM a WHERE x = 1 ", "AND OR GROUP BY"],
    ["SELECT * FROM a WHERE x IS ", "NULL NOT NULL TRUE"],
    ["SELECT * FROM a WHERE x IS NOT ", "NULL TRUE FALSE"],
    ["SELECT * FROM a WHERE x IS NOT NULL ", "AND OR GROUP BY"],
    ["SELECT * FROM a WHERE x NOT ", "IN LIKE ILIKE"],
    ["SELECT * FROM a WHERE x IN (", "SELECT WITH"],
    ["SELECT * FROM a WHERE x IN (1, 2) ", "AND OR GROUP BY"],
    ["SELECT * FROM a WHERE x BETWEEN 1 AND 2 ", "AND OR GROUP BY"],
    ["SELECT * FROM a WHERE (", "columns SELECT NOT EXISTS"],
    ["SELECT * FROM a WHERE x = 1 AND ", "columns NOT EXISTS CASE"],
    ["SELECT * FROM a GROUP ", "BY"],
    ["SELECT * FROM a GROUP BY ", "columns"],
    ["SELECT * FROM a GROUP BY x ", "HAVING ORDER BY LIMIT"],
    ["SELECT * FROM a ORDER BY ", "columns CASE"],
    ["SELECT * FROM a ORDER BY x ", "ASC DESC NULLS LAST"],
    ["SELECT * FROM a ORDER BY x DESC ", "NULLS LAST NULLS FIRST LIMIT"],
    ["SELECT * FROM a LIMIT ", ""],
    ["SELECT * FROM a LIMIT 10 ", "OFFSET"],
    ["SELECT * FROM a UNION ", "SELECT ALL"],
    ["SELECT * FROM a UNION ALL ", "SELECT"],
    ["WITH ", ""],
    ["WITH x AS (", "SELECT WITH"],
    ["WITH x AS (SELECT 1) ", "SELECT INSERT INTO UPDATE"],
    ["WITH x AS (SELECT 1) SELECT * FROM ", "tables"],
    ["INSERT ", "INTO"],
    ["INSERT INTO ", "tables"],
    ["INSERT INTO a ", "VALUES SELECT"],
    ["INSERT INTO a (", "columns"],
    ["INSERT INTO a (x, y) ", "VALUES SELECT"],
    ["INSERT INTO a (x) VALUES (", "DEFAULT NULL TRUE"],
    ["INSERT INTO a (x) VALUES (1) ", "ON CONFLICT RETURNING"],
    ["INSERT INTO a SELECT ", "* columns DISTINCT CASE"],
    ["UPDATE ", "tables"],
    ["UPDATE a ", "SET"],
    ["UPDATE a SET ", "columns"],
    ["UPDATE a SET x = ", "columns NULL DEFAULT CASE"],
    ["UPDATE a SET x = 1, ", "columns"],
    ["UPDATE a SET x = 1 ", "WHERE FROM RETURNING"],
    ["UPDATE a SET x = 1 WHERE ", "columns NOT EXISTS CASE"],
    ["DELETE ", "FROM"],
    ["DELETE FROM ", "tables"],
    ["DELETE FROM a ", "WHERE USING RETURNING"],
    ["DROP ", "TABLE VIEW INDEX"],
    ["DROP TABLE ", "tables IF EXISTS"],
    ["TRUNCATE TABLE ", "tables"],
    ["ALTER TABLE a ", "ADD COLUMN DROP COLUMN ALTER COLUMN"],
    ["ALTER TABLE a DROP COLUMN ", "columns"],
    ["CREATE TABLE a (x ", "INTEGER BIGINT NUMERIC"],
    ["CREATE TABLE a (x int ", "NOT NULL PRIMARY KEY DEFAULT"],
    ["CREATE TABLE a (x int REFERENCES ", "tables"],
    ["CREATE INDEX i ON ", "tables"],
    ["CREATE INDEX i ON a (", "columns"],
    ["CREATE VIEW v AS ", "SELECT WITH"],
    ["EXPLAIN ", "SELECT ANALYZE INSERT INTO"],
    ["EXPLAIN SELECT * FROM ", "tables"],
    ["SELECT left(x, 1) FROM ", "tables"],
    ["SELECT * -- from\nFROM ", "tables"],
    ["SELECT 'from' ", "FROM AS"],
  ])("after «%s»", (before, expected) => {
    expect(next(before)).toBe(expected);
  });

  it("speaks each engine's dialect", () => {
    expect(slotAt("SELECT ", dialectOf("sqlserver")).keywords).toContain("TOP");
    expect(slotAt("SELECT * FROM a ORDER BY x ", dialectOf("sqlserver")).keywords).not.toContain("LIMIT");
    expect(slotAt("SELECT * FROM a WHERE x ", dialectOf("mysql")).keywords).not.toContain("ILIKE");
    expect(slotAt("INSERT INTO a VALUES (1) ", dialectOf("mysql")).keywords).toEqual(["ON DUPLICATE KEY UPDATE"]);
    expect(functionsOf("sqlserver", "all")).toContain("GETDATE");
    expect(functionsOf("postgres", "plain")).not.toContain("SUM");
  });
});

describe("the tables in reach", () => {
  const at = (text: string) => scopeAt(text.replace("|", ""), text.indexOf("|"));
  const tables = (list: { table: string }[]) => list.map((one) => one.table);

  it("reads every table of a FROM, with its alias", () => {
    expect(referencedRelations('select * from a x, b.c as y join "My T" z on true')).toEqual([
      { schema: null, table: "a", alias: "x" },
      { schema: "b", table: "c", alias: "y" },
      { schema: null, table: "My T", alias: "z" },
    ]);
    expect(referencedRelations("select extract(year from created) from a where x = 1")).toEqual([{ schema: null, table: "a", alias: null }]);
    expect(referencedRelations("insert into a (x) values (1) on conflict (x) do update set x = 2")).toHaveLength(1);
  });

  it("keeps a subquery's tables inside it, and lets it see those around", () => {
    expect(tables(at("select | from a where x in (select y from b)").near)).toEqual(["a"]);
    const inside = at("select * from a where x in (select | from b)");
    expect([tables(inside.near), tables(inside.outer)]).toEqual([["b"], ["a"]]);
  });

  it("takes the half of a UNION the cursor is in", () => {
    expect(tables(at("select x from a union select | from b").near)).toEqual(["b"]);
    expect(tables(at("select | from a union select y from b").near)).toEqual(["a"]);
  });

  it("knows what a named query selects", () => {
    const scope = at("with t (p, q) as (select 1, 2) select | from t join (select a.id, sum(n) as total from a) s on true");
    expect(scope.derived.get("t")).toEqual(["p", "q"]);
    expect(scope.derived.get("s")).toEqual(["id", "total"]);
    expect(scope.near).toEqual([]);
  });

  it("offers a name given in the select list, to order by it", () => {
    expect(at("select sum(n) as total from a order by |").aliases).toEqual(["total"]);
  });
});

it("quotes only the names that need it", () => {
  expect([needsQuotes("users", "postgres"), needsQuotes("Users", "postgres"), needsQuotes("Users", "mysql"), needsQuotes("mi tabla", "mysql"), needsQuotes("order", "postgres"), needsQuotes("USERS", "oracle")]).toEqual([false, true, false, true, true, false]);
});
