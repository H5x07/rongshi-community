import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { db } from "../../lib/db";
import { users } from "../../lib/db/schema";
import { createIdea, readIdea, saveIdeaGraph, saveAiCredential } from "../../lib/ideas";

try {
  migrate(db, { migrationsFolder: "./drizzle" });
  db.insert(users).values({ id: 1, username: "phase4-browser", passwordHash: "test", createdAt: new Date(), updatedAt: new Date() }).run();
  const id = createIdea(1, "社区技能交流活动");
  const graph = readIdea(id, 1)!.graph;
  for (const [index, body] of ["活动主题：木工与编程", "参与方式：线下交流"].entries()) {
    const nodeId = String(-index - 1);
    graph.nodes.push({ ...graph.nodes[0], id: nodeId, kind: "idea", body, x: 300, y: index * 160 });
    graph.edges.push({ id: nodeId, source: graph.nodes[0].id, target: nodeId, kind: "tree", label: "包含", aiGenerated: false });
  }
  saveIdeaGraph(id, 1, graph);
  if (process.env.PHASE4_MOCK_URL) saveAiCredential(1, { label: "mock", baseUrl: process.env.PHASE4_MOCK_URL, model: "mock", key: "phase4-mock" });
} finally { db.$client.close(); }
