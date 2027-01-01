// Lists what the live match server logged in the last day: npm run errors [-- hours]
// For staging: WORKER=doublecube-staging npm run errors
// It logs problems only, crashes in players' browsers included, so an empty list is good news. Needs npx cf auth login.
import { spawnSync } from "node:child_process";

const hours = Number(process.argv[2] ?? 24);
const to = Date.now();
const body = {
  queryId: "recent-errors",
  view: "events",
  limit: 50,
  timeframe: { from: to - hours * 3_600_000, to },
  parameters: {
    datasets: ["cloudflare-workers"],
    filters: [{ key: "$metadata.service", operation: "eq", type: "string", value: process.env.WORKER ?? "doublecube" }],
  },
};
const { status, stdout } = spawnSync("npx", ["cf", "o11y", "telemetry", "query", "--body", JSON.stringify(body)], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
if (status !== 0) {
  console.error(stdout);
  process.exit(1);
}
const events = JSON.parse(stdout).events?.events ?? [];
for (const { timestamp, $metadata } of events) console.log(new Date(timestamp).toISOString(), $metadata?.level ?? "", $metadata?.error ?? $metadata?.message ?? "");
console.log(`${events.length} entries in the last ${hours} hours.`);
