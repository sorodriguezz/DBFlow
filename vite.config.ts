import type { Plugin } from "vite";
import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// @ts-expect-error process is a nodejs global
const env = process.env as Record<string, string | undefined>;

/**
 * Fails the build when two chunks import each other, or when the entry reaches the editor.
 *
 * The first is a blank window: one of the two runs against the other's uninitialised bindings, and
 * nothing warns about it. The second is Monaco fetched, parsed and run on every launch.
 */
function assertChunks(): Plugin {
  return {
    name: "assert-chunks",
    apply: "build",
    generateBundle(_options, bundle) {
      const importsOf = new Map<string, string[]>();
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type === "chunk") importsOf.set(fileName, output.imports);
      }
      const done = new Set<string>();
      const stack: string[] = [];
      const walk = (chunk: string) => {
        if (done.has(chunk)) return;
        if (stack.includes(chunk)) {
          this.error(`Chunk cycle: ${[...stack.slice(stack.indexOf(chunk)), chunk].join(" → ")}. Give the shared modules a home in manualChunks.`);
        }
        stack.push(chunk);
        for (const next of importsOf.get(chunk) ?? []) walk(next);
        stack.pop();
        done.add(chunk);
      };
      for (const chunk of importsOf.keys()) walk(chunk);

      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== "chunk" || !output.isEntry) continue;
        const seen = new Set([fileName]);
        for (const chunk of seen) {
          if (/(^|\/)monaco(Setup)?-[^/]*\.js$/.test(chunk)) this.error(`The entry statically reaches the editor through ${chunk}. Import it lazily.`);
          for (const next of importsOf.get(chunk) ?? []) seen.add(next);
        }
      }
    },
  };
}

/** What the consoles, the definitions and the documents are written in — see `lib/monacoSetup`. */
const EDITOR_LANGUAGES = ["sql", "javascript", "shell"];

/**
 * Leaves out the languages the editor is never opened on. Monaco's entry registers eighty and starts
 * a service for three of them; TypeScript's alone is a 7 MB worker in every installer.
 */
function onlyUsedLanguages(): Plugin {
  return {
    name: "only-used-languages",
    apply: "build",
    transform(code, id) {
      if (!/\/monaco-editor\/esm\/vs\/(index|editor\/editor\.main)\.js$/.test(id)) return;
      let dropped = 0;
      const kept = code
        .replace(/^import '[./]+languages\/definitions\/([\w-]+)\/register\.js';$/gm, (line, name: string) => (EDITOR_LANGUAGES.includes(name) ? line : (dropped++, "")))
        .replace(/^import \* as (\w+) from '[./]+languages\/features\/(?:css|html|typescript)\/register\.js';\nexport \{ \1 as \w+ \};$/gm, () => (dropped++, ""));
      if (dropped < 70) this.error("Monaco's entry has another shape: `onlyUsedLanguages` no longer matches it.");
      return { code: kept, map: null };
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), onlyUsedLanguages(), assertChunks()],
  // Vite's screen clearing would hide the Rust errors printed next to it.
  clearScreen: false,
  server: {
    // Tauri expects this port; see `devUrl` in tauri.conf.json.
    port: 1430,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    chunkSizeWarningLimit: 1000,
    // Tauri packages whatever is in `dist`.
    sourcemap: Boolean(env.TAURI_ENV_DEBUG),
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          // Every chunk with a dynamic import needs these: left alone, Rollup may file them beside
          // Monaco and make the entry load the editor to get one function.
          if (id.includes("vite/preload-helper") || id.includes("commonjsHelpers")) return "vendor";
          const file = id.replace(/\0/g, "").replace(/^commonjs-[a-z]+:/, "").replace(/\?.*$/, "");
          if (!file.includes("node_modules")) return;
          if (file.includes("/monaco-editor/") || file.includes("/@monaco-editor/")) return "monaco";
          if (/\/node_modules\/(react|react-dom|scheduler|zustand)\//.test(file)) return "vendor";
          return;
        },
      },
    },
  },
  test: { exclude: [...configDefaults.exclude, "src-tauri/**"] },
});
