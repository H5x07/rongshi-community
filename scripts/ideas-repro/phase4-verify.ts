import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { verifyPhase4 } from "./phase4-assertions";

async function main() {
  const directory = mkdtempSync(join(process.env.LOCALAPPDATA!, "Temp/opencode/phase4-verify-"));
  let reply: unknown, close: (() => void) | undefined;
  const server = createServer(async (req, res) => {
    for await (const _ of req) { /* Drain mock request. */ }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); assert.ok(address && typeof address !== "string");
    process.env.DATABASE_URL = join(directory, "fixture.db");
    process.env.AI_CONFIG_SECRET = "phase4-isolated-test-secret-".repeat(3);
    process.env.UI_PREVIEW_USER_ID = "1";
    const { db } = await import("../../lib/db"); close = () => db.$client.close();
    migrate(db, { migrationsFolder: "./drizzle" });
    const s = await import("../../lib/db/schema"), ideas = await import("../../lib/ideas");
    const route = await import("../../app/api/ideas/[id]/ai/route"), data = await import("../../app/ideas/[id]/data/route");
    db.insert(s.users).values({ id: 1, username: "phase4-owner", passwordHash: "test", createdAt: new Date(), updatedAt: new Date() }).run();
    ideas.saveAiCredential(1, { label: "mock", baseUrl: `http://127.0.0.1:${address.port}/v1`, model: "mock", key: "phase4-mock" });
    const request = async (method: "GET" | "POST", id: number, body?: object, promote = false) => {
      const req = new Request(`http://localhost/${promote ? "ideas" : "api/ideas"}/${id}/${promote ? "data" : "ai"}`, { method, headers: { origin: "http://localhost", "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
      const response = await (promote ? data.POST : method === "GET" ? route.GET : route.POST)(req, { params: Promise.resolve({ id: String(id) }) });
      return { status: response.status, body: await response.json() };
    };
    await verifyPhase4({ assert, db, s, ideas, ownerId: 1, post: (body, id = 1) => request("POST", id, body), get: (id = 1) => request("GET", id), promote: (id, project, documents) => request("POST", id, { action: "promote", project, documents }, true), setReply: (value) => { reply = value; }, pass: (message) => console.log(`PASS ${message}`) });
    console.log("Phase4 verification passed (isolated migrated SQLite; local mock; no real model)");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    close?.();
    rmSync(directory, { recursive: true, force: true });
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
