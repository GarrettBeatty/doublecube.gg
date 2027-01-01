export interface LogEntry {
  id: number;
  at: number;
  action: string;
  target: string;
  outcome: string;
  details: string;
}

/** What an action changed, for the log. Enough to put a name back by hand. */
export type Details = Record<string, string | number | boolean | string[]>;

/**
 * Notes an action before doing it, and how it went afterwards. When it can't be noted, it isn't done. An entry that
 * still says "started" later on was interrupted, and may or may not have happened.
 */
export async function logged<T extends Details>(
  database: D1Database,
  now: number,
  action: string,
  target: string,
  before: Details,
  run: () => Promise<T>,
): Promise<T> {
  const id = await database
    .prepare("INSERT INTO admin_log (at, action, target, outcome, details) VALUES (?, ?, ?, 'started', ?) RETURNING id")
    .bind(Math.floor(now / 1000), action, target, JSON.stringify(before))
    .first<number>("id");
  const finish = (outcome: string, details: Details) =>
    database.prepare("UPDATE admin_log SET outcome = ?, details = ? WHERE id = ?").bind(outcome, JSON.stringify(details), id).run();
  try {
    const after = await run();
    await finish("done", { ...before, ...after });
    return after;
  } catch (error) {
    await finish("failed", before);
    throw error;
  }
}

export async function readLog(database: D1Database): Promise<LogEntry[]> {
  return (await database.prepare("SELECT * FROM admin_log ORDER BY id DESC LIMIT 100").all<LogEntry>()).results;
}
