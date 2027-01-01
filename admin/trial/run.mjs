// Tries the dashboard's actions on a real match: npm run try, or npm run try -- --local
// It publishes a copy that only reaches staging and only accepts a key made here, and deletes that copy afterwards.
// With --local it starts both parts on this computer instead. Apply the migrations there first, see README.md.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exportJWK, generateKeyPair } from "jose";

const here = fileURLToPath(new URL("..", import.meta.url));
const isLocal = process.argv.includes("--local");
const WORKER = "doublecube-admin-trial";

const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
const keys = JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), kid: "trial", alg: "RS256", use: "sig" }] });
const folder = mkdtempSync(path.join(tmpdir(), "doublecube-trial-"));
const running = [];
let failed = true;

function run(command, args, env = {}) {
  const { status } = spawnSync(command, args, { cwd: here, stdio: "inherit", env: { ...process.env, ...env } });
  if (status !== 0) throw new Error(`${command} ${args[0]} failed.`);
}

/** One after the other, because they share their stored data and would trip over each other while starting. */
async function startServer(cwd, mode, port, env = {}) {
  const server = spawn("node", ["node_modules/vite/bin/vite.js", "--mode", mode, "--port", port, "--strictPort"], {
    cwd,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, ...env },
  });
  running.push(server);
  const address = `http://localhost:${port}`;
  for (let tries = 0; tries < 150; tries++) {
    if (server.exitCode !== null) break;
    if (await fetch(address).catch(() => null)) return address;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`The server on port ${port} didn't start.`);
}

try {
  let site = "https://doublecube-staging.beatty.workers.dev";
  let dashboard = `https://${WORKER}.beatty.workers.dev`;
  if (isLocal) {
    site = await startServer(path.join(here, "../site"), "staging", "5298");
    dashboard = await startServer(here, "trial", "5297", { TRIAL_KEYS: keys });
  } else {
    const secrets = path.join(folder, "secrets.json");
    writeFileSync(secrets, JSON.stringify({ TRIAL_KEYS: keys }));
    run("npx", ["cf", "deploy", "--mode", "trial", "--secrets-file", secrets]);
  }
  run("npx", ["vitest", "run", "trial"], {
    TRIAL_DASHBOARD: dashboard,
    TRIAL_SITE: site,
    TRIAL_PRIVATE_KEY: JSON.stringify(await exportJWK(privateKey)),
  });
  failed = false;
} catch (error) {
  console.error(error.message);
} finally {
  for (const server of running) server.kill();
  rmSync(folder, { recursive: true, force: true });
  if (!isLocal) {
    const { status } = spawnSync("npx", ["cf", "workers", "delete", WORKER, "--force"], { cwd: here, stdio: "inherit" });
    if (status !== 0) console.error(`Couldn't delete ${WORKER}. Delete it by hand.`);
  }
}
process.exit(failed ? 1 : 0);
