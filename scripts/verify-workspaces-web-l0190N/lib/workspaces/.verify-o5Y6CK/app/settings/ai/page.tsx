import { redirect } from "next/navigation";
import { getCurrentUser } from "../../../lib/auth";
import { aiConfigReady } from "../../../lib/ai-crypto";
import { listAiCredentials } from "../../../lib/ideas";
import Workspace from "../../components/workspace";
import Credentials from "./credentials";

export default async function AiSettings({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await getCurrentUser(); if (!user) redirect("/login?next=/settings/ai");
  const next = (await searchParams).next;
  return <Workspace section="ideas" user={user}><h2 className="section-title">AI 配置</h2>{!aiConfigReady() && <p role="status" className="muted-copy">运维尚未完成 AI 配置，暂不能保存。</p>}<Credentials initial={listAiCredentials(user.id)} ready={aiConfigReady()} next={next && /^\/ideas\/\d+$/.test(next) ? next : "/ideas"}/></Workspace>;
}
