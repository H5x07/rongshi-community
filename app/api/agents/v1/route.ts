import { and, eq, gt, isNull } from 'drizzle-orm';
import { authenticateAgent, check, digest, sessionOwner, issueAgent, changeGrant, agentCenter, audit } from '../../../../lib/agents';
import { dispatch, catalog, decide } from '../../../../lib/agents/core-dispatch';
import { jsonBody, respond } from '../../../../lib/agents/core-http';
import { tools } from '../../../../lib/agents/core-tools';
import { db } from '../../../../lib/db';
import { agentGrants, users, sessions } from '../../../../lib/db/schema';
import { cookies } from 'next/headers';
import { SESSION_COOKIE } from '../../../../lib/auth';

async function owner() {
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  const user=sessionOwner(token);
  check(user,'unauthorized',401);
  return user;
}
export function GET(request:Request) {
  return respond(async()=>{
    if (request.headers.get('authorization')!==null) {
      const match=/^Bearer (rag_[\w-]{43})$/.exec(request.headers.get('authorization')??'');
      const auth=match&&authenticateAgent(match[1]); check(auth,'unauthorized',401);
      audit(auth.userId,auth.grantId,'catalog'); return {tools:catalog(auth,tools)};
    }
    return agentCenter((await owner()).id);
  });
}
export async function POST(request:Request) {
  return respond(async()=>{
    if (request.headers.get('authorization')!==null) {
      const match=/^Bearer (rag_[\w-]{43})$/.exec(request.headers.get('authorization')??'');
      const auth=match&&authenticateAgent(match[1]); check(auth,'unauthorized',401);
      return {result:await dispatch(auth,await jsonBody(request),tools)};
    }
    const user=await owner(), body=await jsonBody(request);
    check(body!==null&&typeof body==='object'&&!Array.isArray(body));
    const op=(body as Record<string,unknown>).op;
    if(op==='create') {
      check(Object.keys(body).every(k=>['op','name','scopes','expiresAt'].includes(k)));
      check(typeof (body as any).expiresAt==='string');
      return issueAgent(user.id,(body as any).name,(body as any).scopes,new Date((body as any).expiresAt));
    }
    if(op==='update') {
      check(Object.keys(body).every(k=>['op','id','name','scopes','expiresAt'].includes(k)));
      check(typeof (body as any).id==='number'&&Number.isSafeInteger((body as any).id)&&typeof (body as any).expiresAt==='string');
      return changeGrant(user.id,(body as any).id,{name:(body as any).name,scopes:(body as any).scopes,expiresAt:new Date((body as any).expiresAt)});
    }
    if(op==='revoke') {
      check(Object.keys(body).every(k=>['op','id'].includes(k))&&Number.isSafeInteger((body as any).id));
      return changeGrant(user.id,(body as any).id);
    }
    if(op==='decide') {
      check(Object.keys(body).every(k=>['op','id','confirm'].includes(k))&&Number.isSafeInteger((body as any).id)&&typeof (body as any).confirm==='boolean');
      return decide(user.id,(body as any).id,(body as any).confirm,tools);
    }
    throw new Error('invalid_request');
  });
}
