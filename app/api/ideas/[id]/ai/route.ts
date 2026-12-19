import { ideaRequest } from "../../../../ideas/http";
import { AiActionError, readAiHistory, runAiAction } from "../../../../../lib/ai-actions";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  const id = Number((await params).id);
  return ideaRequest(request, (userId) => readAiHistory(id, userId));
}
export async function POST(request: Request, { params }: Context) {
  const id = Number((await params).id);
  const response = await ideaRequest(request, async (userId) => {
    try { return await runAiAction(id, userId, await request.json()); }
    catch (error) {
      // ideaRequest owns authentication, Origin validation and all other errors.
      if (error instanceof AiActionError && error.reason === "no_credential") return { noCredential: true };
      throw error;
    }
  });
  if (response.ok) {
    const body = await response.clone().json();
    if (body.noCredential === true) return Response.json({ error: "还没配置 API Key", reason: "no_credential" }, { status: 412, headers: { "Cache-Control": "no-store" } });
  }
  return response;
}
