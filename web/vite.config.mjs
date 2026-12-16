import { defineConfig } from "vite";
import { relayPlugin } from "./relay/server.mjs";

const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "X-Content-Type-Options": "nosniff",
};

export default defineConfig({
  base: "./",
  plugins: [relayPlugin(process.env.WLC_RELAY_ALLOW)],
  server: { headers, host: "127.0.0.1" },
  preview: { headers, host: "127.0.0.1" },
});
