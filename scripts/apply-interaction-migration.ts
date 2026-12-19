import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { strict as assert } from "node:assert";
async function main() {
 const path = process.env.DATABASE_URL ?? "./data/rongshi.db";
 const sqlite = new Database(path, { fileMustExist: true });
 const tables = ["projects", "project_members", "project_tasks", "votes", "vote_responses", "proposals"];
 const before = tables.map((t) => [t, JSON.stringify(sqlite.prepare(`select * from ${t} order by id`).all())]);
 const backup = `${path}.pre-interactions-${Date.now()}.bak`;
 try { await sqlite.backup(backup); migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" }); for (const [t, rows] of before) assert.equal(JSON.stringify(sqlite.prepare(`select * from ${t} order by id`).all()), rows, `${t} existing rows preserved`); assert.deepEqual(sqlite.pragma("foreign_key_check"), []); console.log(`Real database migrated; existing rows unchanged; backup: ${backup}`); } finally { sqlite.close(); }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
