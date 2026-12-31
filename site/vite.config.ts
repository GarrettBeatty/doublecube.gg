import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// The files to publish are gathered in public/ by prepare.mjs, and copied as they are.
export default defineConfig({ plugins: [cloudflare()] });
