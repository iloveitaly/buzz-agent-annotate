import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

await build({
  entryPoints: [resolve(root, "src/index.ts")],
  outfile: resolve(root, "plugin.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: ["es2022"],
  legalComments: "none",
  logLevel: "info",
});

// Verify Buzz API v1 rule: single self-contained ES module with no runtime imports.
const output = readFileSync(resolve(root, "plugin.js"), "utf8");
if (/^\s*import\s+/m.test(output)) {
  throw new Error("plugin.js must not contain runtime import statements");
}
if (!/export\s*\{[^}]*\bapply\b[^}]*\}/.test(output) && !/export\s+(?:async\s+)?function\s+apply\b/.test(output)) {
  throw new Error("plugin.js must export apply(ctx)");
}
if (!/export\s*\{[^}]*\binject\b[^}]*\}/.test(output) && !/export\s+const\s+inject\b/.test(output)) {
  throw new Error("plugin.js must export inject");
}
