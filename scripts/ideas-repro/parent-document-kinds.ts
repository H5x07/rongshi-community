// Parent-side check: document generation only writes the requested kinds.
// Isolated temp SQLite + local HTTP mock; no real credentials or network.
import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";

const directory = mkdtempSync(join(process.env.LOCALAPPDATA!, "Temp", "doc-kinds-"));
const key = "sk-mock-doc-kinds-1234";
const original = { DATABASE_URL: process.env.DATABASE_URL, AI_CONFIG_SECRET: process.env.AI_CONFIG_SECRET };
let close: (() => void) | undefined;

const reply = {
  charter: { title: "立项书", bodyMd: "# 背景\n待确认" },
  prd: { title: "需求文档", bodyMd: "# 目标\n待确认" },
  suggestion: "立项建议正文",
  intro: { title: "介绍书", bodyMd: "{{NODE_BODIES}}，这就是这个想法的来龙去脉。" },
};

const server = createServer(async (req, res) => {
  let body = ""; for await (const chunk of req) body += chunk;
  const payload = JSON.parse(body);
  const context = JSON.parse(payload.messages[1].content);
  const rendered = JSON.parse(JSON.stringify(reply).replaceAll("{{NODE_BODIES}}", context.nodes.map((n: { body: string }) => n.body).join("；")));
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(rendered) } }] }));
});

async function main() {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  process.env.DATABASE_URL = join(directory, "fixture.db");
  process.env.AI_CONFIG_SECRET = "doc-kinds-test-secret-".repeat(4);
  const sqlite = new Database(process.env.DATABASE_URL);
  migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" }); sqlite.close();
  const { db } = await import("../../lib/db"); close = () => db.$client.close();
  const s = await import("../../lib/db/schema"), ideas = await import("../../lib/ideas"), ai = await import("../../lib/ai-actions");
  const now = new Date();
  const owner = db.insert(s.users).values({ username: "doc-owner", passwordHash: "test", createdAt: now, updatedAt: now }).returning().get();
  const id = ideas.createIdea(owner.id, "文档类型");
  const graph = ideas.readIdea(id, owner.id)!.graph;
  for (let i = 1; i <= 3; i++) graph.nodes.push({ ...graph.nodes[0], id: String(-i), kind: "idea", body: `内容${i}` });
  ideas.saveIdeaGraph(id, owner.id, graph);
  ideas.saveAiCredential(owner.id, { label: "mock", baseUrl: `http://127.0.0.1:${address.port}/v1/`, model: "mock-model", key });

  const rows = (kind: string) => db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, id)).all().filter((row) => row.kind === kind).length;
  const run = (kinds?: string[]) => ai.runAiAction(id, owner.id, { action: "document", ...(kinds ? { kinds } : {}) });

  // Only the intro: one document, no charter/prd/suggestion rows.
  const introOnly = await run(["intro"]);
  assert.deepEqual((introOnly as { documents: { kind: string }[] }).documents.map((doc) => doc.kind), ["intro"]);
  assert.equal(rows("intro"), 1); assert.equal(rows("charter"), 0); assert.equal(rows("prd"), 0); assert.equal(rows("suggestion"), 0);

  // Two kinds, duplicates collapsed.
  const two = await run(["charter", "suggestion", "charter"]);
  assert.deepEqual((two as { documents: { kind: string }[] }).documents.map((doc) => doc.kind), ["charter", "suggestion"]);
  assert.equal(rows("charter"), 1); assert.equal(rows("suggestion"), 1); assert.equal(rows("prd"), 0); assert.equal(rows("intro"), 1);

  // Legacy call without kinds still writes all four.
  const all = await run();
  assert.deepEqual((all as { documents: { kind: string }[] }).documents.map((doc) => doc.kind), ["charter", "prd", "suggestion", "intro"]);
  // intro:1 + all:1 = 2; charter/suggestion: first + all = 2; prd only from all = 1.
  for (const [kind, count] of [["charter", 2], ["prd", 1], ["suggestion", 2], ["intro", 2]] as const) assert.equal(rows(kind), count, kind);

  // Invalid selections are rejected before any write.
  for (const kinds of [[], ["bogus"], [1], "intro"]) {
    const before = db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, id)).all().length;
    await assert.rejects(() => run(kinds as never), /生成类型无效|请求内容无效/);
    assert.equal(db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, id)).all().length, before);
  }

  console.log("PASS document kinds: intro-only writes 1; two kinds deduped; no-kinds keeps all 4; invalid selections rejected with zero writes");
}

main().finally(async () => {
  if (close) close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const [k, v] of Object.entries(original)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}).catch((error) => { console.error(error); process.exitCode = 1; });
