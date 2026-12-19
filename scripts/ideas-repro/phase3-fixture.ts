import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { db } from "../../lib/db";
import { users } from "../../lib/db/schema";
import { createIdea, readIdea, saveIdeaGraph, saveAiCredential } from "../../lib/ideas";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import Database from "better-sqlite3";
import { decryptAiKey } from "../../lib/ai-crypto";
migrate(db, { migrationsFolder: "./drizzle" });
const now = new Date();
db.insert(users).values({ id: 1, username: "phase3-test", passwordHash: "test", createdAt: now, updatedAt: now }).run();
const id = createIdea(1, "社区技能交流活动");
const graph = readIdea(id, 1)!.graph, root = graph.nodes[0];
for (let i = 1; i <= 4; i++) graph.nodes.push({ ...root, id: String(-i), kind: "idea", body: `分支${i}`, x: i * 250, y: i * 100 });
graph.edges = [
  { id: "-1", source: root.id, target: "-1", kind: "tree", label: "包含", aiGenerated: false },
  { id: "-2", source: "-1", target: "-2", kind: "tree", label: "包含", aiGenerated: false },
  { id: "-3", source: root.id, target: "-3", kind: "tree", label: "包含", aiGenerated: false },
  { id: "-4", source: "-1", target: "-3", kind: "link", label: "支持", aiGenerated: false },
  { id: "-5", source: "-2", target: "-3", kind: "link", label: "依赖", aiGenerated: false },
];
saveIdeaGraph(id, 1, graph);
if (process.env.PHASE3_REAL_AI) {
  const env = parse(readFileSync(".env.local"));
  const source = new Database(env.DATABASE_URL || "./data/rongshi.db", { readonly: true });
  try {
    const exists = source.prepare("SELECT name FROM sqlite_master WHERE name='user_ai_credentials'").get();
    const credential = exists ? source.prepare("SELECT base_url, model, key_cipher FROM user_ai_credentials WHERE user_id=1 AND is_default=1").get() as { base_url: string; model: string; key_cipher: string } | undefined : undefined;
    if (!credential || !env.AI_CONFIG_SECRET) throw new Error("REAL_UPSTREAM_BLOCKED: no default credential for user 1 or missing AI_CONFIG_SECRET");
    process.env.AI_CONFIG_SECRET = env.AI_CONFIG_SECRET;
    const key = decryptAiKey(credential.key_cipher);
    // Re-encrypt only in the isolated fixture; never print or modify source credentials.
    process.env.AI_CONFIG_SECRET = "phase3-isolated-test-secret-".repeat(3);
    saveAiCredential(1, { label: "real-test", baseUrl: credential.base_url, model: credential.model, key });
    console.log("REAL_UPSTREAM_READY");
  } finally { source.close(); }
} else if (process.env.PHASE3_MOCK_URL) {
  saveAiCredential(1, { label: "mock", baseUrl: process.env.PHASE3_MOCK_URL, model: "mock", key: "phase3-mock-key" });
}
db.$client.close();
