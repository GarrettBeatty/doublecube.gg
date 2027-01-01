// Puts an earlier version of doublecube.gg back: npm run roll-back -- <version ID>
// To see the versions: npx cf workers deployments list --worker doublecube
// It changes the code only. What is stored stays as the newer version left it.
import { spawnSync } from "node:child_process";

const version = process.argv[2] ?? "";
if (!/^[0-9a-f-]{36}$/.test(version)) {
  console.error("Which version? Give its ID.");
  process.exit(1);
}
const versions = JSON.stringify([{ version_id: version, percentage: 100 }]);
const { status } = spawnSync(
  "npx",
  ["cf", "workers", "deployments", "create", "--worker", "doublecube", "--strategy", "percentage", "--versions", versions, ...process.argv.slice(3)],
  { stdio: "inherit" },
);
process.exit(status ?? 1);
