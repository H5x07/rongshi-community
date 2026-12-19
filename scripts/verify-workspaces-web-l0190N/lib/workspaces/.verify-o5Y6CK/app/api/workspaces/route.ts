import { NextRequest, NextResponse } from "next/server";
import { sameSite } from "./guard";
import { SESSION_COOKIE } from "../../../lib/auth";
import { runWorkspace, WorkspaceError } from "../../../lib/workspaces";

export async function POST(request: NextRequest) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
      !sameSite(request)) {
    return NextResponse.json({ error: "请求格式无效" }, { status: 400 });
  }
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return NextResponse.json({ error: "请求参数无效" }, { status: 400 });
  }
  try {
    return NextResponse.json(runWorkspace(request.cookies.get(SESSION_COOKIE)?.value, input));
  } catch (e) {
    if (!(e instanceof WorkspaceError)) throw e;
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
}
