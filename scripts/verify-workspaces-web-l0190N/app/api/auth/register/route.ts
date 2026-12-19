import { hashSync } from "bcryptjs";
import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "../../../../lib/db";
import { inviteCodes, profiles, users } from "../../../../lib/db/schema";
import { createSession, hashInvite } from "../../../../lib/auth";
import { validateCredentials } from "../../../../lib/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const credentials = validateCredentials(body);
    if (typeof credentials === "string" || typeof body.inviteCode !== "string" || body.inviteCode.trim().length < 6) return NextResponse.json({ error: typeof credentials === "string" ? credentials : "请输入有效邀请码" }, { status: 400 });
    const invite = db.select().from(inviteCodes).where(and(eq(inviteCodes.codeHash, hashInvite(body.inviteCode)), isNull(inviteCodes.usedBy))).get();
    if (!invite) return NextResponse.json({ error: "邀请码无效或已使用" }, { status: 400 });
    if (db.select().from(users).where(eq(users.username, credentials.username)).get()) return NextResponse.json({ error: "用户名已存在" }, { status: 409 });
    const now = new Date();
    const user = db.transaction((tx) => {
      const inserted = tx.insert(users).values({ username: credentials.username, passwordHash: hashSync(credentials.password, 12), role: invite.role, createdAt: now, updatedAt: now }).returning({ id: users.id }).get();
      tx.insert(profiles).values({ userId: inserted.id, displayName: credentials.username, createdAt: now, updatedAt: now }).run();
      const consumed = tx.update(inviteCodes).set({ usedBy: inserted.id, usedAt: now, updatedAt: now }).where(and(eq(inviteCodes.id, invite.id), isNull(inviteCodes.usedBy))).run();
      if (consumed.changes !== 1) throw new Error("Invite was already used");
      return inserted;
    });
    await createSession(user.id);
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: "注册失败，请稍后重试" }, { status: 500 }); }
}
