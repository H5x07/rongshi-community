import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createServer as socket } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { spawn, type ChildProcess } from "node:child_process";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { acceptSuggestions, type ReviewSuggestion } from "../../../app/ideas/suggestions";

async function main() {
  const probe = socket();
  await new Promise<void>((resolve, reject) => { probe.once("error", reject); probe.listen(3115, () => probe.close(() => resolve())); });
  const dir = mkdtempSync(join(process.env.LOCALAPPDATA!, "Temp/opencode/layout-relations-"));
  let reply: any, child: ChildProcess | undefined, browser: any, close: (() => void) | undefined;
  const requests: any[] = [];
  let automatic = false, logs = "";
  const upstream = createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const input = JSON.parse(JSON.parse(raw).messages[1].content); requests.push(input);
    const output = automatic ? input.action === "document" ? {charter:{title:"立项书",bodyMd:"# 背景\n待确认"},prd:{title:"需求",bodyMd:"# 目标\n待确认"},suggestion:"待确认",intro:{title:"介绍书",bodyMd:"主题锚点包含三个分支。"}} : input.action === "layout" ? { positions: input.nodes.map((n: any, i: number) => ({ id: n.id, x: 900 + i * 270, y: 700 + i * 150 })) } : input.action === "connect" ? {
      edges: [{ source: input.nodes[1].id, target: input.nodes[3].id, label: "支持", reason: "测试", confidence: .8 }],
      reviews: input.edges.map((e: any) => ({ edgeId: e.id, verdict: input.relationMode === "complete" ? "relabel" : "remove", label: "依赖", reason: "测试" })),
    } : { nodes: Array.from({ length: 6 }, (_, i) => ({ parent: input.nodeId ?? input.nodes[0].id, kind: "idea", body: `方向${i}`, reason: "测试" })) } : reply;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }));
  });
  try {
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    const address = upstream.address(); assert.ok(address && typeof address !== "string");
    process.env.DATABASE_URL = join(dir, "fixture.db");
    process.env.AI_CONFIG_SECRET = "isolated-correction-secret-".repeat(3); process.env.UI_PREVIEW_USER_ID = "1";
    const { db } = await import("../../../lib/db"); close = () => db.$client.close();
    migrate(db, { migrationsFolder: "./drizzle" });
    const s = await import("../../../lib/db/schema"), ideas = await import("../../../lib/ideas");
    const { runAiAction } = await import("../../../lib/ai-actions");
    db.insert(s.users).values({ id: 1, username: "correction", passwordHash: "test", createdAt: new Date(), updatedAt: new Date() }).run();
    ideas.saveAiCredential(1, { label: "mock", baseUrl: `http://127.0.0.1:${address.port}/v1`, model: "mock", key: "isolated-mock" });
    const id = ideas.createIdea(1, "主题锚点");
    let graph = ideas.readIdea(id, 1)!.graph;
    for (let i = 1; i <= 3; i++) graph.nodes.push({ ...graph.nodes[0], id: String(-i), kind: "idea", body: `分支${i}`, x: i * 270, y: i * 100 });
    const root = graph.nodes[0].id;
    graph.edges = [{ id: "-1", source: root, target: "-1", kind: "tree", label: "包含", aiGenerated: false }, { id: "-2", source: "-1", target: "-2", kind: "link", label: "  ", aiGenerated: false }];
    ideas.saveIdeaGraph(id, 1, graph); graph = ideas.readIdea(id, 1)!.graph;
    const [a,b,c,d] = graph.nodes.map((n) => n.id), [named,blank] = graph.edges;
    reply = {
      edges: [{ source:b,target:d,label:"支持",reason:"测试",confidence:.8 }, {source:b,target:d,label:"重复",reason:"测试",confidence:.8}, {source:a,target:a,label:"自环",reason:"测试",confidence:.8}, {source:"missing",target:a,label:"错误",reason:"测试",confidence:.8}, {source:c,target:d,label:"  ",reason:"测试",confidence:.8}, {source:blank.source,target:blank.target,label:"平行",reason:"测试",confidence:.8}],
      reviews: [named,blank].flatMap((e) => [{edgeId:e.id,verdict:"relabel",label:"依赖",reason:"测试"},{edgeId:e.id,verdict:"remove",reason:"测试"}]).concat([{edgeId:"missing",verdict:"remove",reason:"测试"}] as any),
    };
    const complete: any = await runAiAction(id,1,{action:"connect",relationMode:"complete"});
    assert.equal(complete.suggestions.length,1); assert.deepEqual(complete.reviews.map((r:any)=>r.edgeId),[blank.id]);
    const judge: any = await runAiAction(id,1,{action:"connect",relationMode:"judge"});
    assert.equal(judge.suggestions.length,0); assert.deepEqual(judge.reviews.map((r:any)=>r.edgeId),[named.id]);
    reply = {edges:[],reviews:[{edgeId:named.id,verdict:"remove",reason:"测试"},{edgeId:blank.id,verdict:"remove",reason:"测试"}]};
    assert.equal((await runAiAction(id,1,{action:"connect",relationMode:"complete"}) as any).reviews.length,0);
    assert.equal((await runAiAction(id,1,{action:"connect",relationMode:"judge"}) as any).reviews.length,1);
    reply = {edges:[],reviews:[{edgeId:blank.id,verdict:"relabel",label:"  ",reason:"测试"}]};
    assert.equal((await runAiAction(id,1,{action:"connect",relationMode:"complete"}) as any).reviews.length,0);
    assert.deepEqual(ideas.readIdea(id,1)!.graph,graph);
    const suggestion: ReviewSuggestion = {id:"r",runId:1,type:"review",relationMode:"complete",edgeId:blank.id,source:blank.source,target:blank.target,oldLabel:blank.label,verdict:"relabel",label:"依赖",reason:"测试"};
    const changed = {...graph,edges:graph.edges.map((e)=> e.id===blank.id?{...e,label:"用户填写"}:e)};
    assert.deepEqual(acceptSuggestions(changed,[suggestion],[],()=>"-99"),changed);
    const deleted = {...graph,edges:graph.edges.filter((e)=>e.id!==blank.id)};
    assert.deepEqual(acceptSuggestions(deleted,[suggestion],[],()=>"-99"),deleted);
    console.log("PASS server malicious cross-mode outputs + stale frontend acceptance");
    for (const positions of [[], graph.nodes.map((n)=>({id:a,x:0,y:0})),graph.nodes.map((n)=>({id:n.id,x:null,y:0}))]) {
      reply={positions}; await assert.rejects(runAiAction(id,1,{action:"layout",scope:"all"}));
    }
    automatic = true;
    const require = createRequire(import.meta.url);
    const playwright = require(join(process.env.APPDATA!, "npm/node_modules/playwright"));
    child=spawn(process.execPath,[require.resolve("next/dist/bin/next"),"dev","-p","3115"],{env:{...process.env},stdio:["ignore","pipe","pipe"]});
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error(`readiness timeout ${logs}`)),90000);
      child!.stdout!.on("data",(c)=>{logs+=c; if(/Ready in/.test(String(c))){clearTimeout(timer);resolve();}});
      child!.stderr!.on("data",(c)=>{logs+=c;});
      child!.once("exit",(code)=>{clearTimeout(timer);reject(new Error(`dev exit ${code} ${logs}`));});
    });
    browser=await playwright.chromium.launch({headless:true});
    const page=await browser.newPage({viewport:{width:1600,height:1100}});
    const button=(name:string)=>page.getByRole("button",{name,exact:true});
    const api=async()=>{const r=await page.request.get(`http://localhost:3115/ideas/${id}/data`);assert.equal(r.status(),200);return (await r.json()).graph;};
    const save=async()=>{await button("保存 / 重试").click();await page.locator('[data-save-state="saved"]').waitFor();};
    const posts:any[]=[];page.on("request",(r:any)=>{if(r.method()==="POST"&&r.url().endsWith("/ai"))posts.push(r.postDataJSON());});
    await page.goto(`http://localhost:3115/ideas/${id}`);await page.locator(".idea-node").first().waitFor();
    await button("AI 整理布局").click();await page.locator("[data-ai-layout]").waitFor();
    assert.ok(posts.some((r)=>r.action==="layout"&&r.scope==="all"));
    assert.ok(requests.at(-1).rootId);assert.ok(requests.at(-1).theme);
    const box=await page.locator(`.react-flow__node[data-id="${a}"]`).boundingBox(), canvas=await page.locator(".react-flow").boundingBox();
    assert.ok(box&&canvas);assert.ok(Math.abs(box.x+box.width/2-canvas.x-canvas.width/2)<canvas.width*.15);
    assert.ok(Math.abs(box.y+box.height/2-canvas.y-canvas.height/2)<canvas.height*.15);
    const compare=button("按住对比");
    await compare.focus();await page.keyboard.down("Space");assert.deepEqual(await api(),graph);await page.keyboard.up("Space");
    await button("取消").click();assert.deepEqual(await api(),graph);
    await button("AI 整理布局").click();await page.locator("[data-ai-layout]").waitFor();await button("应用").click();await save();
    const applied=await api();assert.deepEqual(applied.nodes.find((n:any)=>n.id===a),graph.nodes.find(n=>n.id===a));
    await button("撤销").click();await save();assert.deepEqual(await api(),graph);
    console.log("PASS Chromium visible AI layout / real POST / centered theme / cancel / apply / undo");
    await page.locator(`.react-flow__node[data-id="${b}"]`).click();
    await page.getByLabel("AI 布局范围",{exact:true}).selectOption("branch");await button("AI 整理布局").click();await page.locator("[data-ai-layout]").waitFor();await button("应用").click();await save();
    assert.deepEqual((await api()).nodes.filter((n:any)=>n.id!==b),graph.nodes.filter(n=>n.id!==b));
    await button("完善关系").click();await page.locator("[data-ai-suggestion]").first().waitFor();
    assert.ok(posts.some(r=>r.relationMode==="complete"));await button("切到列表").click();await button("全部接受").click();await save();
    const completed=await api();assert.equal(completed.edges.find((e:any)=>e.id===named.id).label,named.label);assert.equal(completed.edges.find((e:any)=>e.id===blank.id).label,"依赖");
    await button("判断关系").click();await page.locator("[data-ai-suggestion]").first().waitFor();assert.ok(posts.some(r=>r.relationMode==="judge"));
    assert.deepEqual(await api(),completed);await button("切到列表").click();await button("全部接受").click();await save();assert.equal((await api()).edges.length,0);
    console.log("PASS Chromium complete/judge requests and API boundaries; delete only after explicit accept");
    await button("发散想法").click();await page.locator("[data-ai-suggestion]").first().waitFor();await button("切到列表").click();await button("全部忽略").click();
    await page.locator(`.react-flow__node[data-id="${a}"]`).click();
    const beforeExpand=await api();
    await button("展开节点").click();await page.locator("[data-ai-ghost]").first().waitFor();assert.deepEqual(await api(),beforeExpand);
    await button("接受").click();await save();assert.equal((await api()).nodes.length,beforeExpand.nodes.length+1);
    await button("撤销这次 AI 操作").click();await save();assert.deepEqual(await api(),beforeExpand);
    if(await button("切到列表").count())await button("切到列表").click();
    if(await button("全部忽略").count())await button("全部忽略").click();
    await button("生成文档").click();await page.getByRole("group",{name:"介绍书",exact:true}).waitFor();
    assert.ok(await page.getByRole("group",{name:"项目书",exact:true}).count());
    await page.screenshot({path:"scripts/ideas-repro/layout-relations-correction/browser.png",fullPage:true});
    console.log("PASS restored brainstorm preview/batch ignore; expansion preview/accept/AI undo; Phase4 generated document groups present");
  } finally {
    await browser?.close();
    if(child && child.exitCode===null){child.kill();await new Promise(resolve=>child!.once("exit",resolve));}
    await new Promise<void>(resolve=>upstream.close(()=>resolve()));close?.();rmSync(dir,{recursive:true,force:true});
    writeFileSync("scripts/ideas-repro/layout-relations-correction/dev.log",logs);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
