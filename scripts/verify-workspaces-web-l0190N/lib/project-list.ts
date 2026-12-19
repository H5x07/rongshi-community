import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "./db";
import { projects, projectMembers, projectHistory, recruitmentApplications, proposals, projectTasks, projectModules, projectStages } from "./db/schema";
export function filteredProjects(userId: number, filters: { q?: string; status?: string; role?: string; recruiting?: string }) {
  const validStatuses = new Set(["draft", "recruiting", "active", "paused", "completed", "archived"]);
  const status = filters.status && validStatuses.has(filters.status) ? filters.status : undefined;
  return db.select().from(projects).where(and(
    isNull(projects.deletedAt),
    filters.q ? sql`instr(lower(${projects.name} || ' ' || ${projects.detail}), lower(${filters.q.slice(0, 160)})) > 0` : undefined,
     status ? sql`${projects.status} = ${status}` : undefined,
    filters.role === "owner" ? eq(projects.ownerId, userId) : filters.role === "manager" ? sql`(${projects.ownerId} = ${userId} or exists(select 1 from project_members m where m.project_id = ${projects.id} and m.user_id = ${userId} and m.status = 'active' and m.role = 'project_admin'))` : filters.role === "member" ? sql`(${projects.ownerId} = ${userId} or exists(select 1 from project_members m where m.project_id = ${projects.id} and m.user_id = ${userId} and m.status = 'active'))` : undefined,
    filters.recruiting === "true" ? sql`(${projects.status} = 'recruiting' or (${projects.status} = 'active' and exists(select 1 from project_modules m where m.project_id = ${projects.id} and m.module_type = 'recruitment' and m.status = 'active' and m.runtime_status = 'active')))` : undefined,
  )).orderBy(desc(projects.updatedAt), desc(projects.id)).all();
}

const projectCardSelection = {
  id: projects.id,
  name: projects.name,
  detail: projects.detail,
  source: projects.source,
  status: projects.status,
  ownerId: projects.ownerId,
  updatedAt: projects.updatedAt,
};

export function withCurrentWorkflow<T extends { id: number }>(items: T[]) {
  const currentModules = items.length ? db.select({ projectId: projectModules.projectId, moduleName: projectModules.displayName, moduleType: projectModules.moduleType, stageName: projectStages.name })
    .from(projectModules).innerJoin(projectStages, eq(projectStages.id, projectModules.stageId))
    .where(and(inArray(projectModules.projectId, items.map((project) => project.id)), eq(projectModules.status, "active"), eq(projectModules.runtimeStatus, "active"), sql`${projectStages.status} != 'archived'`))
    .orderBy(asc(projectStages.orderIndex), asc(projectStages.id), asc(projectModules.orderIndex), asc(projectModules.id)).all() : [];
  const currentByProject = new Map<number, typeof currentModules[number]>();
  for (const module of currentModules) {
    if (!currentByProject.has(module.projectId)) currentByProject.set(module.projectId, module);
  }
  return items.map((project) => {
    const current = currentByProject.get(project.id);
    return { ...project, currentStage: current?.stageName ?? null, currentModule: current?.moduleName ?? null, currentModuleType: current?.moduleType ?? null };
  });
}

export function listActiveOfficialProjects() {
  return withCurrentWorkflow(db.select(projectCardSelection).from(projects)
    .where(and(isNull(projects.deletedAt), eq(projects.source, "official"), eq(projects.status, "active")))
    .orderBy(desc(projects.updatedAt), desc(projects.id)).all());
}

export function listActivePersonalProjects(userId: number) {
  return withCurrentWorkflow(db.select(projectCardSelection).from(projects)
    .where(and(
      isNull(projects.deletedAt),
      eq(projects.source, "member"),
      eq(projects.status, "active"),
      or(
        eq(projects.ownerId, userId),
        sql`exists(select 1 from project_members m where m.project_id = ${projects.id} and m.user_id = ${userId} and m.status = 'active')`,
      ),
    ))
    .orderBy(desc(projects.updatedAt), desc(projects.id)).all());
}

export function listOtherPersonalProjects(userId: number) {
  return db.select(projectCardSelection).from(projects)
    .where(and(
      isNull(projects.deletedAt),
      eq(projects.source, "member"),
      sql`${projects.status} IN ('draft','recruiting','paused')`,
      or(
        eq(projects.ownerId, userId),
        sql`exists(select 1 from project_members m where m.project_id = ${projects.id} and m.user_id = ${userId} and m.status = 'active')`,
      ),
    ))
    .orderBy(desc(projects.updatedAt), desc(projects.id)).all();
}

export function listPastProjects(userId: number) {
  return db.select(projectCardSelection).from(projects)
    .where(and(
      isNull(projects.deletedAt),
      sql`${projects.status} IN ('completed','archived')`,
      or(
        eq(projects.source, "official"),
        and(
          eq(projects.source, "member"),
          or(
            eq(projects.ownerId, userId),
            sql`exists(select 1 from project_members m where m.project_id = ${projects.id} and m.user_id = ${userId})`,
          ),
        ),
      ),
    ))
    .orderBy(desc(projects.updatedAt), desc(projects.id)).all();
}

export function projectInbox(userId: number) {
  const memberships = db.select().from(projectMembers).where(and(eq(projectMembers.userId, userId), eq(projectMembers.status, "active"))).all();
  const all = db.select().from(projects).where(isNull(projects.deletedAt)).all();
  const joined = new Set(all.filter((p) => p.ownerId === userId || memberships.some((m) => m.projectId === p.id)).map((p) => p.id));
  const managed = new Set(all.filter((p) => p.ownerId === userId || memberships.some((m) => m.projectId === p.id && m.role === "project_admin")).map((p) => p.id));
  const activeModules = new Set(db.select().from(projectModules).where(and(eq(projectModules.status, "active"), eq(projectModules.runtimeStatus, "active"))).all().filter((m) => all.some((p) => p.id === m.projectId && p.status === "active")).map((m) => m.id));
  const notArchivedModules = new Set(db.select().from(projectModules).where(eq(projectModules.status, "active")).all().filter((m) => all.some((p) => p.id === m.projectId && p.status !== "archived")).map((m) => m.id));
  return { applications: db.select().from(recruitmentApplications).where(eq(recruitmentApplications.status, "pending")).all().filter((a) => managed.has(a.projectId) && notArchivedModules.has(a.moduleId)).length,
    proposals: db.select().from(proposals).where(eq(proposals.status, "open")).all().filter((a) => managed.has(a.projectId) && notArchivedModules.has(a.moduleId)).length,
    unassigned: db.select().from(projectTasks).where(sql`${projectTasks.assigneeId} is null and ${projectTasks.status} != 'done'`).all().filter((a) => managed.has(a.projectId) && activeModules.has(a.moduleId)).length,
    mine: db.select().from(projectTasks).where(and(eq(projectTasks.assigneeId, userId), sql`${projectTasks.status} != 'done'`)).all().filter((a) => joined.has(a.projectId) && activeModules.has(a.moduleId)).length,
    events: db.select().from(projectHistory).orderBy(desc(projectHistory.createdAt), desc(projectHistory.id)).all().filter((a) => joined.has(a.projectId)).slice(0, 8) };
}
