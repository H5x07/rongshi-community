import Database from "better-sqlite3";
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { and, eq } from "drizzle-orm";

const fixture = join(tmpdir(), `rongshi-runtime-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = fixture;

function cleanup() {
  for (const suffix of ["", "-wal", "-shm"]) if (existsSync(`${fixture}${suffix}`)) rmSync(`${fixture}${suffix}`);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`FAIL: ${message}`);
}

function expectError(run: () => unknown, includes: string, description: string) {
  try {
    run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    assert(message.includes(includes), `${description} returned unexpected error: ${message}`);
    return;
  }
  throw new Error(`FAIL: ${description} was accepted`);
}

async function main() {
  const migration = spawnSync(process.execPath, [join(process.cwd(), "node_modules", "drizzle-kit", "bin.cjs"), "migrate"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: fixture },
    encoding: "utf8",
  });
  if (migration.status !== 0) {
    cleanup();
    throw new Error(`isolated fixture migration failed\n${migration.stdout ?? ""}\n${migration.stderr ?? ""}`);
  }

  const { db } = await import("../lib/db");
    const { assignmentSlots, projectMembers, projectModules, projectStages, projectTasks, projects, proposals, recruitmentApplications, users, voteResponses } = await import("../lib/db/schema");
    const {
      applyForRecruitment,
      assignProjectRole,
      castProjectVote,
      createAssignmentRole,
      createProjectProposal,
    createProjectTask,
    reviewRecruitmentApplication,
    saveProjectVote,
    updateProjectProposal,
    updateProjectTask,
  } = await import("../lib/project-runtime");

  try {
    const now = new Date("2026-01-01T00:00:00.000Z");
    for (const [id, username, role] of [[1, "owner", "member"], [2, "member_two", "member"], [3, "member_three", "member"], [4, "member_four", "member"]] as const) {
      db.insert(users).values({ id, username, passwordHash: "fixture", role, createdAt: now, updatedAt: now }).run();
    }

    function projectWithModule(type: "recruitment" | "vote" | "proposal" | "assignment" | "task", config: Record<string, unknown>, memberIds: number[]) {
      return db.transaction((tx) => {
        const project = tx.insert(projects).values({ name: `runtime ${type}`, detail: "isolated fixture", source: "member", status: "active", ownerId: 1, createdAt: now, updatedAt: now }).returning({ id: projects.id }).get();
        for (const memberId of [1, ...memberIds]) tx.insert(projectMembers).values({ projectId: project.id, userId: memberId, role: memberId === 1 ? "owner" : "member", status: "active", joinedAt: now, createdAt: now, updatedAt: now }).run();
        const stage = tx.insert(projectStages).values({ projectId: project.id, name: "Active stage", description: "", orderIndex: 0, status: "current", createdAt: now, updatedAt: now }).returning({ id: projectStages.id }).get();
        const module = tx.insert(projectModules).values({ projectId: project.id, stageId: stage.id, moduleType: type, displayName: type, orderIndex: 0, status: "active", runtimeStatus: "active", config: JSON.stringify(config), createdAt: now, updatedAt: now }).returning({ id: projectModules.id }).get();
        return { projectId: project.id, moduleId: module.id };
      });
    }

    const recruitment = projectWithModule("recruitment", { capacity: 10, approval: "manual" }, []);
    applyForRecruitment(2, recruitment.projectId, recruitment.moduleId, "I can help", "");
    expectError(() => applyForRecruitment(2, recruitment.projectId, recruitment.moduleId, "duplicate", ""), "已有待审核", "duplicate active application");
    const savedApplication = db.select().from(recruitmentApplications).where(eq(recruitmentApplications.moduleId, recruitment.moduleId)).get();
    assert(savedApplication?.status === "pending", "the first application remains pending");
    reviewRecruitmentApplication(1, recruitment.projectId, recruitment.moduleId, savedApplication.id, "approved");
    const joined = db.select().from(projectMembers).where(and(eq(projectMembers.projectId, recruitment.projectId), eq(projectMembers.userId, 2), eq(projectMembers.status, "active"))).get();
    assert(Boolean(joined), "approval creates active project membership");

    const voteFixture = projectWithModule("vote", { question: "Choose", options: ["yes", "no"], deadline: "", anonymous: false, passRule: "majority", passThreshold: 50 }, [2]);
    expectError(() => saveProjectVote(1, voteFixture.projectId, voteFixture.moduleId, "Choose", "only one", "", "false", "majority", "50"), "2 至 12 项", "invalid vote configuration");
    saveProjectVote(1, voteFixture.projectId, voteFixture.moduleId, "Choose", "yes\nno", "", "false", "majority", "50");
    castProjectVote(2, voteFixture.projectId, voteFixture.moduleId, "yes");
    expectError(() => castProjectVote(2, voteFixture.projectId, voteFixture.moduleId, "no"), "只能投票一次", "duplicate vote");
    assert(db.select().from(voteResponses).all().length === 1, "unique vote constraint leaves exactly one response");

    const expiredVote = projectWithModule("vote", { question: "Expired", options: ["yes", "no"], deadline: "", anonymous: false, passRule: "majority", passThreshold: 50 }, [2]);
    saveProjectVote(1, expiredVote.projectId, expiredVote.moduleId, "Expired", "yes\nno", "2000-01-01", "false", "majority", "50");
    expectError(() => castProjectVote(2, expiredVote.projectId, expiredVote.moduleId, "yes"), "已截止", "deadline rejection");

    const assignedTaskFixture = projectWithModule("task", { claimMode: "assigned", dueDate: "" }, [2, 3]);
    createProjectTask(1, assignedTaskFixture.projectId, assignedTaskFixture.moduleId, "Assigned task", "", "");
    const assignedTask = db.select().from(projectTasks).where(eq(projectTasks.moduleId, assignedTaskFixture.moduleId)).get();
    assert(assignedTask, "task was created");
    expectError(() => updateProjectTask(2, assignedTaskFixture.projectId, assignedTaskFixture.moduleId, assignedTask.id, "claim", "", ""), "关闭自由认领", "disabled task claim policy");
    updateProjectTask(1, assignedTaskFixture.projectId, assignedTaskFixture.moduleId, assignedTask.id, "assign", "", "2");
    expectError(() => updateProjectTask(3, assignedTaskFixture.projectId, assignedTaskFixture.moduleId, assignedTask.id, "status", "done", ""), "只有任务负责人", "unassigned member status denial");
    updateProjectTask(2, assignedTaskFixture.projectId, assignedTaskFixture.moduleId, assignedTask.id, "status", "in_progress", "");
    assert(db.select().from(projectTasks).where(eq(projectTasks.id, assignedTask.id)).get()?.status === "in_progress", "assignee may update task status");

    const openTaskFixture = projectWithModule("task", { claimMode: "open", dueDate: "" }, [2]);
    createProjectTask(1, openTaskFixture.projectId, openTaskFixture.moduleId, "Claimable task", "", "");
    const openTask = db.select().from(projectTasks).where(eq(projectTasks.moduleId, openTaskFixture.moduleId)).get();
    assert(openTask, "claimable task was created");
    updateProjectTask(2, openTaskFixture.projectId, openTaskFixture.moduleId, openTask.id, "claim", "", "");
    assert(db.select().from(projectTasks).where(eq(projectTasks.id, openTask.id)).get()?.assigneeId === 2, "open claim policy assigns the task to the member");

    const assignmentFixture = projectWithModule("assignment", { mode: "manual", slots: [] }, [2]);
    createAssignmentRole(1, assignmentFixture.projectId, assignmentFixture.moduleId, "Coordinator", "Coordinate the work");
    const slot = db.select().from(assignmentSlots).where(eq(assignmentSlots.moduleId, assignmentFixture.moduleId)).get();
    assert(slot?.name === "Coordinator", "manager can create an assignment role slot");
    assert((JSON.parse(db.select().from(projectModules).where(eq(projectModules.id, assignmentFixture.moduleId)).get()?.config ?? "{}") as { slots?: string[] }).slots?.includes("Coordinator"), "assignment slots persist into the module config");
    assignProjectRole(1, assignmentFixture.projectId, assignmentFixture.moduleId, slot.id, 2);
    assert(db.select().from(assignmentSlots).where(eq(assignmentSlots.id, slot.id)).get()?.memberId === 2, "manager can assign a slot to an active project member");

    const proposalFixture = projectWithModule("proposal", { reviewRequired: true }, [2, 4]);
    createProjectProposal(2, proposalFixture.projectId, proposalFixture.moduleId, "Proposal", "Details");
    const proposal = db.select().from(proposals).where(eq(proposals.moduleId, proposalFixture.moduleId)).get();
    assert(proposal, "proposal was created");
    expectError(() => updateProjectProposal(4, proposalFixture.projectId, proposalFixture.moduleId, proposal.id, "accepted"), "仅项目所有者", "non-owner workflow denial");
    updateProjectProposal(1, proposalFixture.projectId, proposalFixture.moduleId, proposal.id, "accepted");
    assert(db.select().from(proposals).where(eq(proposals.id, proposal.id)).get()?.status === "accepted", "owner may update proposal status");

    expectError(() => createProjectProposal(2, proposalFixture.projectId, recruitment.moduleId, "Cross-project", "Denied"), "不属于此项目", "module/project mismatch denial");
    const runtime = await import("../lib/project-runtime");
    const { readProjectRuntime } = await import("../lib/projects");
    const self = projectWithModule("assignment", { mode: "selfSelect", slots: [] }, [2, 3]);
    createAssignmentRole(1, self.projectId, self.moduleId, "Engineer", "Build", "Development");
    const selfSlot = db.select().from(assignmentSlots).where(eq(assignmentSlots.moduleId, self.moduleId)).get()!;
    expectError(() => runtime.claimProjectRole(4, self.projectId, self.moduleId, selfSlot.id), "仅项目成员", "outsider claim");
    runtime.claimProjectRole(2, self.projectId, self.moduleId, selfSlot.id);
    expectError(() => runtime.claimProjectRole(3, self.projectId, self.moduleId, selfSlot.id), "已被其他成员", "atomic claim loser");
    const displayed = readProjectRuntime(self.projectId, 2)!.runtimeByModule[self.moduleId].slots[0];
    assert(displayed.group === "Development" && displayed.memberName === "member_two", "group and assignee read model");
    db.update(projectMembers).set({ status: "left" }).where(and(eq(projectMembers.projectId, self.projectId), eq(projectMembers.userId, 2))).run();
    assert(readProjectRuntime(self.projectId, 1)!.runtimeByModule[self.moduleId].slots[0].memberName?.includes("member_two"), "former assignee remains displayed");
    const best = projectWithModule("vote", {}, [2, 3]);
    saveProjectVote(1, best.projectId, best.moduleId, "Best", ["A", "B", "C"], "", false, "majority", 50, "best");
    castProjectVote(1, best.projectId, best.moduleId, "A"); castProjectVote(2, best.projectId, best.moduleId, "A"); castProjectVote(3, best.projectId, best.moduleId, "B");
    expectError(() => saveProjectVote(1, best.projectId, best.moduleId, "Best", ["A", "B", "C"], "", false, "majority", 50, "threshold"), "已有投票记录", "settlement mode immutable");
    expectError(() => saveProjectVote(1, best.projectId, best.moduleId, "Best", ["A", "B", "C"], "2030-01-01", false, "majority", 50, "best"), "已有投票记录", "deadline immutable");
    runtime.closeProjectVote(1, best.projectId, best.moduleId, "done");
    const settled = JSON.parse(db.select().from(projectModules).where(eq(projectModules.id, best.moduleId)).get()!.config);
    assert(settled.settlement.winners.join() === "A" && settled.settlement.total === 3, "best settlement persisted");
    expectError(() => saveProjectVote(1, best.projectId, best.moduleId, "Best", ["A", "B", "C"], "", false, "majority", 50, "best"), "已经结束", "closed config cannot erase closure");
    console.log("runtime verification passed: duplicate applications, approval membership, duplicate/deadline/invalid votes, claim policy, assignee authorization, assignment slots, manager-only workflow actions, project/module binding");
  } finally {
    db.$client.close();
    cleanup();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
