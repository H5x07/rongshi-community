import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
const dir = mkdtempSync(join(tmpdir(), "rongshi-full-migrate-"));
const sqlite = new Database(join(dir, "fixture.db"));
try { migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" }); assert.deepEqual(sqlite.pragma("foreign_key_check"), []); for (const name of ["task_updates", "task_comments", "proposal_comments"]) assert(sqlite.prepare("select name from sqlite_master where type='table' and name=?").get(name)); migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" }); console.log("Full temporary database migration passed (all journal entries, idempotence, foreign keys, interaction tables)"); } finally { sqlite.close(); rmSync(dir, { recursive: true, force: true }); }
