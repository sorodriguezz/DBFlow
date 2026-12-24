// Opens a built or installed DBFlow twice on a profile of its own and says whether it started,
// kept its data and closed. No network, no account, nothing of the user's.
//   node scripts/smoke.mjs "/Applications/DBFlow.app/Contents/MacOS/dbflow"
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const [executable, ...args] = process.argv.slice(2);
if (!executable || !existsSync(executable)) {
  console.error("Uso: node scripts/smoke.mjs <ejecutable> [argumentos]");
  process.exit(2);
}
const profile = mkdtempSync(join(tmpdir(), "dbflow-smoke-"));
const database = join(profile, "dbflow.db");
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
/** The workspaces the application itself created: its page asks for them, so they mean it is up. */
const workspaces = () => {
  if (!existsSync(database)) return [];
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    return db.prepare("SELECT id FROM workspaces").all().map((one) => one.id);
  } catch {
    return [];
  } finally {
    db.close();
  }
};
async function open(label) {
  const started = Date.now();
  // Only what a desktop gives an application: no Node, pnpm or cargo on the way.
  const env = { ...process.env, DBFLOW_HOME: profile };
  if (process.platform !== "win32") env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
  const child = spawn(executable, args, { env, stdio: ["ignore", "ignore", "pipe"] });
  let errors = "";
  child.stderr.on("data", (chunk) => (errors += chunk));
  const gone = new Promise((done) => child.on("exit", (code, signal) => done({ code, signal })));
  while (workspaces().length === 0) {
    if (child.exitCode !== null) throw new Error(`${label}: se cerró sola (${child.exitCode})\n${errors}`);
    if (Date.now() - started > 40_000) {
      child.kill("SIGKILL");
      throw new Error(`${label}: no llegó a abrir\n${errors}`);
    }
    await pause(50);
  }
  await pause(2_000);
  if (child.exitCode !== null) throw new Error(`${label}: se cerró sola (${child.exitCode})\n${errors}`);
  child.kill();
  await gone;
  console.log(`${label}: abierta y cerrada`);
  return workspaces().join();
}
try {
  const first = await open("primera apertura");
  const second = await open("segunda apertura");
  if (first !== second) throw new Error("los datos no son los mismos al volver a abrir");
  console.log("datos conservados");
} finally {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
