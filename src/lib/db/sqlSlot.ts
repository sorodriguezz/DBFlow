import type { DbKind } from "../../types/database";

/**
 * What a SQL statement needs next at the cursor, read off its words.
 *
 * Not a parser on purpose: this runs on every keystroke, against text that is usually half-written.
 * It walks the words before the cursor keeping one frame per open parenthesis, and answers with what
 * can follow — a table, a column, one of a handful of keywords — so that the list only holds that.
 */

export interface SqlToken {
  type: "name" | "number" | "string" | "punct";
  /** As written; a dotted name (`public.users`) is one token. */
  text: string;
  /** Upper-cased when it can be a keyword; empty when it can't (quoted, qualified, not a word). */
  word: string;
  from: number;
  to: number;
}

const PART = String.raw`(?:"[^"]*"|\x60[^\x60]*\x60|\[[^\]]*\]|[\p{L}_@#$][\p{L}\p{N}_@#$]*)`;
const TOKEN_RE = new RegExp(
  String.raw`(--[^\n]*|/\*[\s\S]*?(?:\*/|$))|('(?:[^']|'')*(?:'|$))|(${PART}(?:\s*\.\s*${PART})*(?:\s*\.)?)|(\d+(?:\.\d+)?)|(<>|<=|>=|!=|\|\||::|->>|->|[^\s\w])`,
  "gu",
);

export function tokenize(sql: string): SqlToken[] {
  const out: SqlToken[] = [];
  for (const match of sql.matchAll(TOKEN_RE)) {
    if (match[1] !== undefined) continue;
    const text = match[0];
    const type = match[2] !== undefined ? "string" : match[3] !== undefined ? "name" : match[4] !== undefined ? "number" : "punct";
    out.push({ type, text, word: type === "name" && /^[A-Za-z_]+$/.test(text) ? text.toUpperCase() : "", from: match.index, to: match.index + text.length });
  }
  return out;
}

/** `"public"."my table"` / `[dbo].[Users]` → its parts, plain. */
export function nameParts(text: string): string[] {
  return [...text.matchAll(new RegExp(PART, "gu"))].map((part) => part[0].replace(/^["`[]|["`\]]$/g, "")).filter(Boolean);
}

/** Words that open, continue or join a clause: none of them is a table, an alias or a column. */
const RESERVED = new Set(
  ("SELECT FROM WHERE JOIN INNER LEFT RIGHT FULL CROSS OUTER NATURAL ON USING GROUP ORDER BY HAVING LIMIT OFFSET FETCH UNION INTERSECT EXCEPT SET VALUES " +
    "RETURNING AND OR NOT AS INTO WITH WINDOW FOR IN IS LIKE ILIKE BETWEEN EXISTS CASE WHEN THEN ELSE END DISTINCT ALL ANY ASC DESC NULL INSERT UPDATE " +
    "DELETE CREATE ALTER DROP TRUNCATE TABLE PARTITION OVER LATERAL TOP DEFAULT PRIMARY REFERENCES UNIQUE CHECK CONSTRAINT").split(" "),
);
export const isReserved = (word: string) => RESERVED.has(word.toUpperCase());

/** A relation named in the statement, and what it was called there. */
export interface Referenced {
  schema: string | null;
  table: string;
  alias: string | null;
}

/** Index of the parenthesis that closes each one, and the other way round. An open one has none. */
function pairs(tokens: SqlToken[]): Map<number, number> {
  const out = new Map<number, number>();
  const open: number[] = [];
  tokens.forEach((token, at) => {
    if (token.type !== "punct") return;
    if (token.text === "(") open.push(at);
    else if (token.text === ")") {
      const start = open.pop();
      if (start === undefined) return;
      out.set(start, at);
      out.set(at, start);
    }
  });
  return out;
}

const opensQuery = (token: SqlToken | undefined) => token?.word === "SELECT" || token?.word === "WITH";
/** `extract(year from x)`: a `FROM` that names no table. */
const isCall = (before: SqlToken | undefined) => before?.type === "name" && !isReserved(before.word || "x");

function relationsIn(tokens: SqlToken[]): Referenced[] {
  const out: Referenced[] = [];
  const calls: boolean[] = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at];
    if (token.text === "(") calls.push(isCall(tokens[at - 1]) && !opensQuery(tokens[at + 1]));
    else if (token.text === ")") calls.pop();
    if (!/^(?:FROM|JOIN|UPDATE|INTO|TABLE)$/.test(token.word) || calls[calls.length - 1]) continue;
    // One, or — after a `FROM` — several with commas between them.
    for (let next = at + 1; next < tokens.length; next += 1) {
      if (tokens[next].text === "(" && !opensQuery(tokens[next + 1])) continue;
      const name = tokens[next];
      if (name.type !== "name" || isReserved(name.word || "x")) break;
      const parts = nameParts(name.text);
      let after = next + 1;
      if (tokens[after]?.word === "AS") after += 1;
      const alias = tokens[after]?.type === "name" && !isReserved(tokens[after].word || "x") ? nameParts(tokens[after].text)[0] : null;
      // `from public.` is still being written.
      if (parts.length > 0 && !name.text.endsWith(".")) out.push({ schema: parts.length > 1 ? parts[parts.length - 2] : null, table: parts[parts.length - 1], alias: alias ?? null });
      if (alias) after += 1;
      if (token.word !== "FROM" || tokens[after]?.text !== ",") break;
      next = after;
    }
  }
  return out;
}

export function referencedRelations(sql: string): Referenced[] {
  return relationsIn(tokenize(sql));
}

/** What a query's select list calls its columns: `a`, `t.b`, `sum(c) AS total`. `*` names none. */
function outputNames(tokens: SqlToken[]): string[] {
  const start = tokens.findIndex((token) => token.word === "SELECT");
  if (start < 0) return [];
  const out: string[] = [];
  let depth = 0;
  let last: SqlToken | null = null;
  const take = () => {
    const parts = last && last.type === "name" && !isReserved(last.word || "x") && !last.text.endsWith(".") ? nameParts(last.text) : [];
    if (parts.length > 0) out.push(parts[parts.length - 1]);
    last = null;
  };
  for (const token of tokens.slice(start + 1)) {
    if (token.text === "(") depth += 1;
    if (token.text === ")") depth -= 1;
    if (depth < 0) break;
    if (depth === 0 && (token.word === "FROM" || /^(?:UNION|INTERSECT|EXCEPT)$/.test(token.word))) break;
    if (depth === 0 && token.text === ",") take();
    else if (token.word !== "DISTINCT") last = token;
  }
  take();
  return [...new Set(out)];
}

/** What is in reach of the cursor. */
export interface SqlScope {
  /** The tables of the query the cursor is in. */
  near: Referenced[];
  /** Those of the queries around it, which a subquery can also name. */
  outer: Referenced[];
  /** Queries with a name — a `WITH`, or a subquery in a `FROM` — and their columns. */
  derived: Map<string, string[]>;
  /** The names given to the columns of the query the cursor is in. */
  aliases: string[];
}

export function scopeAt(statement: string, offset: number): SqlScope {
  const tokens = tokenize(statement);
  const closing = pairs(tokens);
  const derived = new Map<string, string[]>();
  /** Every query between parentheses, as the tokens inside it. */
  const queries: { from: number; to: number }[] = [{ from: -1, to: tokens.length }];
  tokens.forEach((token, at) => {
    if (token.text !== "(" || !opensQuery(tokens[at + 1])) return;
    const end = closing.get(at) ?? tokens.length;
    queries.push({ from: at, to: end });
    const body = tokens.slice(at + 1, end);
    if (tokens[at - 1]?.word === "AS" && tokens[at - 2]) {
      // `x as (select …)`, or `x (a, b) as (select …)`, which says the names itself.
      const start = tokens[at - 2].text === ")" ? closing.get(at - 2) : undefined;
      const name = start === undefined ? tokens[at - 2] : tokens[start - 1];
      if (name?.type === "name") {
        const names = start === undefined ? outputNames(body) : tokens.slice(start + 1, at - 2).filter((one) => one.type === "name").map((one) => nameParts(one.text)[0]);
        derived.set((nameParts(name.text)[0] ?? "").toLowerCase(), names);
      }
      return;
    }
    const after = tokens[end + 1]?.word === "AS" ? tokens[end + 2] : tokens[end + 1];
    if (after?.type === "name" && !isReserved(after.word || "x")) derived.set((nameParts(after.text)[0] ?? "").toLowerCase(), outputNames(body));
  });

  const around = queries
    .filter((query) => (query.from < 0 || tokens[query.from].to <= offset) && (query.to >= tokens.length || tokens[query.to].from >= offset))
    .sort((a, b) => b.from - a.from);
  const own = around.map((query) => {
    // Its own tokens: a query inside it keeps its tables to itself.
    const inside: SqlToken[] = [];
    for (let at = query.from + 1; at < query.to; at += 1) {
      const nested = queries.find((other) => other.from === at && other !== query);
      if (nested) at = nested.to;
      else inside.push(tokens[at]);
    }
    // Of a `UNION`, the half the cursor is in; of an `INSERT … SELECT`, the `SELECT`.
    let start = 0;
    let end = inside.length;
    let depth = 0;
    const inserts = inside[0]?.word === "INSERT";
    inside.forEach((token, at) => {
      if (token.text === "(") depth += 1;
      if (token.text === ")") depth -= 1;
      if (depth > 0) return;
      const cuts = /^(?:UNION|INTERSECT|EXCEPT)$/.test(token.word) || (inserts && token.word === "SELECT");
      if (!cuts) return;
      if (token.to <= offset) start = at;
      else if (end === inside.length) end = at;
    });
    return inside.slice(start, end);
  });
  const isReal = (relation: Referenced) => relation.schema !== null || !derived.has(relation.table.toLowerCase());
  const [first = [], ...rest] = own;
  const near = relationsIn(first);
  // An alias of a derived one is another name for the same columns.
  for (const relation of own.flatMap(relationsIn)) {
    const columns = relation.schema === null ? derived.get(relation.table.toLowerCase()) : undefined;
    if (columns && relation.alias) derived.set(relation.alias.toLowerCase(), columns);
  }
  const aliases: string[] = [];
  first.forEach((token, at) => {
    if (token.word === "AS" && first[at + 1]?.type === "name" && !isReserved(first[at + 1].word || "x")) aliases.push(nameParts(first[at + 1].text)[0]);
  });
  const names = outputNames(first);
  return { near: near.filter(isReal), outer: rest.flatMap(relationsIn).filter(isReal), derived, aliases: aliases.filter((name) => names.includes(name)) };
}

// ---------------------------------------------------------------------------

export interface SqlSlot {
  /** Tables, views and the schemas they are in. */
  relations: boolean;
  columns: boolean;
  /** Which functions fit: none in a list of names, no aggregates in a `WHERE`. */
  functions: "none" | "plain" | "all" | "aggregatesFirst";
  /** The keywords that can come here, the likeliest first. */
  keywords: string[];
  /** Ahead of the columns: they are what comes next, not one more option. */
  keywordsFirst: boolean;
  /** `*`, in a select list or a `count(`. */
  star: boolean;
  /** Right after a `JOIN x`: the condition can be written whole. */
  joins: boolean;
  /** The names already in this list — an insert's columns — which aren't offered again. */
  listed: string[];
  /** The select list's own names are good here too. */
  aliases: boolean;
  /** Something has to come next, so the list opens by itself after a space. */
  opens: boolean;
}

const NOTHING: SqlSlot = { relations: false, columns: false, functions: "none", keywords: [], keywordsFirst: false, star: false, joins: false, listed: [], aliases: false, opens: false };

export interface SqlDialect {
  ilike: boolean;
  returning: boolean;
  conflict: string | null;
  top: boolean;
  limit: string[];
  fullJoin: boolean;
}

export function dialectOf(kind: DbKind): SqlDialect {
  const postgres = kind === "postgres" || kind === "supabase";
  const mysql = kind === "mysql" || kind === "mariadb";
  return {
    ilike: postgres,
    returning: postgres || kind === "sqlite" || kind === "mariadb" || kind === "oracle",
    conflict: postgres || kind === "sqlite" ? "ON CONFLICT" : mysql ? "ON DUPLICATE KEY UPDATE" : null,
    top: kind === "sqlserver" || kind === "iris",
    limit: kind === "sqlserver" ? ["OFFSET"] : kind === "oracle" ? ["OFFSET", "FETCH FIRST"] : kind === "iris" ? [] : ["LIMIT"],
    fullJoin: !mysql,
  };
}

/** What can open a statement. */
export const START_KEYWORDS = [
  "SELECT", "INSERT INTO", "UPDATE", "DELETE FROM", "WITH", "CREATE TABLE", "ALTER TABLE", "DROP TABLE",
  "CREATE INDEX", "CREATE VIEW", "TRUNCATE TABLE", "EXPLAIN", "BEGIN", "COMMIT", "ROLLBACK",
];
const TYPES = ["INTEGER", "BIGINT", "NUMERIC", "VARCHAR", "TEXT", "BOOLEAN", "DATE", "TIMESTAMP"];
const COMPARISONS = ["=", "<>", ">", "<", ">=", "<="];

interface Frame {
  /** `call`, `columns` (a list of bare names), `values`, `defs` (a table's columns), `names` (invented
   *  ones), `query` (only a query fits), `over`, or `body`: a statement or an expression. */
  kind: "body" | "query" | "call" | "columns" | "values" | "defs" | "names" | "over";
  /** What is called, upper-cased, in a `call`. */
  callee: string;
  clause: string;
  /** The statement's own verb: a `SET` belongs to an `UPDATE`, a `VALUES` to an `INSERT`. */
  verb: string;
  /** Whether something was completed since the last word that asked for it. */
  done: boolean;
  /** Names in a row since then: a table and its alias, a column and its type. */
  names: number;
  /** A comparison was written since the last `AND`: what follows it completes a condition. */
  compared: boolean;
  /** Between a `BETWEEN` and its `AND`. */
  between: boolean;
  cases: number;
  caseWord: string;
  /** The word just read, when it leaves its own list behind (`IS`, `NOT`, `LEFT`…). */
  after: string;
  /** Inside a parenthesis of an expression, where a subquery fits too. */
  nested: boolean;
  listed: string[];
}

const frame = (kind: Frame["kind"], patch: Partial<Frame> = {}): Frame => ({
  kind, callee: "", clause: "", verb: "", done: false, names: 0, compared: false, between: false, cases: 0, caseWord: "", after: "", nested: false, listed: [], ...patch,
});

/** Clauses that list or test values, as opposed to those that name tables. */
const RELATION_CLAUSES = new Set(["FROM", "JOIN", "UPDATE", "INTO", "TABLE", "REFERENCES"]);

function enter(top: Frame, before: SqlToken | undefined): Frame {
  const word = before?.word ?? "";
  if (top.clause === "WITH") return top.after === "AS" ? frame("query") : frame("names");
  if (RELATION_CLAUSES.has(top.clause) && top.clause !== "UPDATE" && !top.done) return top.clause === "FROM" || top.clause === "JOIN" ? frame("query", { clause: top.clause }) : frame("names");
  if (top.clause === "INTO" && top.names > 0) return frame("columns");
  if ((top.clause === "TABLE" && top.verb === "CREATE") || top.kind === "defs") return top.clause === "REFERENCES" || top.names < 2 ? frame(top.kind === "defs" ? "columns" : "defs") : frame("names");
  if (top.clause === "INDEXED") return frame("columns");
  if (top.clause === "VALUES") return frame("values");
  if (word === "USING") return frame("columns");
  if (word === "OVER") return frame("over");
  if (word === "IN" || word === "EXISTS" || word === "ANY" || word === "ALL") return frame("query");
  if (before?.type === "name" && (!word || !isReserved(word) || word === "LEFT" || word === "RIGHT")) return frame("call", { callee: word });
  return frame("body", { clause: top.clause || "EXPR", nested: true });
}

/** Reads one more word into the frame it is in. */
function read(top: Frame, token: SqlToken, next: SqlToken | undefined): void {
  const { word } = token;
  const calls = next?.text === "(";
  const start = (clause: string) => Object.assign(top, { clause, done: false, names: 0, compared: false, between: false, after: "", listed: [] });
  const ended = () => Object.assign(top, { done: true, after: "" });

  if (token.type === "punct") {
    if (token.text === ",") {
      // The comma of a condition or an expression's list starts another one of the same.
      if (top.clause === "JOIN" || top.clause === "ON") top.clause = "FROM";
      Object.assign(top, { done: false, names: 0, compared: false, after: top.clause === "SELECT" ? "," : "" });
    } else if (token.text === "*" && !top.done) {
      ended();
      top.after = "*";
    } else if (token.text !== ")") Object.assign(top, { done: false, compared: top.compared || /^(?:[=<>]|<>|<=|>=|!=)$/.test(token.text), after: token.text === "=" ? "=" : "OPERATOR" });
    return;
  }
  if (!word || !isKeyword(word) || (calls && (word === "LEFT" || word === "RIGHT") && !(top.done && RELATION_CLAUSES.has(top.clause)))) {
    if (top.kind === "columns" && token.type === "name") top.listed.push(nameParts(token.text)[0] ?? "");
    top.names += 1;
    return void ended();
  }
  switch (word) {
    case "SELECT":
      if (top.kind !== "body") top.kind = "body";
      start("SELECT");
      top.verb = "SELECT";
      return;
    case "WITH":
      top.kind = "body";
      return void start("WITH");
    case "EXPLAIN": case "ANALYZE":
      return void start(top.verb || top.clause === "ANALYZE" ? top.clause : "EXPLAIN");
    case "INSERT": case "DELETE": case "UPDATE": case "CREATE": case "ALTER": case "DROP": case "TRUNCATE":
      // `ON CONFLICT DO UPDATE`, `ON DELETE CASCADE` and `ALTER TABLE t DROP …` are not another statement.
      if (top.verb && top.verb !== "WITH") {
        if (word === "UPDATE") start("DO");
        else top.after = word;
        return;
      }
      top.verb = word;
      return void start(word);
    case "FROM":
      if (top.kind === "call" || top.after === "DISTINCT") return void Object.assign(top, { done: false, compared: true, after: "OPERATOR" });
      return void start("FROM");
    case "INTO": case "TABLE": case "REFERENCES": case "JOIN": case "WHERE": case "HAVING": case "SET": case "VALUES": case "RETURNING": case "LIMIT": case "OFFSET": case "FETCH": case "USING": case "INDEX":
      return void start(word);
    case "VIEW":
      return void start(top.verb === "CREATE" ? "NAME" : "TABLE");
    case "ON":
      if (top.clause === "INDEX") return void start("INDEXED");
      if (top.verb === "INSERT") return void start("CONFLICT");
      return void start("ON");
    case "LEFT": case "RIGHT": case "INNER": case "FULL": case "CROSS": case "NATURAL": case "OUTER":
      return void start("JOINING");
    case "GROUP": case "ORDER": case "PARTITION":
      return void start(word);
    case "BY":
      return void start(`${top.clause} BY`);
    case "UNION": case "INTERSECT": case "EXCEPT":
      start("UNION");
      top.verb = "";
      return;
    case "ALL":
      if (top.clause === "UNION") top.after = "ALL";
      return;
    case "DISTINCT":
      top.after = "DISTINCT";
      return;
    case "AS":
      top.after = "AS";
      return;
    case "AND":
      if (top.between) return void Object.assign(top, { between: false, done: false, after: "OPERATOR" });
      return void Object.assign(top, { done: false, compared: false, names: 0, after: "" });
    case "OR":
      return void Object.assign(top, { done: false, compared: false, names: 0, after: "" });
    case "IS": case "NOT":
      return void Object.assign(top, { after: top.after === "IS" ? "IS NOT" : word });
    case "LIKE": case "ILIKE": case "IN":
      return void Object.assign(top, { done: false, compared: true, after: word });
    case "BETWEEN":
      return void Object.assign(top, { done: false, compared: true, between: true, after: "OPERATOR" });
    case "EXISTS":
      return void Object.assign(top, { done: false, compared: true, after: "EXISTS" });
    case "CASE":
      top.cases += 1;
      return void Object.assign(top, { done: false, compared: false, caseWord: "CASE", after: "CASE" });
    case "WHEN": case "THEN": case "ELSE":
      return void Object.assign(top, { done: false, compared: false, caseWord: word, after: "" });
    case "END":
      top.cases = Math.max(0, top.cases - 1);
      top.caseWord = top.cases > 0 ? "THEN" : "";
      return void ended();
    case "NULL": case "DEFAULT":
      top.compared = true;
      return void ended();
    case "ASC": case "DESC":
      ended();
      top.after = "SORTED";
      return;
    case "TOP":
      top.after = "TOP";
      return;
    case "OVER":
      top.after = "OVER";
      return;
  }
}

const KEYWORDS_READ = new Set([...RESERVED, "EXPLAIN", "ANALYZE", "INDEX", "VIEW"]);
const isKeyword = (word: string) => KEYWORDS_READ.has(word);

const UNFINISHED_RE = new RegExp(String.raw`(?:${PART}\s*\.\s*)+$`, "u");

/** What fits after `before`: a statement's text up to the word being written, without that word. */
export function slotAt(before: string, dialect: SqlDialect): SqlSlot {
  // `from public.`: the name being written is still to come, whatever is in front of its dot.
  const tokens = tokenize(before.replace(UNFINISHED_RE, ""));
  const frames: Frame[] = [frame("body")];
  tokens.forEach((token, at) => {
    const top = frames[frames.length - 1];
    if (token.text === "(") return void frames.push(enter(top, tokens[at - 1]));
    if (token.text === ")") {
      if (frames.length > 1) frames.pop();
      const parent = frames[frames.length - 1];
      const invented = parent.clause === "WITH";
      Object.assign(parent, { done: true, after: invented && parent.after === "AS" ? "QUERY" : "CLOSED" });
      return;
    }
    // A word that is only a keyword right here is a name anywhere else (`order_index index`).
    read(top, token, tokens[at + 1]);
  });
  return expected(frames[frames.length - 1], dialect);
}

function expected(top: Frame, dialect: SqlDialect): SqlSlot {
  const slot = (patch: Partial<SqlSlot>): SqlSlot => ({ ...NOTHING, ...patch });
  /** A keyword that has to come now. */
  const must = (...keywords: string[]) => slot({ keywords, opens: true });
  /** What may come once something is complete: offered while typing, never by itself. */
  const may = (...keywords: string[]) => slot({ keywords });
  const value = (patch: Partial<SqlSlot> = {}) => slot({ columns: true, functions: "all", opens: true, ...patch });
  const joinWords = ["JOIN", "LEFT JOIN", "INNER JOIN", "RIGHT JOIN", ...(dialect.fullJoin ? ["FULL JOIN"] : []), "CROSS JOIN"];
  const tail = ["GROUP BY", "ORDER BY", ...dialect.limit, "UNION", "UNION ALL"];
  const returning = dialect.returning ? ["RETURNING"] : [];
  const { clause, done, after } = top;

  if (after === "AS" && clause !== "WITH") {
    if (top.kind === "call") return must(...TYPES);
    return clause === "NAME" || clause === "TABLE" ? must("SELECT", "WITH") : NOTHING;
  }
  if (after === "OVER") return NOTHING;

  switch (top.kind) {
    case "query":
      return clause === "FROM" || clause === "JOIN" ? slot({ keywords: ["SELECT"], keywordsFirst: true, relations: false, opens: true }) : must("SELECT", "WITH");
    case "names":
      return NOTHING;
    case "columns":
      return done ? NOTHING : slot({ columns: true, listed: top.listed, opens: true });
    case "values":
      return done ? NOTHING : slot({ functions: "plain", keywords: ["DEFAULT", "NULL", "TRUE", "FALSE", "CURRENT_TIMESTAMP"] });
    case "defs": {
      if (clause === "REFERENCES" && !done) return slot({ relations: true, opens: true });
      if (top.names === 0) return may("PRIMARY KEY", "FOREIGN KEY", "UNIQUE", "CHECK", "CONSTRAINT");
      if (top.names === 1) return must(...TYPES);
      return may("NOT NULL", "PRIMARY KEY", "DEFAULT", "UNIQUE", "REFERENCES", "CHECK");
    }
    case "over":
      if (clause === "PARTITION" || clause === "ORDER") return must("BY");
      if (!clause) return must("PARTITION BY", "ORDER BY");
      if (!done) return slot({ columns: true, opens: true });
      return may(...(clause === "PARTITION BY" ? ["ORDER BY"] : after === "SORTED" ? [] : ["ASC", "DESC"]));
  }

  if (top.cases > 0) {
    if (after === "CASE") return value({ keywords: ["WHEN"], keywordsFirst: true });
    if (!done) return value({ keywords: ["NOT", "NULL", "CASE"], functions: "all" });
    if (top.caseWord === "CASE") return must("WHEN");
    if (top.caseWord === "WHEN") return top.compared ? may("THEN", "AND", "OR") : comparison(["THEN"], dialect);
    return may(...(top.caseWord === "ELSE" ? ["END"] : ["WHEN", "ELSE", "END"]));
  }
  if (top.kind === "call" && !clause) {
    if (done) return top.compared || top.names === 0 ? may("AND", "OR") : may("AS", "ORDER BY", "FROM");
    return value({ star: top.callee === "COUNT" && after === "", keywords: after === "" ? ["DISTINCT", "CASE"] : ["CASE"], functions: "all" });
  }

  switch (clause) {
    case "":
      return done ? NOTHING : slot({ keywords: START_KEYWORDS, opens: true });
    case "EXPLAIN":
      return must("SELECT", "ANALYZE", "INSERT INTO", "UPDATE", "DELETE FROM", "WITH");
    case "INSERT":
      return must("INTO");
    case "DELETE":
      return must("FROM");
    case "CREATE":
      return must("TABLE", "INDEX", "UNIQUE INDEX", "VIEW", "SCHEMA");
    case "ALTER": case "DROP":
      return must("TABLE", "VIEW", "INDEX", "SCHEMA");
    case "INDEXED":
      return done ? may("USING", "WHERE") : slot({ relations: true, opens: true });
    case "TRUNCATE":
      return done ? NOTHING : slot({ relations: true, keywords: ["TABLE"], opens: true });
    case "WITH":
      if (after === "QUERY") return must("SELECT", "INSERT INTO", "UPDATE", "DELETE FROM");
      return done && after !== "AS" ? must("AS") : NOTHING;
    case "UNION":
      return after === "ALL" ? must("SELECT") : must("SELECT", "ALL");
    case "JOINING":
      return must("JOIN", "OUTER JOIN");
    case "GROUP": case "ORDER":
      return must("BY");
    case "SELECT": {
      if (after === "TOP") return NOTHING;
      if (after === "*" || (done && after === "*")) return must("FROM");
      if (!done) {
        const first = top.names === 0 && after === "";
        return value({ star: after === "" || after === "," || after === "DISTINCT", keywords: [...(first ? ["DISTINCT", ...(dialect.top ? ["TOP"] : [])] : []), "CASE"] });
      }
      return may("FROM", "AS", ...(after === "CLOSED" ? ["OVER"] : []));
    }
    case "UPDATE":
      return done ? slot({ keywords: ["SET"], opens: true }) : slot({ relations: true, opens: true });
    case "INTO":
      if (!done) return slot({ relations: true, opens: true });
      return must("VALUES", "SELECT");
    case "TABLE": case "REFERENCES": {
      if (!done) {
        if (top.verb === "CREATE") return after === "NOT" ? must("EXISTS") : may("IF NOT EXISTS");
        return slot({ relations: true, keywords: top.verb === "DROP" ? ["IF EXISTS"] : [], opens: true });
      }
      if (top.verb === "ALTER") {
        if (top.names === 1 && after === "") return must("ADD COLUMN", "DROP COLUMN", "ALTER COLUMN", "RENAME COLUMN", "RENAME TO", "ADD CONSTRAINT");
        return slot({ columns: true });
      }
      if (top.verb === "DROP") return may("CASCADE", "RESTRICT");
      return top.verb === "CREATE" ? may("AS") : NOTHING;
    }
    case "FROM":
      if (!done) return slot({ relations: true, opens: true });
      if (top.verb === "DELETE") return may("WHERE", ...(dialect.returning ? ["USING"] : []), ...returning);
      return may("WHERE", ...joinWords, ...tail, ...(top.names === 1 ? ["AS"] : []));
    case "JOIN":
      if (!done) return slot({ relations: true, opens: true });
      return slot({ keywords: ["ON", "USING", ...(top.names === 1 ? ["AS"] : [])], joins: true, opens: true });
    case "USING":
      return done ? may("WHERE", ...joinWords, ...tail) : NOTHING;
    case "WHERE": case "ON": case "HAVING": {
      if (after === "IS") return must("NULL", "NOT NULL", "TRUE", "FALSE");
      if (after === "IS NOT") return must("NULL", "TRUE", "FALSE");
      if (after === "NOT" && done) return must("IN", "LIKE", ...(dialect.ilike ? ["ILIKE"] : []), "BETWEEN");
      if (after === "EXISTS" || after === "IN") return NOTHING;
      if (!done) {
        const functions = clause === "HAVING" ? "aggregatesFirst" : "plain";
        if (after === "LIKE" || after === "ILIKE") return slot({ columns: true, functions });
        if (top.compared) return value({ functions, keywords: ["NULL", "TRUE", "FALSE", "CASE"] });
        return value({ functions, joins: clause === "ON" && after === "", keywords: after === "NOT" ? ["EXISTS"] : [...(top.nested && !after ? ["SELECT"] : []), "NOT", "EXISTS", "CASE"] });
      }
      const rest = clause === "ON" ? ["WHERE", ...joinWords, ...tail] : clause === "WHERE" ? (top.verb === "SELECT" ? tail : returning) : tail.slice(1);
      return top.compared ? may("AND", "OR", ...rest) : comparison([], dialect);
    }
    case "GROUP BY":
      if (!done) return value({ aliases: true, functions: "plain" });
      return may("HAVING", ...tail.slice(1));
    case "ORDER BY":
      if (!done) return value({ aliases: true, keywords: ["CASE"] });
      return may(...(after === "SORTED" ? [] : ["ASC", "DESC"]), "NULLS LAST", "NULLS FIRST", ...dialect.limit);
    case "SET":
      if (!done && !top.compared) return slot({ columns: true, opens: true });
      if (!done) return value({ functions: "plain", keywords: ["NULL", "DEFAULT", "CASE"] });
      return top.compared ? may("WHERE", ...(dialect.returning ? ["FROM"] : []), ...returning) : NOTHING;
    case "RETURNING":
      return done ? NOTHING : value({ star: true, functions: "plain" });
    case "VALUES":
      return done ? may(...(dialect.conflict ? [dialect.conflict] : []), ...returning) : NOTHING;
    case "CONFLICT":
      return may("DO NOTHING", "DO UPDATE SET");
    case "DO":
      return must("SET");
    case "LIMIT": case "FETCH":
      return done ? may("OFFSET") : NOTHING;
    case "OFFSET":
      return done && dialect.top ? may("ROWS FETCH NEXT") : NOTHING;
    case "EXPR":
      if (!done) return value({ keywords: ["SELECT", "NOT", "CASE"] });
      return may("AND", "OR");
    default:
      return NOTHING;
  }
}

function comparison(first: string[], dialect: SqlDialect): SqlSlot {
  return { ...NOTHING, opens: true, keywords: [...COMPARISONS, "IN", "LIKE", ...(dialect.ilike ? ["ILIKE"] : []), "BETWEEN", "IS NULL", "IS NOT NULL", "NOT IN", "NOT LIKE", ...first] };
}

// ---------------------------------------------------------------------------

const AGGREGATES = ["COUNT", "SUM", "AVG", "MIN", "MAX"];
const PLAIN = ["COALESCE", "LOWER", "UPPER", "TRIM", "ROUND", "ABS", "NULLIF", "CAST", "CONCAT", "REPLACE"];

/** The functions worth offering on an engine, the most used first. */
export function functionsOf(kind: DbKind, which: SqlSlot["functions"]): string[] {
  if (which === "none") return [];
  const postgres = ["NOW", "LENGTH", "SUBSTRING", "DATE_TRUNC", "EXTRACT", "TO_CHAR"];
  const own: Partial<Record<DbKind, [aggregates: string[], plain: string[]]>> = {
    postgres: [["STRING_AGG", "ARRAY_AGG"], postgres],
    supabase: [["STRING_AGG", "ARRAY_AGG"], postgres],
    mysql: [["GROUP_CONCAT"], ["NOW", "LENGTH", "SUBSTRING", "DATE_FORMAT", "DATEDIFF", "IFNULL"]],
    mariadb: [["GROUP_CONCAT"], ["NOW", "LENGTH", "SUBSTRING", "DATE_FORMAT", "DATEDIFF", "IFNULL"]],
    sqlite: [["GROUP_CONCAT"], ["LENGTH", "SUBSTR", "DATE", "DATETIME", "STRFTIME", "IFNULL"]],
    sqlserver: [["STRING_AGG"], ["GETDATE", "LEN", "SUBSTRING", "DATEADD", "DATEDIFF", "ISNULL", "CONVERT"]],
    oracle: [["LISTAGG"], ["NVL", "LENGTH", "SUBSTR", "TO_CHAR", "TO_DATE", "TRUNC"]],
    iris: [[], ["LENGTH", "SUBSTRING", "GETDATE", "DATEADD", "DATEDIFF", "NVL"]],
  };
  const [more, plain] = own[kind] ?? [[], ["LENGTH", "SUBSTRING"]];
  const aggregates = [...AGGREGATES, ...more];
  const rest = [...PLAIN, ...plain];
  if (which === "plain") return rest;
  return which === "aggregatesFirst" ? [...aggregates, ...rest] : [...aggregates, ...rest, "ROW_NUMBER"];
}

/** Bare words an engine would read as something else: they need quoting to be a name. */
const NEEDS_QUOTES = new Set(
  "select from where user order group table column to desc asc end default check limit offset all and or not null primary references unique using when then case else with grant in is like join left right full inner cross on as by having union into values set create distinct any some between exists for".split(" "),
);

/** Whether a name has to be quoted to mean itself: it has a space, or a case the engine folds away. */
export function needsQuotes(name: string, kind: DbKind): boolean {
  if (NEEDS_QUOTES.has(name.toLowerCase())) return true;
  if (kind === "postgres" || kind === "supabase") return !/^[a-z_][a-z0-9_$]*$/.test(name);
  if (kind === "oracle") return !/^[A-Z][A-Z0-9_$#]*$/.test(name);
  return !/^[A-Za-z_][\w$]*$/.test(name);
}
