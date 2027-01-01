import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** The little of Cloudflare's database that is used here, on top of the same SQLite. */
export function openDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  const folder = new URL("../../site/migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) sqlite.exec(readFileSync(new URL(file, folder), "utf8"));
  const prepare = (sql: string) => ({
    bind: (...values: (string | number)[]) => ({
      run: () => sqlite.prepare(sql).run(...values),
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
    }),
  });
  const batch = async (statements: { run: () => void }[]) => statements.forEach((statement) => statement.run());
  return { sqlite, database: { prepare, batch } as never };
}
