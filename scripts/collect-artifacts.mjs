// Gathers what `tauri build` left for one target, and refuses it when it isn't what it says.
//
//   node scripts/collect-artifacts.mjs --target <triple> --out <dir> [--from <target dir>]
//   node scripts/collect-artifacts.mjs --target <triple> --installed <dir>
//
// The architecture is read from the executable's own header, so no `lipo`, `readelf` or `dumpbin`
// is needed and an x64 build can't pass for an ARM64 one. The JDBC bridge must be inside.

import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BRIDGE = "dbflow-jdbc-bridge.jar";
const args = Object.fromEntries(process.argv.slice(2).flatMap((arg, at, all) => (arg.startsWith("--") ? [[arg.slice(2), all[at + 1]]] : [])));
const { target, out, installed } = args;
const fail = (message) => {
  console.error(`✗ ${message}`);
  process.exit(1);
};
if (!target || (!out && !installed)) fail("--target and either --out or --installed are needed");

const wanted = target.startsWith("aarch64") ? "arm64" : "x64";
const system = target.includes("apple") ? "macos" : target.includes("windows") ? "windows" : "linux";

/** The architectures an executable is for, from its header. */
function architectures(file) {
  const head = Buffer.alloc(4096);
  readSync(openSync(file, "r"), head, 0, head.length, 0);
  const macho = (type) => ({ 0x0100000c: "arm64", 0x01000007: "x64" })[type] ?? `mach-o ${type}`;
  if (head.readUInt32LE(0) === 0xfeedfacf) return [macho(head.readUInt32LE(4))];
  if (head.readUInt32BE(0) === 0xcafebabe) return Array.from({ length: head.readUInt32BE(4) }, (_, at) => macho(head.readUInt32BE(8 + at * 20)));
  if (head.readUInt32BE(0) === 0x7f454c46) return [{ 0xb7: "arm64", 0x3e: "x64" }[head.readUInt16LE(18)] ?? "elf ?"];
  if (head.toString("latin1", 0, 2) === "MZ") return [{ 0xaa64: "arm64", 0x8664: "x64", 0x014c: "x86" }[head.readUInt16LE(head.readUInt32LE(60) + 4)] ?? "pe ?"];
  return ["unknown"];
}

function check(file) {
  if (!existsSync(file)) fail(`${file} is missing`);
  const found = architectures(file);
  if (found.length !== 1 || found[0] !== wanted) fail(`${file} is ${found.join("+")}, not ${wanted}`);
  console.log(`✓ ${basename(file)}: ${found[0]}`);
}

function needsBridge(present, where) {
  if (!present) fail(`${where} has no ${BRIDGE}: JDBC connections would not work`);
  console.log(`✓ ${where}: ${BRIDGE}`);
}

if (installed) {
  check(join(installed, "dbflow.exe"));
  needsBridge(existsSync(join(installed, "jdbc", BRIDGE)), installed);
  process.exit(0);
}

const base = resolve(args.from ?? process.env.CARGO_TARGET_DIR ?? join(ROOT, "src-tauri", "target"));
const release = [join(base, target, "release"), join(base, "release")].find((dir) => existsSync(join(dir, "bundle"))) ?? fail(`nothing was bundled under ${base}`);
check(join(release, system === "windows" ? "dbflow.exe" : "dbflow"));

const inBundle = (kind, ending) => {
  const dir = join(release, "bundle", kind);
  return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(ending)).map((name) => join(dir, name)) : [];
};
const found = { macos: [...inBundle("dmg", ".dmg")], linux: [...inBundle("deb", ".deb"), ...inBundle("appimage", ".AppImage")], windows: inBundle("nsis", "-setup.exe") }[system];
if (found.length === 0) fail("no installer was made");

if (system === "macos") {
  const app = join(release, "bundle", "macos", "DBFlow.app", "Contents");
  check(join(app, "MacOS", "dbflow"));
  needsBridge(existsSync(join(app, "Resources", "jdbc", BRIDGE)), "DBFlow.app");
}
if (system === "linux") {
  for (const deb of found.filter((file) => file.endsWith(".deb"))) {
    const list = spawnSync("dpkg-deb", ["-c", deb], { encoding: "utf8" });
    if (list.status !== 0) fail(`dpkg-deb could not read ${deb}`);
    needsBridge(list.stdout.includes(`/jdbc/${BRIDGE}`), basename(deb));
  }
  for (const image of found.filter((file) => file.endsWith(".AppImage"))) check(image);
}

if (system === "macos") {
  // The one an installed app updates itself with. It is there when it was asked for (`tauri.release.json`).
  const update = join(release, "bundle", "macos", "DBFlow.app.tar.gz");
  if (existsSync(`${update}.sig`)) found.push(update);
}

const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
mkdirSync(out, { recursive: true });
const sums = found.map((file) => {
  const ending = ["-setup.exe", ".app.tar.gz"].find((one) => file.endsWith(one)) ?? file.slice(file.lastIndexOf("."));
  const name = `DBFlow_${version}_${system}_${wanted}${ending}`;
  copyFileSync(file, join(out, name));
  if (existsSync(`${file}.sig`)) copyFileSync(`${file}.sig`, join(out, `${name}.sig`));
  return `${createHash("sha256").update(readFileSync(file)).digest("hex")}  ${name}`;
});
writeFileSync(join(out, `SHA256SUMS_${system}_${wanted}.txt`), `${sums.join("\n")}\n`);
console.log(sums.join("\n"));
