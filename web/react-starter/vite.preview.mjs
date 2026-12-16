import { defineConfig } from "vite";

export default defineConfig({
  // Library mode preserves process.env by default; exclude React's dev build.
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: ".wlc-preview",
    minify: true,
    lib: {
      entry: "src/main.jsx",
      name: "WorkspaceApp",
      formats: ["iife"],
      fileName: () => "app.js",
      cssFileName: "app",
    },
  },
});
