import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { users, workspaces, workspaceMembers as members, workspacePlaylists as lists,
  workspaceProfiles as profiles, workspaceAnnouncements as notices, workspaceTasks as tasks } from "../db/schema";
import { WorkspaceError, workspaceUser, type WorkspaceIdentity } from "./index";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Input = Record<string, unknown>;

function check(value: unknown, message = "请求参数无效", status = 400): asserts value {
  if (!value) throw new WorkspaceError(status, message);
}
function key(value: unknown) {
  const id = Number(value);
  check(Number.isSafeInteger(id) && id > 0);
  return id;
}
function text(value: unknown, label: string, max: number) {
  check(typeof value === "string" && value.trim() && value.length <= max, `${label}需填写 1 至 ${max} 个字符`);
  return value.trim();
}
function active(tx: Tx, workspaceId: number, userId: number) {
  return tx.select().from(members).where(and(eq(members.workspaceId, workspaceId),
    eq(members.userId, userId), eq(members.status, "active"))).get();
}
function room(tx: Tx, actor: number, id: number) {
  const row = tx.select({ id: workspaces.id, name: workspaces.name, ownerId: workspaces.ownerId })
    .from(workspaces).where(eq(workspaces.id, id)).get();
  check(row, "工作区不存在", 404);
  const owner = row.ownerId === actor;
  check(owner || active(tx, id, actor), "你不是工作区成员", 403);
  return { ...row, owner };
}
function read(tx: Tx, r: ReturnType<typeof room>) {
  const id = r.id;
  const profile = tx.select().from(profiles).where(eq(profiles.workspaceId, id)).get() ?? null;
  const people = tx.select({ id: members.id, userId: members.userId, username: users.username, status: members.status })
    .from(members).innerJoin(users, eq(users.id, members.userId))
    .where(and(eq(members.workspaceId, id), r.owner ? undefined : eq(members.status, "active"))).all();
  const announcements = tx.select().from(notices).where(eq(notices.workspaceId, id)).orderBy(desc(notices.createdAt)).all();
  const items = tx.select({ id: tasks.id, title: tasks.title, description: tasks.description, status: tasks.status,
    assigneeId: tasks.assigneeId, assignee: users.username, createdAt: tasks.createdAt, updatedAt: tasks.updatedAt })
    .from(tasks).leftJoin(users, eq(users.id, tasks.assigneeId)).where(eq(tasks.workspaceId, id)).orderBy(desc(tasks.updatedAt)).all();
  const playlists = tx.select({ id: lists.id, name: lists.name, tracks: lists.tracks }).from(lists).where(eq(lists.workspaceId, id)).all();
  return { ...r, profile, people, announcements, tasks: items, playlists, completedTasks: items.filter(t => t.status === "done").length };
}

function execute(identity: WorkspaceIdentity, input: Input) {
  return db.transaction(tx => {
    const user = workspaceUser(tx, identity);
    const workspaceId = key(input.workspaceId);
    const r = room(tx, user.id, workspaceId);
    const action = input.action ?? "open";
    if (action !== "open" && action !== "completeTask") check(r.owner, "仅创建者可管理工作区", 403);
    const now = new Date();
    const taskTarget = () => and(eq(tasks.workspaceId, workspaceId), eq(tasks.id, key(input.taskId)));
    const noticeTarget = () => and(eq(notices.workspaceId, workspaceId), eq(notices.id, key(input.announcementId)));
    switch (action) {
      case "open": break;
      case "profile": {
        const coverUrl = String(input.cover || "").trim();
        check(!coverUrl || /^https:\/\//i.test(coverUrl), "封面只能使用 HTTPS 地址");
        const description = String(input.description || "").trim();
        check(description.length <= 1000, "简介过长");
        const fields = { description, coverUrl, updatedAt: now };
        tx.insert(profiles).values({ workspaceId, createdAt: now, ...fields })
          .onConflictDoUpdate({ target: profiles.workspaceId, set: fields }).run();
        break;
      }
      case "deleteProfile":
        check(tx.delete(profiles).where(eq(profiles.workspaceId, workspaceId)).run().changes, "资料不存在", 404);
        break;
      case "announce":
        tx.insert(notices).values({ workspaceId, authorId: user.id, body: text(input.body, "公告", 2000), createdAt: now, updatedAt: now }).run();
        break;
      case "editAnnouncement":
        check(tx.update(notices).set({ body: text(input.body, "公告", 2000), updatedAt: now }).where(noticeTarget()).run().changes, "公告不存在", 404);
        break;
      case "deleteAnnouncement":
        check(tx.delete(notices).where(noticeTarget()).run().changes, "公告不存在", 404);
        break;
      case "task":
      case "editTask": {
        const assigneeId = input.assigneeId ? key(input.assigneeId) : null;
        if (assigneeId) check(active(tx, workspaceId, assigneeId), "负责人不是成员");
        const fields = { title: text(input.title, "任务标题", 160), description: String(input.description || "").slice(0, 2000), assigneeId, updatedAt: now };
        if (action === "task") tx.insert(tasks).values({ workspaceId, ...fields, status: "pending", createdAt: now }).run();
        else check(tx.update(tasks).set(fields).where(taskTarget()).run().changes, "任务不存在", 404);
        break;
      }
      case "deleteTask":
        check(tx.delete(tasks).where(taskTarget()).run().changes, "任务不存在", 404);
        break;
      case "completeTask": {
        const target = taskTarget();
        const item = tx.select().from(tasks).where(target).get();
        check(item, "任务不存在", 404);
        check(item.assigneeId === user.id, "只能完成分配给自己的任务", 403);
        tx.update(tasks).set({ status: "done", updatedAt: now }).where(target).run();
        break;
      }
      default: throw new WorkspaceError(400, "不支持的操作");
    }
    return { user, current: read(tx, r) };
  }, { behavior: "immediate" });
}

export function runOverview(token: string | undefined, input: Input) {
  return execute({ token }, input);
}
export function completeTask(token: string | undefined, input: Input) {
  return execute({ token }, { ...input, action: "completeTask" });
}
export function runOverviewForUser(userId: number, input: Input) {
  return execute({ userId }, input);
}
