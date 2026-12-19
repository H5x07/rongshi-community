import Database from "better-sqlite3";
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq } from "drizzle-orm";

const fixture = join(tmpdir(), `rongshi-content-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = fixture;
function cleanup() { for (const suffix of ["", "-wal", "-shm"]) if (existsSync(`${fixture}${suffix}`)) rmSync(`${fixture}${suffix}`); }
function assert(condition: unknown, message: string) { if (!condition) throw new Error(`FAIL: ${message}`); }
function expectError(run: () => unknown, text: string, label: string) { try { run(); } catch (error) { assert(error instanceof Error && error.message.includes(text), `${label}: unexpected error`); return; } throw new Error(`FAIL: ${label} accepted`); }
async function main() {
  const migration = spawnSync(process.execPath, [join(process.cwd(), "node_modules", "drizzle-kit", "bin.cjs"), "migrate"], { cwd: process.cwd(), env: { ...process.env, DATABASE_URL: fixture }, encoding: "utf8" });
  if (migration.status !== 0) throw new Error(`${migration.stdout}\n${migration.stderr}`);
  const { db } = await import("../lib/db");
  const { users, communitySupports, projects, projectStages, projectModules, projectMembers, projectTasks } = await import("../lib/db/schema");
  const content = await import("../lib/community-content");
  const dashboard = await import("../lib/dashboard");
  try {
    const now = new Date("2026-01-01T00:00:00Z");
    for (const [id, username, role] of [[1,"author","member"],[2,"other","member"],[3,"admin","admin"]] as const) db.insert(users).values({ id, username, passwordHash:"fixture", role, createdAt:now, updatedAt:now }).run();
    expectError(() => content.createForumPost(1, " ", "body", "", ""), "标题必填", "blank post title");
    expectError(() => content.createForumPost(1, "title", "x".repeat(20001), "", ""), "不能超过 20000", "oversized post");
    const post = content.createForumPost(1,"Markdown title","## plain text\n<script>alert(1)</script>","tools","sql, test");
    expectError(() => content.createForumComment(2,post.id,"  "), "评论必填", "blank comment");
    const comment = content.createForumComment(2,post.id,"Useful reply");
    expectError(() => content.editForumPost(2,"member",post.id,"Changed","Body"), "无权编辑", "post ownership");
    expectError(() => content.editForumComment(1,"member",comment.id,"Changed"), "无权编辑", "comment ownership");
    content.editForumPost(1,"member",post.id,"Edited title","Body");
    content.editForumComment(2,"member",comment.id,"Edited comment");
    expectError(() => content.moderateForumContent("member","post",post.id,"hidden"), "仅管理员", "forum moderation role");
    content.moderateForumContent("admin","post",post.id,"archived");
    expectError(() => content.createForumComment(2,post.id,"should fail"), "不存在或已归档", "archived post comment");
    const entry = content.createCommunityEntry(1,"feature","Add dark mode","Please consider a dark theme");
    assert(content.toggleCommunitySupport(2,entry.id), "first support adds support");
    assert(db.select().from(communitySupports).all().length === 1, "one persisted support");
    assert(!content.toggleCommunitySupport(2,entry.id), "second support withdraws support");
    assert(db.select().from(communitySupports).all().length === 0, "withdraw removes support row");
    expectError(() => content.moderateCommunityEntry("member",entry.id,"planned",""), "仅管理员", "suggestion moderation role");
    content.moderateCommunityEntry("admin",entry.id,"planned","Accepted for planning");
    const scoped = dashboard.getDashboardData(1, new Date("2025-01-01T00:00:00Z"));
    assert(scoped.projects.length === 0 && scoped.tasks.length === 0 && scoped.schedules.length === 0, "dashboard is scoped to requesting user's project relationships and assignments");
    const projectList = await import("../lib/project-list");
    const { readProjectWorkflow } = await import("../lib/projects");
    const timestamps = { createdAt: now, updatedAt: now };
    const personal = db.insert(projects).values({ name: "Personal", detail: "fixture", source: "member", status: "active", ownerId: 1, ...timestamps }).returning().get();
    const official = db.insert(projects).values({ name: "Official", detail: "fixture", source: "official", status: "active", ownerId: 2, ...timestamps }).returning().get();
    const past = db.insert(projects).values({ name: "Past", detail: "fixture", source: "member", status: "completed", ownerId: 1, ...timestamps }).returning().get();
    db.insert(projectMembers).values({ projectId: official.id, userId: 1, role: "member", status: "left", joinedAt: now, ...timestamps }).run();
    // Insert stages and modules out of workflow order while respecting one-active-module-per-project.
    const later = db.insert(projectStages).values({ projectId: personal.id, name: "Later", orderIndex: 1, status: "upcoming", ...timestamps }).returning().get();
    const first = db.insert(projectStages).values({ projectId: personal.id, name: "First", orderIndex: 0, status: "current", ...timestamps }).returning().get();
    const archived = db.insert(projectStages).values({ projectId: personal.id, name: "Archived", orderIndex: -1, status: "archived", ...timestamps }).returning().get();
    const addModule = (projectId: number, stageId: number, displayName: string, orderIndex: number, runtimeStatus: "active" | "pending" | "completed", plannedStartAt?: Date) => db.insert(projectModules).values({ projectId, stageId, moduleType: "task", displayName, orderIndex, status: "active", runtimeStatus, config: "{}", plannedStartAt, ...timestamps }).returning().get();
    addModule(personal.id, archived.id, "Archived completed", 0, "completed");
    addModule(personal.id, later.id, "Later completed", 0, "completed");
    addModule(personal.id, first.id, "Second module", 1, "completed");
    const current = addModule(personal.id, first.id, "First module", 0, "active");
    const future = addModule(personal.id, later.id, "Future", 1, "pending", new Date("2030-01-01T00:00:00Z"));
    addModule(personal.id, archived.id, "Archived schedule", 1, "pending", new Date("2030-01-01T00:00:00Z"));
    addModule(personal.id, later.id, "Overdue pending", 2, "pending", new Date("2020-01-01T00:00:00Z"));
    const officialStage = db.insert(projectStages).values({ projectId: official.id, name: "Official stage", orderIndex: 0, status: "current", ...timestamps }).returning().get();
    const officialModule = addModule(official.id, officialStage.id, "Official module", 0, "active");
    for (const [projectId, moduleId, title, dueAt] of [[personal.id, current.id, "Undated", undefined], [personal.id, current.id, "Due first", now], [personal.id, future.id, "Future hidden", now], [official.id, officialModule.id, "Removed member hidden", now]] as const) {
      db.insert(projectTasks).values({ projectId, moduleId, title, description: "", assigneeId: 1, creatorId: 1, status: "todo", dueAt, ...timestamps }).run();
    }
    const home = dashboard.getDashboardData(1, now);
    assert(home.projects.length === 1 && home.projects[0].id === personal.id, "home contains only active related projects");
    const card = projectList.listActivePersonalProjects(1)[0];
    assert(card.currentModule === "First module" && card.currentStage === "First", "cards follow stage and module workflow order, excluding archived stages");
    assert(home.projects[0].currentModule === readProjectWorkflow(personal.id)?.currentModule?.displayName && home.projects[0].currentModule === card.currentModule, "home, cards and detail agree on current module");
    assert(projectList.listActiveOfficialProjects()[0].currentModule === "Official module", "official cards also include workflow fields");
    assert(home.tasks.length === 2 && home.tasks[0].title === "Due first", "tasks exclude future modules and removed memberships, with dated tasks first");
    assert(home.schedules.length === 1 && home.schedules[0].id === future.id, "future schedule excludes archived stages and overdue pending modules");
    assert(projectList.listPastProjects(1).some((project) => project.id === past.id), "completed personal projects remain reachable in past projects");
    console.log("community-content verification passed: validation, ownership, moderation, unique support toggle, dashboard scoping, workflow ordering, task visibility, future schedules and past projects");
  } finally { db.$client.close(); cleanup(); }
}
main().catch((error) => { console.error(error); cleanup(); process.exitCode = 1; });
