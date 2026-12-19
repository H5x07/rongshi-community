import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { db } from "../../lib/db";
import { users } from "../../lib/db/schema";
import { createIdea } from "../../lib/ideas";
migrate(db, { migrationsFolder: "./drizzle" });
const now = new Date();
db.insert(users).values({ id: 1, username: "canvas-test", passwordHash: "test", createdAt: now, updatedAt: now }).run();
console.log({ ideaId: createIdea(1, "Blank canvas reproduction") });
db.$client.close();
