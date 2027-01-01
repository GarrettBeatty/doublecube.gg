import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  // The tests run the same code on Node.js, without Cloudflare's runtime.
  plugins: process.env.VITEST ? [] : [cloudflare({ persistState: { path: "../site/.cloudflare/state" } })],
});
