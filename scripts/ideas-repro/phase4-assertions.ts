import { strict as assert } from "node:assert";
import { eq } from "drizzle-orm";
import type { db as database } from "../../lib/db";
import type * as schema from "../../lib/db/schema";
import type * as ideaModule from "../../lib/ideas";

type Response = { status: number; body: any };
export async function verifyPhase4(context: {
  assert: typeof assert; db: typeof database; s: typeof schema; ideas: typeof ideaModule; ownerId: number;
  post: (input: object, ideaId?: number) => Promise<Response>;
  get: (ideaId?: number) => Promise<Response>;
  promote: (ideaId: number, project: boolean, documents: boolean) => Promise<Response>;
  setReply: (value: unknown) => void; pass: (message: string) => void;
}) {
  const { db, s, ideas, ownerId, post, get, promote, setReply, pass } = context;
  const id = ideas.createIdea(ownerId, "Phase4 全图总结");
  const kinds = ["charter", "prd", "suggestion", "intro"];
  const valid = { charter: { title: "立项书", bodyMd: "# 背景\n待确认" }, prd: { title: "需求文档", bodyMd: "# 目标\n待确认" }, suggestion: "立项建议正文", intro: { title: "全图介绍", bodyMd: "内容围绕{{NODE_BODIES}}展开，构成这一想法的完整叙述。" } };
  const rows = () => db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, id)).all();
  for (const version of [1, 2]) {
    setReply(valid);
    const result = await post({ action: "document" }, id);
    assert.equal(result.status, 200);
    assert.equal(result.body.documents.length, 4);
    assert.deepEqual(result.body.documents.map((doc: any) => doc.kind), kinds);
    assert.equal(result.body.documents[2].title, "立项建议");
    assert.deepEqual(result.body.documents.map((doc: any) => doc.version), Array(4).fill(version));
    assert.deepEqual(result.body.documents.slice(0, 2).map(({ title, bodyMd }: any) => ({ title, bodyMd })), [valid.charter, valid.prd]);
    assert.equal(result.body.documents[2].bodyMd, valid.suggestion);
    for (const doc of result.body.documents) assert.deepEqual(Object.keys(doc).sort(), ["bodyMd", "kind", "title", "version"]);
  }
  for (const kind of kinds) assert.deepEqual(rows().filter((doc) => doc.kind === kind).map((doc) => doc.version), [1, 2]);
  const history = await get(id);
  assert.equal(history.status, 200);
  assert.deepEqual(history.body.documents.map((doc: any) => doc.kind), kinds);
  assert.deepEqual(history.body.documents.map((doc: any) => doc.version), [2, 2, 2, 2]);
  pass("phase4 four kinds; 立项建议 title; original fields; persisted versions 1 -> 2 per kind; GET includes intro");
  const rejected = async (reply: unknown, status: number, error = "AI 返回内容无法解析，请重试") => {
    const before = rows();
    setReply(reply);
    assert.deepEqual(await post({ action: "document" }, id), { status, body: { error } });
    assert.deepEqual(rows(), before);
    assert.equal(db.select().from(s.ideaAiRuns).all().at(-1)!.status, "failed");
  };
  for (const word of ["建议", "推荐", "应当", "应该", "可以考虑", "改进", "风险提示", "下一步", "优先级", "可行性"]) {
    await rejected({ ...valid, intro: { ...valid.intro, bodyMd: `正文${word}正文` } }, 400, "介绍书不能包含建议内容，请重试");
  }
  pass("phase4 all 10 prohibited intro terms -> HTTP 400 exact message; no document writes; failed audit");
  for (const intro of [undefined, null, {}, { title: "", bodyMd: "正文" }, { title: "标题", bodyMd: "" }, { title: " ", bodyMd: "正文" }, { title: "标题", bodyMd: " \n" }, { title: "长".repeat(201), bodyMd: "正文" }, { title: "标题", bodyMd: "长".repeat(10001) }]) await rejected({ ...valid, intro }, 400);
  pass("phase4 missing/empty/whitespace/oversized intro -> HTTP 400; no document writes");
  for (const field of ["charter", "prd", "suggestion"] as const) {
    await rejected({ ...valid, [field]: undefined }, 422);
    await rejected({ ...valid, [field]: field === "suggestion" ? " " : { title: "标题", bodyMd: " " } }, 422);
  }
  const long = { title: "😀".repeat(201), bodyMd: "😀".repeat(10001) };
  setReply({ ...valid, charter: long, prd: long, suggestion: long.bodyMd, intro: { title: "😀".repeat(200), bodyMd: "Phase4 全图总结" + "😀".repeat(10000 - Array.from("Phase4 全图总结").length) } });
  const clipped = await post({ action: "document" }, id);
  assert.equal(clipped.status, 200);
  for (const doc of clipped.body.documents) {
    assert.equal(Array.from(doc.bodyMd).length, 10000);
    if (doc.kind !== "suggestion") assert.equal(Array.from(doc.title).length, 200);
  }
  pass("phase4 legacy missing/empty fields remain 422; charter/prd titles clip=200 and all legacy bodies clip=10000; intro exact Unicode limits accepted");
  await rejected({ ...valid, intro: { title: "文章", bodyMd: "只写一段，遗漏正文。" } }, 400, "介绍书未覆盖全部节点（缺 1 个），未保存，请重试");
  await rejected({ ...valid, intro: { title: "文章", bodyMd: "思维导图是一种工具，Phase4 全图总结。" } }, 400, "介绍书须讲述想法内容，而非介绍导图工具或结构，请重试");
  pass("revision intro missing node retries then rejects with zero writes; tool introduction rejected");
  // Mock contract checks only; these do not measure real-model prose quality.
  const sourceId = ideas.createIdea(ownerId, "风险提示");
  const sourceGraph = ideas.readIdea(sourceId, ownerId)!.graph;
  sourceGraph.nodes.push({ ...sourceGraph.nodes[0], id: "-1", kind: "idea", body: "思维导图是一种工具" });
  ideas.saveIdeaGraph(sourceId, ownerId, sourceGraph);
  setReply(valid);
  const sourceResult = await post({ action: "document" }, sourceId);
  assert.equal(sourceResult.status, 200);
  const sourceBody = sourceResult.body.documents.find((doc: any) => doc.kind === "intro").bodyMd;
  assert.ok(sourceBody.includes("风险提示") && sourceBody.includes("思维导图是一种工具"));
  for (const [extra, message] of [
    ["应该新增步骤", "介绍书不能包含建议内容，请重试"],
    ["软件的功能非常丰富", "介绍书须讲述想法内容，而非介绍导图工具或结构，请重试"],
  ]) {
    const before = db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, sourceId)).all();
    setReply({ ...valid, intro: { title: "来源文章", bodyMd: `{{NODE_BODIES}}。${extra}` } });
    assert.deepEqual(await post({ action: "document" }, sourceId), { status: 400, body: { error: message } });
    assert.deepEqual(db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, sourceId)).all(), before);
  }
  pass("source literals retained verbatim; new advice/tool prose still rejected atomically (mock contract only)");
  setReply(valid);
  for (const project of [false, true]) {
    const promotedId = ideas.createIdea(ownerId, "Phase4 立项");
    const result = await promote(promotedId, project, true);
    assert.equal(result.status, 200);
    assert.equal(result.body.documentsGenerated, 4);
    assert.equal(Boolean(result.body.projectId), project);
    assert.deepEqual(db.select().from(s.ideaDocuments).where(eq(s.ideaDocuments.ideaId, promotedId)).all().map((doc) => doc.kind), kinds);
  }
  pass("phase4 promote documents-only and project+documents both persist all four kinds");
}
