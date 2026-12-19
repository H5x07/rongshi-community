import { compare } from "bcryptjs";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { createSession } from "../../../../lib/auth";
import { db } from "../../../../lib/db";
import { users } from "../../../../lib/db/schema";
import { validateCredentials } from "../../../../lib/validation";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const credentials = validateCredentials(body);
  if (typeof credentials === "string") return NextResponse.json({ error: "用户名或密码错误" }, { status: 401 });
  const user = db.select().from(users).where(eq(users.username, credentials.username)).get();
  if (!user || !(await compare(credentials.password, user.passwordHash))) return NextResponse.json({ error: "用户名或密码错误" }, { status: 401 });
  await createSession(user.id);
  return NextResponse.json({ ok: true });
}
