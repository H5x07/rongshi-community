// Custom SQL triggers do not change Drizzle's table snapshot. Keep the
// custom migration's snapshot linked to the generated interaction schema.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
const source = JSON.parse(readFileSync("drizzle/meta/0012_snapshot.json", "utf8"));
if (!existsSync("drizzle/meta/0013_snapshot.json")) writeFileSync("drizzle/meta/0013_snapshot.json", JSON.stringify({ ...source, id: randomUUID(), prevId: source.id }, null, 2) + "\n");
console.log("Custom event migration snapshot linked to generated interaction schema");
