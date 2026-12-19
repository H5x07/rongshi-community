import { strict as assert } from "node:assert";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { format } from "node:util";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq } from "drizzle-orm";

async function main() {
  const directory = mkdtempSync(join(process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Temp", "opencode") : process.cwd(), "ai-actions-verify-"));
  const original = { DATABASE_URL: process.env.DATABASE_URL, AI_CONFIG_SECRET: process.env.AI_CONFIG_SECRET, UI_PREVIEW_USER_ID: process.env.UI_PREVIEW_USER_ID };
  const key = "sk-mock-secret-do-not-print-8421";
  const logs: string[] = [], output: string[] = [], requests: Record<string, unknown>[] = [];
  const originals = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
  for (const method of Object.keys(originals) as (keyof typeof originals)[]) console[method] = (...args: unknown[]) => { logs.push(format(...args)); };
  const pass = (message: string) => { output.push(`PASS ${message}`); };
  let close: (() => void) | undefined;
  let reply: unknown = { edges: [] }, status = 200, fallback = false, raw = false;
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.url, "/v1/chat/completions");
      assert.equal(req.headers.authorization, `Bearer ${key}`);
      let body = ""; for await (const chunk of req) body += chunk;
      const payload = JSON.parse(body); requests.push(payload);
      const context = JSON.parse(payload.messages[1].content);
      const rendered = JSON.parse(JSON.stringify(reply).replaceAll("{{NODE_BODIES}}", context.nodes.map((n: { body: string }) => n.body).join("；")));
      if (fallback && payload.response_format) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "response_format json_object is not supported" })); return;
      }
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(status === 200 ? { choices: [{ message: { content: raw ? reply : JSON.stringify(rendered) } }] } : { error: { message: `echoed secret: ${key}` } }));
    } catch { res.writeHead(500); res.end("mock assertion failed"); }
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); assert.ok(address && typeof address !== "string");
    process.env.DATABASE_URL = join(directory, "fixture.db");
    const sqlite = new Database(process.env.DATABASE_URL);
    migrate(drizzle(sqlite), { migrationsFolder: "./drizzle" }); sqlite.close();
    const { db } = await import("../lib/db"); close = () => db.$client.close();
    db.$client.pragma("foreign_keys = ON");
    const s = await import("../lib/db/schema"), ideas = await import("../lib/ideas");
    const route = await import("../app/api/ideas/[id]/ai/route");
    const dataRoute = await import("../app/ideas/[id]/data/route");
    const now = new Date();
    const owner = db.insert(s.users).values({ username: "ai-owner", passwordHash: "test", createdAt: now, updatedAt: now }).returning().get();
    const other = db.insert(s.users).values({ username: "ai-other", passwordHash: "test", createdAt: now, updatedAt: now }).returning().get();
    const id = ideas.createIdea(owner.id, "测试想法");
    const graph = ideas.readIdea(id, owner.id)!.graph;
    for (let i = 1; i <= 8; i++) graph.nodes.push({ ...graph.nodes[0], id: String(-i), kind: "idea", body: `关键词${i}` });
    ideas.saveIdeaGraph(id, owner.id, graph);
    let saved = ideas.readIdea(id, owner.id)!.graph;
    const [a, b, c] = saved.nodes.map((n) => n.id);
    saved.edges.push({ id: "-1", source: a, target: b, kind: "link", label: "已有", aiGenerated: false });
    ideas.saveIdeaGraph(id, owner.id, saved);
    saved = ideas.readIdea(id, owner.id)!.graph;
    process.env.UI_PREVIEW_USER_ID = String(owner.id);
    const bodies: string[] = [];
    const post = async (input: object, ideaId = id, origin = "http://localhost") => {
      const response = await route.POST(new Request(`http://localhost/api/ideas/${ideaId}/ai`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(input) }), { params: Promise.resolve({ id: String(ideaId) }) });
      const text = await response.text(); bodies.push(text);
      return { status: response.status, body: JSON.parse(text) };
    };
    const get = async (ideaId = id) => {
      const response = await route.GET(new Request(`http://localhost/api/ideas/${ideaId}/ai`), { params: Promise.resolve({ id: String(ideaId) }) });
      const text = await response.text(); bodies.push(text);
      return { status: response.status, body: JSON.parse(text) };
    };
    const promote = async (ideaId: number, project: boolean, documents: boolean) => {
      const response = await dataRoute.POST(new Request(`http://localhost/ideas/${ideaId}/data`, { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json" }, body: JSON.stringify({ action: "promote", project, documents }) }), { params: Promise.resolve({ id: String(ideaId) }) });
      const text = await response.text(); bodies.push(text);
      return { status: response.status, body: JSON.parse(text) };
    };
    delete process.env.AI_CONFIG_SECRET;
    assert.deepEqual(await post({ action: "connect" }), { status: 503, body: { error: "运维尚未完成 AI 配置，暂不能使用 AI" } });
    pass("1 missing AI_CONFIG_SECRET -> HTTP 503");
    process.env.AI_CONFIG_SECRET = "ai-actions-test-secret-".repeat(4);
    assert.deepEqual(await post({ action: "connect" }), { status: 412, body: { error: "还没配置 API Key", reason: "no_credential" } });
    pass("2 no default credential -> HTTP 412, reason=no_credential");
    assert.deepEqual(await promote(id, true, true), { status: 412, body: { error: "还没配置 API Key", reason: "no_credential" } });
    assert.equal(db.select().from(s.projects).all().length, 0);
    assert.deepEqual(await promote(id, false, false), { status: 400, body: { error: "至少选一项" } });
    assert.equal((await get()).body.hasCredential, false);
    ideas.saveAiCredential(owner.id, { label: "mock", baseUrl: `http://127.0.0.1:${address.port}/v1/`, model: "mock-model", key });
    const edge = (source: string, target: string) => ({ source, target, label: "一二三四五六", reason: "依据", confidence: 0.8 });
    reply = { edges: [edge(a, a), edge(a, b), edge(a, "99999"), edge(b, c), edge(b, c), ...saved.nodes.slice(1).flatMap((n) => saved.nodes.filter((m) => m.id !== n.id).map((m) => edge(n.id, m.id)))] };
    const connected = await post({ action: "connect", nodeIds: [b] });
    assert.equal(connected.status, 200); assert.equal(connected.body.suggestions.length, 12);
    const endpoints = new Set(saved.nodes.map((n) => n.id)), tuples = new Set<string>();
    for (const e of connected.body.suggestions) {
      assert.ok(endpoints.has(e.source) && endpoints.has(e.target)); assert.notEqual(e.source, e.target);
      assert.ok(!(e.source === a && e.target === b)); assert.ok(!tuples.has(`${e.source}/${e.target}`)); tuples.add(`${e.source}/${e.target}`);
      assert.equal(Array.from(e.label).length, 6); assert.match(e.id, /^[a-f\d-]{36}$/);
    }
    pass("3 connect: existing endpoints only; self-loops/duplicates dropped; cap=12, label=6, server UUIDs");
    raw = true; reply = "not JSON";
    assert.deepEqual(await post({ action: "connect" }), { status: 422, body: { error: "AI 返回内容无法解析，请重试" } });
    assert.equal(db.select().from(s.ideaAiRuns).orderBy(s.ideaAiRuns.id).all().at(-1)!.status, "failed");
    raw = false;
    pass("4 invalid model JSON -> HTTP 422, run marked failed");
    reply = { positions: [{ id: a, x: 0, y: 0 }] };
    assert.equal((await post({ action: "layout" })).status, 422);
    pass("5 layout missing nodes -> HTTP 422");
    reply = { dimensions: { goal: 8.9, resource: -3, time: 2.7, skill: 4.2, dependency: 5, risk: 0 }, reasons: Object.fromEntries(["goal", "resource", "time", "skill", "dependency", "risk"].map((k) => [k, "待确认"])), verdict: "ferment", suggestion: "等待确认" };
    const feasibility = await post({ action: "feasibility" }); assert.equal(feasibility.status, 200);
    assert.deepEqual(Object.keys(feasibility.body).sort(), ["dimensions", "reasons", "runId", "suggestion", "verdict"]);
    const expected = { goal: 5, resource: 0, time: 3, skill: 4, dependency: 5, risk: 0 };
    assert.deepEqual(feasibility.body.dimensions, expected);
    const row = db.select().from(s.ideaFeasibility).where(eq(s.ideaFeasibility.ideaId, id)).get()!;
    assert.deepEqual(JSON.parse(row.dimensions), expected); assert.equal(row.model, "mock-model");
    pass("6 feasibility: round/clamp 0..5, persisted dimensions/reasons/verdict/model");
    // Phase 4 additions only: keep the historical Phase 2 fixtures/assertions below intact.
    {
      const phase4 = await import("./ideas-repro/phase4-assertions");
      await phase4.verifyPhase4({ assert, db, s, ideas, ownerId: owner.id, post, get, promote, setReply: (value) => { reply = value; }, pass: (message) => originals.log(`PASS ${message}`) });
    }
    const md = "### 背景\n待确认\n### 目标\n待确认\n### 范围\n待确认\n### 里程碑\n待确认\n### 风险\n待确认\n### 待确认\n待确认";
    reply = { charter: { title: "立项书", bodyMd: md }, prd: { title: "产品需求", bodyMd: md }, suggestion: md, intro: { title: "介绍书", bodyMd: "这项活动的内容包括{{NODE_BODIES}}，以上构成活动的整体内容。" } };
    for (const version of [1, 2]) {
      const result = await post({ action: "document" }); assert.equal(result.status, 200);
      assert.deepEqual(Object.keys(result.body).sort(), ["documents", "generatedAt", "runId"]);
      for (const doc of result.body.documents) assert.deepEqual(Object.keys(doc).sort(), ["bodyMd", "kind", "title", "version"]);
      assert.match(result.body.documents[0].bodyMd, /### 背景/);
      assert.deepEqual(result.body.documents.map((doc: { version: number }) => doc.version), [version, version, version, version]);
      assert.equal(new Date(result.body.generatedAt).toISOString(), result.body.generatedAt);
    }
    for (const kind of ["charter", "prd", "suggestion", "intro"]) assert.deepEqual(db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, id)).all().filter((d) => d.kind === kind).map((d) => d.version), [1, 2]);
    assert.ok(JSON.stringify(requests.at(-1)).includes("feasibility"));
    pass("7 document: charter/prd/suggestion/intro persisted, versions 1 -> 2");
    assert.match((requests.at(-1)!.messages as { content: string }[])[0].content, /背景\/目标\/范围\/里程碑\/风险\/待确认/);
    pass("2d-3 document: HTTP 200; bodyMd contains ### 背景; six-section instruction retained");
    for (let i = 0; i < 11; i++) db.insert(s.ideaFeasibility).values({ ideaId: id, dimensions: row.dimensions, reasons: row.reasons, verdict: "go", suggestion: `history${i}`, model: "mock", createdAt: now }).run();
    const history = await get(); assert.equal(history.status, 200); assert.equal(history.body.hasCredential, true);
    assert.deepEqual(history.body.feasibility.map((item: { id: number }) => item.id), db.select().from(s.ideaFeasibility).all().map((item) => item.id).reverse().slice(0, 10));
    assert.deepEqual(history.body.feasibility[0].dimensions, expected);
    assert.deepEqual(history.body.documents.map((doc: { version: number }) => doc.version), [2, 2, 2, 2]);
    assert.deepEqual(history.body.documents.map((doc: { kind: string }) => doc.kind), ["charter", "prd", "suggestion", "intro"]);
    for (const doc of history.body.documents) for (const field of ["createdAt", "updatedAt"]) assert.equal(new Date(doc[field]).toISOString(), doc[field]);
    assert.ok(!/keyCipher|keyHint|baseUrl|userId|isDefault|mock-secret|Bearer/.test(JSON.stringify(history.body)));
    process.env.UI_PREVIEW_USER_ID = String(other.id);
    assert.equal((await get()).status, 404);
    ideas.updateIdea(id, owner.id, { visibility: "team" });
    const beforeRead = requests.length;
    const shared = await get(); assert.equal(shared.status, 200); assert.equal(shared.body.hasCredential, false);
    assert.deepEqual(shared.body.feasibility, history.body.feasibility); assert.deepEqual(shared.body.documents, history.body.documents);
    assert.equal(requests.length, beforeRead);
    ideas.updateIdea(id, owner.id, { visibility: "private" });
    process.env.UI_PREVIEW_USER_ID = String(owner.id);
    pass("2c GET: latest 10 assessments descending; latest per kind; ISO dates; no credentials; private 404; team read-only without Key reads history, no AI call");
    const docsOnly = ideas.createIdea(owner.id, "只生成文档"), originalStatus = ideas.readIdea(docsOnly, owner.id)!.idea.status;
    assert.deepEqual(await promote(docsOnly, false, true), { status: 200, body: { projectId: null, documentsGenerated: 4 } });
    assert.equal(ideas.readIdea(docsOnly, owner.id)!.idea.status, originalStatus);
    assert.equal(ideas.readIdea(docsOnly, owner.id)!.idea.projectId, null);
    assert.equal(db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, docsOnly)).all().length, 4);
    const both = ideas.createIdea(owner.id, "项目加文档"), promoted = await promote(both, true, true);
    assert.equal(promoted.status, 200); assert.equal(promoted.body.documentsGenerated, 4); assert.ok(promoted.body.projectId > 0);
    assert.ok(db.select().from(s.projects).where(eq(s.projects.id, promoted.body.projectId)).get());
    assert.equal(ideas.readIdea(both, owner.id)!.idea.projectId, promoted.body.projectId);
    assert.equal(ideas.readIdea(both, owner.id)!.idea.status, "promoted");
    assert.equal(db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, both)).all().length, 4);
    const failed = ideas.createIdea(owner.id, "失败不建项目"), countBefore = db.select().from(s.projects).all().length;
    raw = true; reply = "invalid JSON";
    assert.deepEqual(await promote(failed, true, true), { status: 422, body: { error: "AI 返回内容无法解析，请重试" } });
    assert.equal(db.select().from(s.projects).all().length, countBefore);
    assert.equal(ideas.readIdea(failed, owner.id)!.idea.projectId, null); assert.equal(ideas.readIdea(failed, owner.id)!.idea.status, "seed");
    assert.equal(db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, failed)).all().length, 0);
    raw = false;
    pass("2c promote: empty=400; missing Key=412; documents-only preserves status/projectId; both writes documents/project/backlink; invalid JSON=422 creates neither");
    const runId = connected.body.runId, applied = { accepted: [connected.body.suggestions[0].id] };
    assert.deepEqual(await post({ action: "apply", runId, status: "applied", applied }), { status: 200, body: { ok: true } });
    const appliedRow = db.select().from(s.ideaAiRuns).where(eq(s.ideaAiRuns.id, runId)).get()!;
    assert.equal(appliedRow.status, "applied"); assert.deepEqual(JSON.parse(appliedRow.appliedPayload!), applied);
    ideas.updateIdea(id, owner.id, { visibility: "team" });
    // Even an admin with graph write permission cannot apply another actor's run.
    db.update(s.users).set({ role: "admin" }).where(eq(s.users.id, other.id)).run();
    process.env.UI_PREVIEW_USER_ID = String(other.id);
    assert.equal((await post({ action: "apply", runId, status: "rejected" })).status, 404);
    process.env.UI_PREVIEW_USER_ID = String(owner.id);
    const otherId = ideas.createIdea(owner.id, "另一个图");
    assert.equal((await post({ action: "apply", runId, status: "rejected" }, otherId)).status, 404);
    pass("8 apply persists appliedPayload; cross-user and cross-idea runId -> HTTP 404");
    reply = { edges: [{ ...edge(c, a), reason: key }] };
    assert.equal((await post({ action: "connect" })).status, 200);
    raw = true; reply = JSON.stringify({ edges: [{ ...edge(c, a), reason: key }] }).replace(key, [...key].map((ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`).join(""));
    assert.equal((await post({ action: "connect" })).status, 200); raw = false;
    status = 401;
    assert.deepEqual(await post({ action: "connect" }), { status: 502, body: { error: "key 无效或无权限" } });
    assert.equal(db.select().from(s.ideaAiRuns).all().at(-1)!.status, "failed");
    assert.ok(!bodies.join("").includes(key));
    assert.ok(db.select().from(s.ideaAiRuns).all().every((r) => !r.response.includes(key)));
    assert.ok(!logs.join("").includes(key));
    pass("9 key absent from HTTP bodies, ideaAiRuns.response and captured console logs (including unicode-escaped echo)");
    pass("10 upstream 401 -> HTTP 502, key 无效或无权限; upstream body never exposed");
    status = 200; fallback = true; raw = true; reply = '```json\n{"edges":[]}\n```';
    const before = requests.length;
    assert.equal((await post({ action: "connect" })).status, 200);
    assert.equal(requests.length - before, 2); assert.ok(requests[before].response_format); assert.ok(!requests[before + 1].response_format);
    fallback = false; raw = false;
    const expectedPositions = saved.nodes.map((n, i) => ({ id: n.id, x: i * 200, y: i * 80 }));
    reply = { positions: expectedPositions };
    const laidOut = await post({ action: "layout" }); assert.equal(laidOut.status, 200);
    assert.deepEqual(Object.keys(laidOut.body).sort(), ["positions", "runId"]);
    const rootPoint = expectedPositions.find((p) => p.id === a)!;
    const rootNode = ideas.readIdea(id, owner.id)!.graph.nodes.find((n) => n.id === a)!;
    assert.deepEqual(laidOut.body.positions, expectedPositions.map((p) => ({ ...p, x: p.x + rootNode.x - rootPoint.x, y: p.y + rootNode.y - rootPoint.y })));
    assert.equal((await post({ action: "layout", scope: "invalid" })).status, 400);
    assert.equal((await post({ action: "layout", scope: "branch" })).status, 400);
    assert.equal((await post({ action: "layout", scope: "branch", nodeId: "missing" })).status, 400);
    reply = { positions: [{ id: b, x: 200, y: 80 }] };
    const branchLayout = await post({ action: "layout", scope: "branch", nodeId: b });
    assert.equal(branchLayout.status, 200);
    const branchAnchor = ideas.readIdea(id, owner.id)!.graph.nodes.find((n) => n.id === b)!;
    assert.deepEqual(branchLayout.body.positions, [{ id: b, x: branchAnchor.x, y: branchAnchor.y }]);
    const layoutContext = JSON.parse((requests.at(-1)!.messages as { content: string }[])[1].content);
    assert.equal(layoutContext.scope, "branch");
    assert.deepEqual(layoutContext.nodes.map((n: { id: string }) => n.id), [b]);
    assert.deepEqual(ideas.readIdea(id, owner.id)!.graph, saved);
    reply = { positions: expectedPositions };
    assert.equal((await post({ action: "layout", scope: "all" })).status, 200);
    pass("phase3 layout scope all/branch validated; branch context isolated; preview leaves persisted graph unchanged");
    const node = (body: string) => ({ kind: "question", body, parent: a, reason: "待确认" });
    for (const action of ["expand", "brainstorm"]) {
      reply = { nodes: [node(md + key)] };
      const rejected = await post({ action, nodeId: a });
      assert.equal(rejected.status, 422); assert.match(rejected.body.error, /文档而不是节点/); assert.equal(rejected.body.suggestions, undefined);
      const failedRun = db.select().from(s.ideaAiRuns).all().at(-1)!;
      assert.equal(failedRun.status, "failed"); assert.ok(failedRun.response.includes("### 背景")); assert.ok(failedRun.response.includes("[REDACTED]")); assert.ok(!failedRun.response.includes(key));
      assert.deepEqual(ideas.readIdea(id, owner.id)!.graph, saved);
      const system = (requests.at(-1)!.messages as { content: string }[])[0].content;
      assert.ok(!system.includes("六节")); assert.match(system, /30字/);
      pass(`2d-${action === "expand" ? 1 : 2} ${action}: six-section body -> HTTP 422 文档而不是节点; failed; scrubbed raw retained; no suggestions/graph writes`);
    }
    for (const body of ["第一行\n第二行", "第一行\r第二行", "标题#", "**粗体**", "```代码```", "长".repeat(61)]) {
      reply = { nodes: [...Array.from({ length: 10 }, (_, i) => node(`合法${i}`)), node(body)] };
      assert.equal((await post({ action: "expand", nodeId: a })).status, 422);
    }
    pass("2d-4 short newline/CR/hash/bold/fence/61 characters rejected, including after response cap");
    reply = { edges: [{ ...edge(b, c), reason: "长".repeat(81) }, { ...edge(c, a), reason: "正常依据" }, { ...edge(a, c), label: "七".repeat(7) }, { ...edge(c, b), label: "#标题" }, { ...edge(b, a), reason: "短\n换行" }] };
    const filtered = await post({ action: "connect" }); assert.equal(filtered.status, 200); assert.equal(filtered.body.suggestions.length, 1); assert.equal(filtered.body.suggestions[0].reason, "正常依据");
    pass("2d-5 connect: >80-character reason and malformed label/reason dropped individually; valid edge survives HTTP 200");
    reply = { nodes: [{ kind: "task", body: "bad", parent: "999999", reason: "bad" }, ...Array.from({ length: 12 }, (_, i) => node(`方向${i}`))] };
    const expanded = await post({ action: "expand", nodeId: a }); assert.equal(expanded.status, 200); assert.equal(expanded.body.suggestions.length, 8);
    const brainstorm = await post({ action: "brainstorm" }); assert.equal(brainstorm.status, 200); assert.equal(brainstorm.body.suggestions.length, 10);
    reply = { nodes: [{ kind: "question", body: "不足六条", parent: a, reason: "待确认" }] };
    assert.equal((await post({ action: "brainstorm" })).status, 422);
    assert.equal((await post({ action: "connect" }, id, "https://evil.invalid")).status, 403);
    assert.deepEqual(ideas.readIdea(id, owner.id)!.graph, saved);
    pass("extra capability fallback exactly once; fenced JSON; valid layout; expand cap (no body truncation); brainstorm cap; Origin; graph unchanged");
    const reviewIdea = ideas.createIdea(owner.id, "关系评审"), reviewGraph = ideas.readIdea(reviewIdea, owner.id)!.graph;
    for (let i = 1; i <= 25; i++) {
      reviewGraph.nodes.push({ ...reviewGraph.nodes[0], id: String(-i), kind: "idea", body: `评审节点${i}` });
      reviewGraph.edges.push({ id: String(-i), source: reviewGraph.nodes[0].id, target: String(-i), kind: "link", label: "关联", aiGenerated: false });
    }
    ideas.saveIdeaGraph(reviewIdea, owner.id, reviewGraph);
    const dataResponse = await dataRoute.GET(new Request(`http://localhost/ideas/${reviewIdea}/data`), { params: Promise.resolve({ id: String(reviewIdea) }) });
    assert.equal(dataResponse.status, 200);
    const reviewEdges: { id: string }[] = (await dataResponse.json()).graph.edges;
    const review = (index: number, verdict = "keep", extra = {}) => ({ edgeId: reviewEdges[index].id, verdict, reason: "关系依据", ...extra });
    reply = { edges: [], reviews: [review(0, "keep", { label: "应忽略" }), { edgeId: "nonexistent", verdict: "keep", reason: "不存在" }, review(1, "invalid"), review(2, "remove", { label: "应忽略" }), review(3, "keep", { reason: "长".repeat(81) })] };
    const reviewed = await post({ action: "connect" }, reviewIdea); assert.equal(reviewed.status, 200);
    assert.deepEqual(reviewed.body.reviews, [review(0), review(2, "remove")]);
    assert.deepEqual(reviewed.body.suggestions, []);
    const reviewPrompt = JSON.parse((requests.at(-1)!.messages as { content: string }[])[1].content);
    assert.deepEqual(reviewPrompt.edges.map((e: { id: string }) => e.id), reviewEdges.map((e) => e.id));
    assert.match((requests.at(-1)!.messages as { content: string }[])[0].content, /评审图中已有关系/);
    pass("2e-1 connect reviews: real GET edge IDs retained and sent to model; missing IDs/invalid verdict/>80-char reason dropped; keep/remove label ignored");
    reply = { edges: [], reviews: [review(0, "relabel", { label: "一二三四五六七八" }), review(1, "relabel", { label: "" }), review(2, "relabel", { label: "   " }), review(3, "relabel")] };
    const relabeled = await post({ action: "connect" }, reviewIdea); assert.equal(relabeled.status, 200);
    assert.deepEqual(relabeled.body.reviews, [review(0, "relabel", { label: "一二三四五六" })]);
    pass("2e-2 relabel: label clipped to 6 characters; empty/whitespace/missing label dropped individually");
    reply = { edges: [], reviews: [review(0), review(0, "remove"), ...reviewEdges.slice(1).map((_, i) => review(i + 1))] };
    const cappedReviews = await post({ action: "connect" }, reviewIdea); assert.equal(cappedReviews.status, 200);
    assert.deepEqual(cappedReviews.body.reviews, reviewEdges.slice(0, 20).map((_, i) => review(i)));
    pass("2e-3 reviews: cap=20 in model order; duplicate edge keeps first verdict");
    const proposed = Array.from({ length: 6 }, (_, i) => ({ ...node(`新增${i}`), kind: "idea" }));
    reply = { nodes: proposed };
    const forcedTask = await post({ action: "expand", nodeId: a, kind: "task" }); assert.equal(forcedTask.status, 200);
    assert.ok(forcedTask.body.suggestions.every((n: { kind: string; label: string }) => n.kind === "idea" && n.label === ""));
    pass("revision expand legacy kind ignored: all new nodes idea; absent labels empty");
    reply = { nodes: [{ ...proposed[0], label: "前置" }, ...proposed.slice(1)] };
    const labeled = await post({ action: "expand", nodeId: a, label: "依赖" }); assert.equal(labeled.status, 200);
    assert.deepEqual(labeled.body.suggestions.map((n: { label: string }) => n.label), ["前置", ...Array(5).fill("依赖")]);
    const labelPrompt = JSON.parse((requests.at(-1)!.messages as { content: string }[])[1].content);
    assert.equal(labelPrompt.label, "依赖");
    pass("2e-5 expand label: model-specific label wins; missing labels fall back to user 依赖");
    for (const kind of ["question", undefined]) {
      const result = await post({ action: "brainstorm", nodeId: a, ...(kind ? { kind } : {}) }); assert.equal(result.status, 200);
      assert.ok(result.body.suggestions.every((n: { kind: string }) => n.kind === "idea"));
    }
    pass("revision brainstorm legacy kind ignored; new nodes idea");
    const beforeInvalidKind = requests.length;
    for (const action of ["expand", "brainstorm"]) for (const kind of ["invalid", "root", "", null, 1]) {
      assert.equal((await post({ action, nodeId: a, kind })).status, 200);
    }
    assert.equal(requests.length, beforeInvalidKind + 10);
    pass("revision deprecated kind never enters params or controls new-node type");
    for (const action of ["expand", "brainstorm"]) {
      reply = { nodes: proposed };
      const clipped = await post({ action, nodeId: a, label: "一二三四五六七八" }); assert.equal(clipped.status, 200);
      assert.ok(clipped.body.suggestions.every((n: { label: string }) => n.label === "一二三四五六"));
      assert.equal(JSON.parse((requests.at(-1)!.messages as { content: string }[])[1].content).label, "一二三四五六");
      reply = { nodes: proposed.map((n) => ({ ...n, label: "#**\n七八九十" })) };
      const modelLabel = await post({ action, nodeId: a }); assert.equal(modelLabel.status, 200);
      assert.ok(modelLabel.body.suggestions.every((n: { label: string }) => n.label === "#**\n七八"));
      for (const body of ["第一行\n第二行", "第一行\r第二行", "标题#", "**粗体**", "```代码```", "长".repeat(61)]) {
        reply = { nodes: [...proposed, ...proposed, { ...node(body), parent: "missing" }] };
        assert.deepEqual(await post({ action, nodeId: a, kind: "task", label: "依赖" }), { status: 422, body: { error: "AI 返回的是文档而不是节点，请重试" } });
      }
    }
    pass("2e-8 overlong request/model label: clipped to 6, HTTP 200 for both actions; label excluded from document gate");
    pass("2e-9 all 2d gates retained; both actions reject newline/CR/#/**/fence/>60-char body even past cap with invalid parent and forced kind");
    pass("2e-10 document/feasibility/layout: exact response keys and nested document/position structures unchanged");
    assert.deepEqual(ideas.readIdea(id, owner.id)!.graph, saved);
    // Legacy graph: >500 nodes must not fail, and the model sees only the first 120.
    for (let i = saved.nodes.length; i < 501; i++) db.insert(s.ideaNodes).values({ ideaId: id, kind: "idea", body: `legacy${i}`, createdAt: now, updatedAt: now }).run();
    reply = { edges: [] }; assert.equal((await post({ action: "connect" })).status, 200);
    const prompt = JSON.parse((requests.at(-1)!.messages as { content: string }[])[1].content);
    assert.equal(prompt.nodes.length, 120); assert.match(prompt.truncation, /已截断/);
    const lastRun = db.select().from(s.ideaAiRuns).all().at(-1)!;
    assert.equal(JSON.parse(lastRun.request).truncated, true); assert.equal(JSON.parse(lastRun.request).originalNodeCount, 501);
    raw = true; reply = JSON.stringify({ edges: [], padding: "测".repeat(100000) });
    assert.equal((await post({ action: "connect" })).status, 200);
    assert.ok(Buffer.byteLength(db.select().from(s.ideaAiRuns).all().at(-1)!.response) <= 200000);
    for (const [code, message] of [[403, "key 无效或无权限"], [429, "限流"], [503, "上游故障或端点不可达"]] as const) {
      status = code; assert.deepEqual(await post({ action: "connect" }), { status: 502, body: { error: message } });
    }
    assert.ok(![...bodies, ...logs].join("").includes(key));
    pass("extra 501-node prompt truncation=120; audit metadata; response <=200KB UTF-8; upstream 403/429/503 mappings");
    status = 200;
    const documentsBeforeLimit = db.select().from(s.ideaDocuments).all().length, requestsBeforeLimit = requests.length;
    const oversized = await post({ action: "document" });
    assert.equal(oversized.status, 400); assert.match(oversized.body.error, /安全上下文限制/);
    assert.equal(requests.length, requestsBeforeLimit);
    assert.equal(db.select().from(s.ideaDocuments).all().length, documentsBeforeLimit);
    pass("revision 501-node document rejected before upstream, no truncated article and zero document writes");
    output.push("AI actions verification passed (isolated migrated SQLite; local HTTP mock; no real model requests)");
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    close?.();
    for (const [name, value] of Object.entries(original)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    rmSync(directory, { recursive: true, force: true });
    Object.assign(console, originals);
  }
  for (const line of output) console.log(line);
}
main().catch((error: unknown) => {
  const detail = error instanceof Error ? error.stack ?? error.message : "unknown error";
  console.error(detail.split("sk-mock-secret-do-not-print-8421").join("[REDACTED]"));
  process.exitCode = 1;
});
