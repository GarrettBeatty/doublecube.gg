import { defineConfig } from "vitest/config";

// The online tests play whole games of random length, which can take longer than the usual 5 seconds on Cloudflare's
// local runtime. The release allows more against the real sites, with --testTimeout.
export default defineConfig({ test: { testTimeout: 30_000 } });
