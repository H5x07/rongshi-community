import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { hashSync } from "bcryptjs";
import { db } from "../../lib/db";
import { users } from "../../lib/db/schema";
if (!process.env.DATABASE_URL?.includes("archive-smoke-")) throw new Error("Isolated fixture DB required");
migrate(db, { migrationsFolder: "./drizzle" });
const now = new Date();
db.insert(users).values({ username: "archive_smoke", passwordHash: hashSync("archive-smoke-only", 10), createdAt: now, updatedAt: now }).run();
db.$client.close();
