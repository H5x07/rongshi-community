import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { db } from '../db';
import { agentAudit, agentDrafts, agentGrants as grants, sessions, users } from '../db/schema';
import { AGENT_SCOPES } from './core-scopes';
export { AGENT_SCOPES };
export const digest = (v: string) => createHash('sha256').update(v).digest('hex');
export class AgentError extends Error {
  constructor(message = 'invalid_request', readonly status = 400) { super(message); }
}
export function check(value: unknown, message = 'invalid_request', status = 400): asserts value {
  if (!value) throw new AgentError(message, status);
}
export function sessionOwner(token?: string) {
  if (!token) return null;
  return db.select({ id: users.id, username: users.username }).from(sessions).innerJoin(users,eq(users.id,sessions.userId))
    .where(and(eq(sessions.tokenHash,digest(token)),gt(sessions.expiresAt,new Date()),isNull(users.disabledAt))).get() ?? null;
}
export function audit(userId:number, grantId:number, action:string, detail = '') {
  db.insert(agentAudit).values({ userId, grantId, action, detail, createdAt:new Date() }).run();
}
function grantValues(name:unknown, requested:unknown, expiresAt:Date) {
  check(typeof name === 'string' && name.trim() && name.length <= 80 && !/rag_[\w-]{43}/.test(name));
  check(Array.isArray(requested) && requested.length && requested.every(s => AGENT_SCOPES.includes(s)));
  check(expiresAt instanceof Date && expiresAt.getTime() > Date.now() && expiresAt.getTime() <= Date.now()+366*86400000);
  return { name:name.trim(), scopes:JSON.stringify([...new Set(requested)]), expiresAt };
}
export function issueAgent(userId:number, name:unknown, requested:unknown, expiresAt:Date) {
  const values = grantValues(name,requested,expiresAt);
  const token = `rag_${randomBytes(32).toString('base64url')}`;
  return db.transaction(tx => {
    check(tx.select({id:users.id}).from(users).where(and(eq(users.id,userId),isNull(users.disabledAt))).get(),'unauthorized',401);
    const {id} = tx.insert(grants).values({ ...values, userId, tokenHash:digest(token), createdAt:new Date() }).returning({id:grants.id}).get();
    audit(userId,id,'grant_created',values.scopes);
    return { id, token };
  });
}
export function changeGrant(userId:number, id:number, edit?:{name:unknown;scopes:unknown;expiresAt:Date}) {
  return db.transaction(tx => {
    const values = edit ? grantValues(edit.name,edit.scopes,edit.expiresAt) : null;
    const updated = tx.update(grants).set(values ?? { revokedAt:new Date() }).where(and(eq(grants.id,id),eq(grants.userId,userId),isNull(grants.revokedAt), edit ? gt(grants.expiresAt,new Date()) : undefined)).run();
    check(updated.changes,'inactive_grant',409);
    audit(userId,id,edit?'grant_updated':'grant_revoked',values?.scopes);
    return { id };
  });
}
function active(where:ReturnType<typeof eq>) {
  const grant = db.select({userId:grants.userId,grantId:grants.id,scopes:grants.scopes}).from(grants).innerJoin(users,eq(grants.userId,users.id))
    .where(and(where,isNull(grants.revokedAt),gt(grants.expiresAt,new Date()),isNull(users.disabledAt))).get();
  return grant && { ...grant, scopes:JSON.parse(grant.scopes) as string[] };
}
export function authenticateAgent(token:string, scope?:string) {
  if (!/^rag_[\w-]{43}$/.test(token)) return null;
  const auth = active(eq(grants.tokenHash,digest(token)));
  return auth && (!scope || auth.scopes.includes(scope)) ? auth : null;
}
export type Auth = NonNullable<ReturnType<typeof authenticateAgent>>;
export function recheck(userId:number, grantId:number, scope:string) {
  const auth = active(eq(grants.id,grantId));
  check(auth && auth.userId === userId,'inactive_grant',401);
  check(auth.scopes.includes(scope),'scope_denied',403);
  return auth;
}
export function agentCenter(userId:number) {
  const list = db.select({id:grants.id,name:grants.name,scopes:grants.scopes,expiresAt:grants.expiresAt,revokedAt:grants.revokedAt}).from(grants).where(eq(grants.userId,userId)).orderBy(desc(grants.id)).all();
  const drafts = db.select({id:agentDrafts.id,name:grants.name,grantId:grants.id,tool:agentDrafts.tool,args:agentDrafts.args,createdAt:agentDrafts.createdAt}).from(agentDrafts).innerJoin(grants,eq(grants.id,agentDrafts.grantId)).where(and(eq(grants.userId,userId),eq(agentDrafts.status,'pending'))).orderBy(desc(agentDrafts.id)).all();
  const history = db.select({id:agentAudit.id,grantId:agentAudit.grantId,action:agentAudit.action,detail:agentAudit.detail,createdAt:agentAudit.createdAt}).from(agentAudit).where(eq(agentAudit.userId,userId)).orderBy(desc(agentAudit.id)).limit(60).all();
  return { grants:list.map(g => ({ ...g, scopes:JSON.parse(g.scopes) as string[] })), drafts, history };
}
