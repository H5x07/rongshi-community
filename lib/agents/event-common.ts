import { db } from '../db';

export const sql = db.$client;
export const labels = {
  'project.task_assigned': '项目任务已分配给你',
  'workspace.task_assigned': '工作区任务已分配给你',
  'project.proposal_reply': '你的提案收到新回复',
  'project.stage_changed': '项目阶段状态已变化',
  'workspace.order_changed': '工作区订单已变化',
};
export type Kind = keyof typeof labels;
export type Subscription = { id: number; user_id: number; grant_id: number; kind: Kind; resource_id: number; action: string; destination: string };
export function authorized(user: number, grant: number, ...required: string[]) {
  const row = sql.prepare(`SELECT scopes FROM agent_grants g JOIN users u ON g.user_id=u.id
    WHERE g.id=? AND g.user_id=? AND u.disabled_at IS NULL AND g.revoked_at IS NULL AND g.expires_at>?`).get(grant,user,Date.now()) as {scopes:string}|undefined;
  if (!row) return false;
  const scopes: unknown = JSON.parse(row.scopes);
  return Array.isArray(scopes) && required.every(scope => scopes.includes(scope));
}
export function requirements(kind: Kind, action: string) {
  return ['events:write',kind.startsWith('workspace.') ? 'workspaces:read' : 'projects:read', ...(action==='todo' ? ['todos:write'] : [])];
}
export function endpoint(alias: string, user: number) {
  if (!/^[a-zA-Z0-9_-]{1,48}$/.test(alias)) return;
  try {
    const config = JSON.parse(process.env.AGENT_EVENT_WEBHOOKS || '{}');
    if (!Object.prototype.hasOwnProperty.call(config,alias)) return;
    const {url,secret,userId} = config[alias];
    if (userId!==user || typeof secret!=='string' || secret.length<32 || typeof url!=='string') return;
    const target = new URL(url);
    if (target.protocol==='https:' && !target.username && !target.password && !target.hash) return {url:target.href, secret};
  } catch { /* Missing or malformed server configuration disables delivery. */ }
}
