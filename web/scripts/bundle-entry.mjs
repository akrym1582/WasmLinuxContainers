// Web extension hosts supply only "vscode" to CommonJS require.
import { build } from "vite";
import { fileURLToPath } from "node:url";
export async function bundleEntry(outDir) {
  await build({
    configFile: false,
    publicDir: false,
    build: {
      outDir,
      emptyOutDir: false,
      target: "es2022",
      minify: false,
      lib: {
        entry: fileURLToPath(new URL("../../src/browser.ts", import.meta.url)),
        formats: ["cjs"],
        fileName: () => "browser.js",
      },
      rolldownOptions: { external: ["vscode"], output: { exports: "named" } },
    },
  });
}
