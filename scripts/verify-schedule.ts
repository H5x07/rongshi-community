import Database from "better-sqlite3";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";

const fixturePath = join(tmpdir(), `rongshi-schedule-${process.pid}.db`);
process.env.DATABASE_URL = fixturePath;
mkdirSync(tmpdir(), { recursive: true });
const raw = new Database(fixturePath);
raw.exec(`
  CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, detail TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL, owner_id INTEGER, deleted_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE project_history (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, actor_id INTEGER, kind TEXT NOT NULL, from_status TEXT, to_status TEXT, detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE TABLE project_stages (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL, order_index INTEGER NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE project_modules (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, stage_id INTEGER NOT NULL, module_type TEXT NOT NULL, display_name TEXT NOT NULL, order_index INTEGER NOT NULL, status TEXT NOT NULL, runtime_status TEXT NOT NULL, planned_start_at INTEGER, planned_end_at INTEGER, config TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
`);
raw.close();

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FAIL: ${message}`);
}
function makeDate(minutes: number) { return new Date(Date.UTC(2026, 0, 1, 0, minutes)); }
async function main() {
  const { db } = await import("../lib/db");
  const { projectModules, projectStages, projects } = await import("../lib/db/schema");
  const { advanceDueModules } = await import("../lib/projects");
  function createProject(modules: { stage: number; order: number; start?: Date; end?: Date }[]) {
    const now = makeDate(0);
    return db.transaction((tx) => {
      const project = tx.insert(projects).values({ name: "fixture", detail: "fixture", source: "member", status: "active", createdAt: now, updatedAt: now }).returning({ id: projects.id }).get();
      const stageIds = [1, 2, 3].map((order) => tx.insert(projectStages).values({ projectId: project.id, name: `stage-${order}`, description: "", orderIndex: order, status: order === 1 ? "current" : "upcoming", createdAt: now, updatedAt: now }).returning({ id: projectStages.id }).get().id);
      for (const module of modules) tx.insert(projectModules).values({ projectId: project.id, stageId: stageIds[module.stage - 1], moduleType: "task", displayName: `${module.stage}-${module.order}`, orderIndex: module.order, status: "active", runtimeStatus: "pending", plannedStartAt: module.start ?? null, plannedEndAt: module.end ?? null, config: "{}", createdAt: now, updatedAt: now }).run();
      return project.id;
    });
  }

try {
  const projectId = createProject([
    { stage: 1, order: 0, start: makeDate(5), end: makeDate(6) },
    { stage: 1, order: 1, end: makeDate(1) },
    { stage: 2, order: 0, end: makeDate(2) },
  ]);
  const blocked = advanceDueModules(projectId, makeDate(0));
  assert(blocked.changed, "initial evaluation may normalize stage status");
  assert(db.select().from(projectModules).where(eq(projectModules.projectId, projectId)).all().every((module) => module.runtimeStatus === "pending"), "later module remains pending behind future first module");
  advanceDueModules(projectId, makeDate(5));
  assert(db.select().from(projectModules).where(eq(projectModules.projectId, projectId)).all().find((module) => module.displayName === "1-0")?.runtimeStatus === "active", "future first module activates at start");
  advanceDueModules(projectId, makeDate(6));
  assert(db.select().from(projects).where(eq(projects.id, projectId)).get()?.status === "completed", "same request catches up all overdue modules across stages");
  const snapshot = JSON.stringify({ project: db.select().from(projects).where(eq(projects.id, projectId)).get(), stages: db.select().from(projectStages).where(eq(projectStages.projectId, projectId)).all(), modules: db.select().from(projectModules).where(eq(projectModules.projectId, projectId)).all() });
  const repeatDue = advanceDueModules(projectId, makeDate(6));
  assert(!repeatDue.changed, "repeating a fixed now is idempotent");
  assert(snapshot === JSON.stringify({ project: db.select().from(projects).where(eq(projects.id, projectId)).get(), stages: db.select().from(projectStages).where(eq(projectStages.projectId, projectId)).all(), modules: db.select().from(projectModules).where(eq(projectModules.projectId, projectId)).all() }), "fixed point preserves all values and updatedAt");
  const unscheduledProject = createProject([{ stage: 1, order: 0 }, { stage: 1, order: 1, end: makeDate(1) }]);
  advanceDueModules(unscheduledProject, makeDate(100));
  const unscheduledModules = db.select().from(projectModules).where(eq(projectModules.projectId, unscheduledProject)).all();
  assert(unscheduledModules[0]?.runtimeStatus === "active" && unscheduledModules[1]?.runtimeStatus === "pending", "unscheduled first module blocks later module");
  const emptyProject = createProject([]);
  advanceDueModules(emptyProject, makeDate(0));
  assert(db.select().from(projects).where(eq(projects.id, emptyProject)).get()?.status === "completed", "project with no modules completes safely");
  console.log("schedule verification passed: strict ordering, catch-up fixed point, idempotence, unscheduled blocking, empty project");
  } finally {
    db.$client.close();
    for (const suffix of ["", "-wal", "-shm"]) if (existsSync(`${fixturePath}${suffix}`)) rmSync(`${fixturePath}${suffix}`);
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
