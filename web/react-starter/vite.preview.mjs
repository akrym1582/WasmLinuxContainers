import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: ".wlc-preview",
    lib: {
      entry: "src/main.jsx",
      name: "WorkspaceApp",
      formats: ["iife"],
      fileName: () => "app.js",
      cssFileName: "app",
    },
  },
});
