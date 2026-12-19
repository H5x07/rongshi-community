import Database from "better-sqlite3";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";

const fixture = join(tmpdir(), `rongshi-http-${process.pid}.db`);
const port = Number(process.env.SCHEDULE_SMOKE_PORT ?? 3147);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("SCHEDULE_SMOKE_PORT must be a valid TCP port");
const env = { ...process.env, DATABASE_URL: fixture, NODE_ENV: "production" as const };
for (const suffix of ["", "-wal", "-shm"]) if (existsSync(`${fixture}${suffix}`)) rmSync(`${fixture}${suffix}`);
const migration = spawnSync(process.execPath, [join(process.cwd(), "node_modules", "drizzle-kit", "bin.cjs"), "migrate"], { cwd: process.cwd(), env, encoding: "utf8" });
if (migration.status !== 0) throw new Error(`fixture migration failed\n${migration.stdout ?? ""}\n${migration.stderr ?? ""}\n${migration.error?.message ?? ""}`);
const token = randomBytes(24).toString("hex");
const adminToken = randomBytes(24).toString("hex");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const now = Date.now();
const db = new Database(fixture);
db.prepare("INSERT INTO users (id,username,password_hash,role,created_at,updated_at) VALUES (?,?,?,?,?,?)").run(1, "smoke_user", "unused", "member", now, now);
db.prepare("INSERT INTO users (id,username,password_hash,role,created_at,updated_at) VALUES (?,?,?,?,?,?)").run(2, "smoke_admin", "unused", "admin", now, now);
db.prepare("INSERT INTO profiles (user_id,display_name,created_at,updated_at) VALUES (?,?,?,?)").run(1, "Smoke User", now, now);
db.prepare("INSERT INTO sessions (token_hash,user_id,expires_at,created_at,updated_at) VALUES (?,?,?,?,?)").run(hash(token), 1, now + 86400000, now, now);
db.prepare("INSERT INTO sessions (token_hash,user_id,expires_at,created_at,updated_at) VALUES (?,?,?,?,?)").run(hash(adminToken), 2, now + 86400000, now, now);
db.prepare("INSERT INTO projects (id,name,detail,source,status,owner_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").run(1, "HTTP schedule", "isolated fixture", "member", "active", 1, now, now);
db.prepare("INSERT INTO project_stages (id,project_id,name,description,order_index,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").run(1, 1, "Stage", "", 0, "current", now, now);
db.prepare("INSERT INTO project_modules (project_id,stage_id,module_type,display_name,order_index,status,runtime_status,planned_start_at,planned_end_at,config,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(1, 1, "task", "Due module", 0, "active", "pending", null, now - 1000, "{\"smoke\":true}", now, now);
db.prepare("INSERT INTO projects (id,name,detail,source,status,owner_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").run(2, "HTTP runtime action", "authenticated action fixture", "member", "active", 1, now, now);
db.prepare("INSERT INTO project_members (project_id,user_id,role,status,joined_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(2, 1, "owner", "active", now, now, now);
db.prepare("INSERT INTO project_stages (id,project_id,name,description,order_index,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").run(2, 2, "Runtime stage", "", 0, "current", now, now);
db.prepare("INSERT INTO project_modules (id,project_id,stage_id,module_type,display_name,order_index,status,runtime_status,config,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(2, 2, 2, "task", "Runtime tasks", 0, "active", "active", "{\"claimMode\":\"assigned\",\"dueDate\":\"\"}", now, now);
db.close();

function readState() {
  const current = new Database(fixture, { readonly: true });
  const result = { project: current.prepare("SELECT status,updated_at FROM projects WHERE id=1").get() as { status: string; updated_at: number }, module: current.prepare("SELECT runtime_status,updated_at FROM project_modules WHERE project_id=1").get() as { runtime_status: string; updated_at: number } };
  current.close();
  return result;
}
async function waitForServer(child: ChildProcess) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`isolated Next server exited; check that port ${port} is free`);
    try { await fetch(`http://127.0.0.1:${port}/login`, { signal: AbortSignal.timeout(1000) }); return; } catch { await new Promise((resolve) => setTimeout(resolve, 250)); }
  }
  child.kill();
  throw new Error("isolated Next server did not start");
}
async function main() {
  let server: ChildProcess | undefined;
  let serverLog = "";
  try {
    const running = spawn(process.execPath, [join(process.cwd(), "node_modules", "next", "dist", "bin", "next"), "start", "-H", "127.0.0.1", "-p", String(port)], { cwd: process.cwd(), env, stdio: ["ignore", "pipe", "pipe"] });
    server = running;
    running.stdout?.on("data", (chunk) => { serverLog += String(chunk); });
    running.stderr?.on("data", (chunk) => { serverLog += String(chunk); });
    await waitForServer(running);
    const beforeAnonymous = readState();
    const anonymous = await fetch(`http://127.0.0.1:${port}/projects/1`, { redirect: "manual" });
  const anonymousBody = await anonymous.text();
  if (anonymous.status !== 200 || !anonymousBody.includes("项目访客") || anonymousBody.includes('name="config"')) throw new Error("anonymous overview did not respect guest permissions");
  const afterAnonymous = readState();
  if (JSON.stringify(beforeAnonymous) !== JSON.stringify(afterAnonymous)) throw new Error("anonymous request mutated fixture");
  const cookie = `rongshi_session=${token}`;
  const first = await fetch(`http://127.0.0.1:${port}/projects/1`, { headers: { cookie } });
  const firstBody = await first.text();
   if (first.status !== 200 || !firstBody.includes("已完成") || !firstBody.includes("没有后台定时器") || !firstBody.includes("任务列表")) throw new Error("signed-in detail did not render expected schedule and task runtime section");
  const expectedEnd = new Date(now - 1000).toISOString();
  if (!firstBody.includes("Due module") || !firstBody.includes(expectedEnd)) throw new Error("saved module name and actual scheduled end were not displayed");
  const afterFirst = readState();
  if (afterFirst.project.status !== "completed" || afterFirst.module.runtime_status !== "completed") throw new Error("authenticated request did not persist the due transition and project completion");
  const second = await fetch(`http://127.0.0.1:${port}/projects/1`, { headers: { cookie } });
  if (second.status !== 200) throw new Error("repeat signed-in request failed");
    const afterSecond = readState();
    if (JSON.stringify(afterFirst) !== JSON.stringify(afterSecond)) throw new Error("repeat HTTP request changed the fixed point");
    const runtimePage = await fetch(`http://127.0.0.1:${port}/projects/2`, { headers: { cookie } });
    const runtimeBody = await runtimePage.text();
    if (runtimePage.status !== 200 || !runtimeBody.includes("创建任务")) throw new Error("authenticated project detail did not render the task creation control");
    const manifest = JSON.parse(readFileSync(join(process.cwd(), ".next", "server", "server-reference-manifest.json"), "utf8")) as { node: Record<string, { exportedName?: string }> };
    const createTaskActionId = Object.entries(manifest.node).find(([, reference]) => reference.exportedName === "createTask")?.[0];
    if (!createTaskActionId) throw new Error("createTask server action reference is absent from the build manifest");
    const formData = new FormData();
    formData.append(`$ACTION_ID_${createTaskActionId}`, "");
    formData.append("projectId", "2");
    formData.append("moduleId", "2");
    formData.append("title", "Authenticated smoke task");
    formData.append("description", "created by an authenticated server action");
    formData.append("dueAt", "");
    const actionResponse = await fetch(`http://127.0.0.1:${port}/projects/2`, {
      method: "POST",
      headers: { cookie, origin: `http://127.0.0.1:${port}`, referer: `http://127.0.0.1:${port}/projects/2` },
      body: formData,
      redirect: "manual",
    });
    const actionBody = await actionResponse.text();
    const actionDb = new Database(fixture, { readonly: true });
    const createdTask = actionDb.prepare("SELECT id FROM project_tasks WHERE module_id=2 AND title=?").get("Authenticated smoke task");
    actionDb.close();
    if (!createdTask) throw new Error(`authenticated task creation action did not persist data (HTTP ${actionResponse.status}): ${actionBody.slice(0, 500)}`);
    for (const [route, marker] of [["/projects", "待处理摘要"], ["/community", "社区共建"]]) {
      const response = await fetch(`http://127.0.0.1:${port}${route}`, { headers: { cookie }, redirect: "manual" });
      if (response.status !== 200 || !(await response.text()).includes(marker)) throw new Error(`authenticated ${route} did not render`);
    }
    for (const [exportedName, bodyText, table] of [["taskUpdateAction", "HTTP submitted work", "task_updates"], ["taskCommentAction", "HTTP task discussion", "task_comments"]]) {
      const actionId = Object.entries(manifest.node).find(([, reference]) => reference.exportedName === exportedName)?.[0];
      if (!actionId) throw new Error(`${exportedName} action absent`);
      const body = new FormData(); body.append(`$ACTION_ID_${actionId}`, ""); body.append("projectId", "2"); body.append("moduleId", "2"); body.append("taskId", String((createdTask as { id: number }).id)); body.append("body", bodyText); body.append("kind", "progress");
      const response = await fetch(`http://127.0.0.1:${port}/projects/2`, { method: "POST", headers: { cookie, origin: `http://127.0.0.1:${port}` }, body });
      const detail = await response.text(); const check = new Database(fixture, { readonly: true });
      const persisted = check.prepare(`select id from ${table} where body=?`).get(bodyText); check.close();
      if (!persisted) throw new Error(`${exportedName} did not persist (HTTP ${response.status}): ${detail.slice(0, 200)}`);
    }
    const interactionReload = await fetch(`http://127.0.0.1:${port}/projects/2`, { headers: { cookie } });
    const interactionBody = await interactionReload.text();
    if (!interactionBody.includes("HTTP submitted work") || !interactionBody.includes("HTTP task discussion")) throw new Error("task submission/comments absent after real HTTP reload");
    const workflowActionId = Object.entries(manifest.node).find(([, reference]) => reference.exportedName === "workflowAction")?.[0];
    if (!workflowActionId) throw new Error("workflow server action is absent");
    const communityProject = await fetch(`http://127.0.0.1:${port}/projects/2`, { headers: { cookie: `rongshi_session=${adminToken}` } });
    const communityProjectBody = await communityProject.text();
    if (communityProjectBody.includes("完整流程与管理") || communityProjectBody.includes("创建任务") || !communityProjectBody.includes("社区管理员") || !communityProjectBody.includes("项目访客")) throw new Error("community admin project UI crossed role boundary");
    async function appendStage(sessionToken: string, name: string) {
      const body = new FormData();
      body.append(`$ACTION_ID_${workflowActionId}`, ""); body.append("projectId", "2"); body.append("action", "add_stage"); body.append("name", name); body.append("description", "HTTP workflow fixture");
      return fetch(`http://127.0.0.1:${port}/projects/2`, { method: "POST", headers: { cookie: `rongshi_session=${sessionToken}`, origin: `http://127.0.0.1:${port}` }, body });
    }
    await appendStage(adminToken, "Forbidden admin stage");
    await appendStage(token, "Appended HTTP stage");
    const workflowDb = new Database(fixture, { readonly: true });
    const appendedStage = workflowDb.prepare("SELECT id FROM project_stages WHERE name=?").get("Appended HTTP stage");
    const forbiddenStage = workflowDb.prepare("SELECT id FROM project_stages WHERE name=?").get("Forbidden admin stage");
    workflowDb.close();
    if (!appendedStage || forbiddenStage) throw new Error("HTTP workflow action authorization or persistence failed");
    const reloaded = await fetch(`http://127.0.0.1:${port}/projects/2`, { headers: { cookie } });
    if (!(await reloaded.text()).includes("Appended HTTP stage")) throw new Error("appended stage missing after reload");
    if (process.env.VERIFY_UI_SNAPSHOT && process.env.VERIFY_UI_CAPTURE_SCRIPT) {
      const snapshot = runtimeBody.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "").replace("<head>", `<head><base href="http://127.0.0.1:${port}/">`);
      writeFileSync(process.env.VERIFY_UI_SNAPSHOT, snapshot);
      const shoot = spawnSync(process.execPath, [process.env.VERIFY_UI_CAPTURE_SCRIPT, process.env.VERIFY_UI_SNAPSHOT, "--size", "desktop,phone", "--out", `${process.env.VERIFY_UI_SNAPSHOT}-shots`], { encoding: "utf8", timeout: 120000 });
      console.log(shoot.stdout, shoot.stderr);
      if (shoot.status !== 0) throw new Error("UI snapshot capture failed");
    }
    const homeResponse = await fetch(`http://127.0.0.1:${port}/`, { headers: { cookie } });
    const homeBody = await homeResponse.text();
    if (homeResponse.status !== 200 || !homeBody.includes("你好，Smoke User") || !homeBody.includes("正在读取本地时间") || !homeBody.includes("个人待办清单")) throw new Error("authenticated homepage identity, stable client-time fallback, or todo list was not rendered");
    const forumResponse = await fetch(`http://127.0.0.1:${port}/forum`, { headers: { cookie } });
    const forumBody = await forumResponse.text();
    if (forumResponse.status !== 200 || !forumBody.includes("NEW DISCUSSION") || !forumBody.includes("发布技术主题")) throw new Error("forum composer did not render");
    const memberAdmin = await fetch(`http://127.0.0.1:${port}/admin`, { headers: { cookie }, redirect: "manual" });
    if (memberAdmin.status < 300 || memberAdmin.status >= 400 || !memberAdmin.headers.get("location")?.includes("/")) throw new Error("member reached admin route");
    const adminResponse = await fetch(`http://127.0.0.1:${port}/admin`, { headers: { cookie: `rongshi_session=${adminToken}` } });
    const adminBody = await adminResponse.text();
    if (adminResponse.status !== 200 || !adminBody.includes("管理员控制台") || !adminBody.includes("成员管理")) throw new Error(`admin route did not render for admin session: HTTP ${adminResponse.status} ${serverLog.slice(-1500)}`);
    console.log("HTTP verification passed: authenticated /projects, /community and project detail; real task create/submission/comment actions and persisted reload; guest overview/no mutation; runtime/workflow actions; community admin project denial; personalized home/forum/admin");
  } finally {
    if (server && server.exitCode === null) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3000);
        server?.once("exit", () => { clearTimeout(timer); resolve(); });
        server?.kill();
      });
    }
    for (const suffix of ["", "-wal", "-shm"]) {
      for (let attempt = 0; attempt < 10 && existsSync(`${fixture}${suffix}`); attempt += 1) {
        try { rmSync(`${fixture}${suffix}`); } catch { await new Promise((resolve) => setTimeout(resolve, 100)); }
      }
      if (existsSync(`${fixture}${suffix}`)) throw new Error(`failed to clean isolated HTTP fixture: ${fixture}${suffix}`);
    }
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
