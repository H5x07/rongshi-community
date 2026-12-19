import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { eq } from "drizzle-orm";
import { notificationHref } from "../lib/notification-target";

async function main() {
  const dir = mkdtempSync(join(tmpdir(), "rongshi-notifications-"));
  process.env.DATABASE_URL = join(dir, "fixture.db");
  let closeDb: (() => void) | undefined;
  try {
    const migration = spawnSync(process.execPath, ["node_modules/drizzle-kit/bin.cjs", "migrate"], { env: process.env, encoding: "utf8" });
    assert.equal(migration.status, 0, migration.stdout + migration.stderr);
    const { db } = await import("../lib/db");
    closeDb = () => db.$client.close();
    const s = await import("../lib/db/schema");
    const r = await import("../lib/project-runtime");
    const now = new Date();
    for (let id = 1; id <= 3; id++) db.insert(s.users).values({ id, username: `fixture${id}`, passwordHash: "unused", role: "member", createdAt: now, updatedAt: now }).run();
    db.insert(s.projects).values({ id: 1, name: "Notification fixture", detail: "verify", ownerId: 1, source: "member", status: "active", createdAt: now, updatedAt: now }).run();
    for (const userId of [2, 3]) db.insert(s.projectMembers).values({ projectId: 1, userId, role: "member", status: "active", joinedAt: now, createdAt: now, updatedAt: now }).run();
    db.insert(s.projectStages).values({ id: 1, projectId: 1, name: "Stage", orderIndex: 0, status: "current", createdAt: now, updatedAt: now }).run();
    db.insert(s.projectModules).values({ id: 1, projectId: 1, stageId: 1, moduleType: "proposal", displayName: "proposal", orderIndex: 0, status: "active", runtimeStatus: "active", config: "{}", createdAt: now, updatedAt: now }).run();

    assert(r.createProjectProposal(2, 1, 1, "Proposal", "Body").ok);
    const proposal = db.select().from(s.proposals).get()!;
    const body = "Comment discussion ".repeat(5);
    assert(r.createProposalComment(3, 1, 1, proposal.id, body).ok);
    const commentNotifications = () => db.select().from(s.notifications).where(eq(s.notifications.type, "proposal_comment")).all();
    const notices = commentNotifications();
    assert.equal(notices.length, 1, "Only the proposal author should receive a comment notification");
    assert.equal(notices[0].recipientId, 2);
    assert.equal(notices[0].actorId, 3);
    assert.equal(notices[0].type, "proposal_comment");
    assert.equal(notices[0].entityType, "project");
    assert.equal(notices[0].entityId, 1);
    assert.equal(notices[0].title, "你的提案有新讨论");
    assert.equal(notices[0].body, `${proposal.title}：${body.slice(0, 60)}`);
    assert.equal(notices.some((item) => item.recipientId === 3), false, "The commenter must not receive their own notification");
    assert(r.createProposalComment(2, 1, 1, proposal.id, "Author follow-up").ok);
    assert.deepEqual(commentNotifications(), notices, "An author commenting on their own proposal must not add notifications");
    assert.equal(db.select().from(s.proposalComments).all().length, 2);

    const projectCases: [string, string][] = [
      ["proposal_comment", "proposals"], ["proposal", "proposals"], ["proposal_status", "proposals"],
      ["task_status", "tasks"], ["task_comment", "tasks"], ["vote", "votes"],
      ["recruitment", "members"], ["membership_invite", "members"], ["membership_removed", "members"],
      ["membership_role", "members"], ["owner", "members"], ["ownership", "members"],
      ["lifecycle", "overview"], ["project_edit", "overview"], ["project_created", "overview"],
      ["discussion", "discussion"], ["content", "discussion"], ["project_content", "discussion"],
    ];
    for (const [type, view] of projectCases) assert.equal(notificationHref({ type, entityType: "project", entityId: 1 }), `/projects/1?view=${view}`, type);
    assert.equal(notificationHref({ type: "unknown", entityType: "project", entityId: 1 }), "/projects/1");
    for (const entityType of [null, "discussion"]) assert.equal(notificationHref({ type: "proposal_comment", entityType, entityId: 1 }), "/notifications");
    for (const entityId of [null, 0, -1, 1.5, NaN, Infinity]) assert.equal(notificationHref({ type: "proposal_comment", entityType: "project", entityId }), "/notifications");
    assert.deepEqual(db.$client.pragma("foreign_key_check"), []);
  } finally {
    try { closeDb?.(); } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  console.log("Notification verification passed: isolated migrations, proposal author-only comments, no self-notification, notification links and invalid-target fallbacks");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
