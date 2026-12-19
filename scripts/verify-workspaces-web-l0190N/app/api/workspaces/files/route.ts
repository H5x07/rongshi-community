import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "../../../../lib/auth";
import { resource, uploadAsset, WorkspaceError } from "../../../../lib/workspaces";
import { limit } from "../../../../lib/workspaces/options";
import { sameSite } from "../guard";

function params(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  return { workspaceId: Number(q.get("workspaceId")), playlistId: Number(q.get("playlistId")),
    version: Number(q.get("version")), hash: q.get("hash"), fileId: q.get("fileId") };
}

function failure(e: unknown) {
  if (!(e instanceof WorkspaceError)) throw e;
  return NextResponse.json({ error: e.message }, { status: e.status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  try {
    if (!sameSite(request) || request.headers.get("x-workbench") !== "upload") throw new WorkspaceError(403, "请求来源无效");
    const result = await uploadAsset(request.cookies.get(SESSION_COOKIE)?.value, params(request), async () => {
      const length = Number(request.headers.get("content-length"));
      if (!length || length > limit || !request.body) throw new WorkspaceError(413, "单个文件限 5 MiB，不能为空");
      const reader = request.body.getReader();
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) {
          await reader.cancel();
          throw new WorkspaceError(413, "文件过大");
        }
        chunks.push(value);
      }
      const q = request.nextUrl.searchParams;
      return { bytes: Buffer.concat(chunks), name: q.get("name") ?? "", kind: q.get("kind") ?? "",
        mime: request.headers.get("content-type") ?? "", trackId: q.get("trackId") || null };
    });
    return NextResponse.json(result);
  } catch (e) { return failure(e); }
}

export function GET(request: NextRequest) {
  try {
    const file = resource(request.cookies.get(SESSION_COOKIE)?.value, params(request));
    const inline = request.nextUrl.searchParams.has("preview") && file.mime !== "application/zip";
    const filename = encodeURIComponent(file.name).replace(/[()]/g, c => "%" + c.charCodeAt(0).toString(16));
    return new NextResponse(new Uint8Array(file.bytes), { headers: {
      "Content-Type": file.mime === "text/plain" ? "text/plain; charset=utf-8" : file.mime,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${filename}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin", "Content-Security-Policy": "default-src 'none'; sandbox",
    } });
  } catch (e) { return failure(e); }
}
