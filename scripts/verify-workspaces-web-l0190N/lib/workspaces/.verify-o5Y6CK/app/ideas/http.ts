import { getCurrentUser } from "../../lib/auth";
import { IdeaError } from "../../lib/ideas";

// Same-origin CSRF guard. Request.url can carry the dev --hostname (for example
// http://0.0.0.0:3000) instead of the address the browser used, so compare the
// Origin host with the Host / X-Forwarded-Host headers that the client actually sent.
function sameOrigin(request: Request, origin: string | null) {
  if (!origin || origin === "null") return false;
  let parsed: URL;
  try { parsed = new URL(origin); } catch { return false; }
  const target = parsed.host.toLowerCase();
  const hosts = [request.headers.get("x-forwarded-host"), request.headers.get("host")]
    .filter((value): value is string => !!value)
    .flatMap((value) => value.split(",").map((part) => part.trim().toLowerCase()))
    .filter(Boolean);
  if (hosts.length) return hosts.includes(target);
  return target === new URL(request.url).host.toLowerCase();
}

export async function ideaRequest(request: Request, run: (userId: number) => Promise<unknown> | unknown) {
  try {
    const user = await getCurrentUser();
    if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
    if (request.method !== "GET") {
      if (!sameOrigin(request, request.headers.get("origin"))) return Response.json({ error: "请求来源无效" }, { status: 403 });
      if (!request.headers.get("content-type")?.startsWith("application/json")) throw new IdeaError("请求格式无效", 415);
      if (Number(request.headers.get("content-length")) > 8_000_000) throw new IdeaError("内容过大", 413);
    }
    return Response.json(await run(user.id), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof IdeaError) return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof SyntaxError || error instanceof TypeError) return Response.json({ error: "请求内容无效" }, { status: 400 });
    // Do not expose SQL, credentials or upstream error messages.
    return Response.json({ error: "保存失败，请稍后重试" }, { status: 500 });
  }
}
