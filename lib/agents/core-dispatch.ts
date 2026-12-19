import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { agentGrants, agentDrafts as drafts, agentRequests as requests } from '../db/schema';
import { AgentError, audit, check, digest, recheck, type Auth } from './index';
import { agentAuthor } from './core-author';

type Obj = Record<string,unknown>;
export type Tool = { scope:string; description:string; inputSchema:Obj; publicWrite?:boolean; run:(userId:number,args:Obj,grantId:number)=>unknown };
export type Tools = Record<string,Tool>;
export function object(v:unknown): v is Obj { return v !== null && typeof v === 'object' && !Array.isArray(v); }
export function fields(v:unknown, allowed:string[]): asserts v is Obj {
  check(object(v) && Object.keys(v).every(k => allowed.includes(k)));
}
function validate(v:unknown, rule:unknown, depth=0) {
  check(depth < 32 && object(rule));
  if (Array.isArray(rule.enum)) check(rule.enum.includes(v));
  if (Array.isArray(rule.anyOf)) {
    check(rule.anyOf.some(r => { try { validate(v,r,depth+1); return true; } catch { return false; } }));
    return;
  }
  const kind = Array.isArray(v)?'array':v===null?'null':typeof v;
  const types = Array.isArray(rule.type)?rule.type:[rule.type];
  check(!rule.type || types.includes(kind) || (types.includes('integer') && Number.isSafeInteger(v)));
  if (object(v)) {
    const props = object(rule.properties)?rule.properties:{};
    if (Array.isArray(rule.required)) check(rule.required.every(k=>Object.hasOwn(v,k)));
    for (const [k,value] of Object.entries(v)) {
      check(Object.hasOwn(props,k) && !['__proto__','constructor','prototype'].includes(k));
      validate(value,props[k],depth+1);
    }
  } else if (Array.isArray(v)) {
    check(v.length >= Number(rule.minItems ?? 0) && v.length <= Number(rule.maxItems ?? Infinity));
    for (const value of v) validate(value,rule.items ?? {},depth+1);
  } else if (typeof v === 'number') {
    check(Number.isFinite(v) && v >= Number(rule.minimum ?? -Infinity) && v <= Number(rule.maximum ?? Infinity));
  } else if (typeof v === 'string') {
    check(v.length >= Number(rule.minLength ?? 0) && v.length <= Number(rule.maxLength ?? Infinity));
    if (typeof rule.pattern === 'string') check(new RegExp(rule.pattern).test(v));
  }
}
function stable(v:unknown):string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (object(v)) return `{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
export function catalog(auth:Auth, tools:Tools) {
  return Object.entries(tools).filter(([,tool])=>auth.scopes.includes(tool.scope)).map(([name,{description,inputSchema}])=>({name,description,inputSchema}));
}
function claim(grantId:number,key:string,tool:string,args:Obj) {
  const keyHash = digest(key), fingerprint = digest(stable({ tool,args }));
  const inserted = db.insert(requests).values({grantId,keyHash,fingerprint,createdAt:new Date()}).onConflictDoNothing().returning({id:requests.id}).get();
  if (inserted) return { id:inserted.id };
  const prior = db.select().from(requests).where(and(eq(requests.grantId,grantId),eq(requests.keyHash,keyHash))).get();
  check(prior && prior.fingerprint === fingerprint,'idempotency_conflict',409);
  check(prior.result !== null,'request_in_progress',409);
  const saved = JSON.parse(prior.result);
  check(saved.ok,'tool_failed',422);
  return { cached:saved.result };
}
function invoke(tool:Tool,userId:number,grantId:number,args:Obj) {
  return agentAuthor.run(userId,()=>tool.run(userId,args,grantId));
}
export async function dispatch(auth:Auth, body:unknown, tools:Tools) {
  fields(body,['tool','args','idempotencyKey']);
  const {tool:name,args,idempotencyKey:key} = body;
  check(typeof name==='string' && Object.hasOwn(tools,name) && object(args));
  check(key===undefined || (typeof key==='string' && key.trim() && key.length<=128));
  const tool=tools[name], {userId,grantId}=auth;
  let requestId:number|undefined;
  try {
    const live=recheck(userId,grantId,tool.scope);
    validate(args,tool.inputSchema);
    // Never replay cached reads after resource membership changes.
    if (key && !tool.scope.endsWith(':read')) {
      const claimed=claim(grantId,key,name,args);
      if ('cached' in claimed) { audit(userId,grantId,'replay',name); return claimed.cached; }
      requestId=claimed.id;
    }
    let result:unknown;
    if (tool.publicWrite && !live.scopes.includes('community:publish')) {
      const now=new Date();
      const row=db.insert(drafts).values({grantId,tool:name,args:JSON.stringify(args),createdAt:now,updatedAt:now}).returning({id:drafts.id}).get();
      result={draftId:row.id,status:'pending'};
      audit(userId,grantId,'draft_created',name);
    } else {
      const current=recheck(userId,grantId,tool.scope);
      if (tool.publicWrite) check(current.scopes.includes('community:publish'),'scope_denied',403);
      result=(await invoke(tool,userId,grantId,args)) ?? null;
      audit(userId,grantId,'tool_used',name);
    }
    if (requestId) db.update(requests).set({result:JSON.stringify({ok:true,result})}).where(eq(requests.id,requestId)).run();
    return result;
  } catch (e) {
    if (requestId) db.update(requests).set({result:'{"ok":false}'}).where(eq(requests.id,requestId)).run();
    audit(userId,grantId,'tool_denied',name);
    throw e instanceof AgentError ? e : new AgentError('tool_failed',422);
  }
}
export async function decide(userId:number,id:number,confirm:boolean,tools:Tools) {
  const row=db.select({grantId:drafts.grantId,name:drafts.tool,args:drafts.args}).from(drafts).innerJoin(agentGrants,eq(agentGrants.id,drafts.grantId)).where(and(eq(drafts.id,id),eq(agentGrants.userId,userId),eq(drafts.status,'pending'))).get();
  check(row,'draft_unavailable',409);
  const {grantId,name}=row, tool=tools[name];
  const args=JSON.parse(row.args);
  if (confirm) {
    check(Object.hasOwn(tools,name) && tool.publicWrite,'draft_unavailable',409);
    recheck(userId,grantId,tool.scope);
    validate(args,tool.inputSchema);
  }
  const changed=db.update(drafts).set({status:confirm?'processing':'rejected',updatedAt:new Date()}).where(and(eq(drafts.id,id),eq(drafts.status,'pending'))).run();
  check(changed.changes,'draft_unavailable',409);
  if (!confirm) { audit(userId,grantId,'draft_rejected',name); return {status:'rejected'}; }
  try {
    recheck(userId,grantId,tool.scope);
    await invoke(tool,userId,grantId,args);
  } catch {
    db.update(drafts).set({status:'failed',updatedAt:new Date()}).where(eq(drafts.id,id)).run();
    audit(userId,grantId,'draft_failed',name);
    throw new AgentError('tool_failed',422);
  }
  db.update(drafts).set({status:'confirmed',updatedAt:new Date()}).where(eq(drafts.id,id)).run();
  audit(userId,grantId,'draft_confirmed',name);
  return {status:'confirmed'};
}
