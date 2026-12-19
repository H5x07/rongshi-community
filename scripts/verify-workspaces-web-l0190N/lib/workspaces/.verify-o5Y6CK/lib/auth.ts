import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "./db";
import { profiles, sessions, users } from "./db/schema";

export const SESSION_COOKIE = "rongshi_session";
const SESSION_DAYS = 14;

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("hex");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86400000);
  db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt, createdAt: now, updatedAt: now }).run();
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", expires: expiresAt, path: "/" });
}

export async function getCurrentUser() {
  const previewUserId = process.env.UI_PREVIEW_USER_ID ? Number(process.env.UI_PREVIEW_USER_ID) : 0;
  if (Number.isSafeInteger(previewUserId) && previewUserId > 0) {
    const preview = db.select({ id: users.id, username: users.username, role: users.role, displayName: profiles.displayName })
      .from(users).leftJoin(profiles, eq(profiles.userId, users.id)).where(and(eq(users.id, previewUserId), isNull(users.disabledAt))).get();
    if (preview) return preview;
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const result = db.select({ id: users.id, username: users.username, role: users.role, displayName: profiles.displayName })
    .from(sessions).innerJoin(users, eq(sessions.userId, users.id)).leftJoin(profiles, eq(profiles.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date()), isNull(users.disabledAt))).get();
  return result ?? null;
}

export async function destroySession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token))).run();
  cookieStore.delete(SESSION_COOKIE);
}

export function hashInvite(code: string) { return hashToken(code.trim().toUpperCase()); }
