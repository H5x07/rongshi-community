import { cookies } from 'next/headers';
import { SESSION_COOKIE } from '../../../../../lib/auth';
import { sessionOwner, check } from '../../../../../lib/agents';
import { decide } from '../../../../../lib/agents/core-dispatch';
import { tools } from '../../../../../lib/agents/core-tools';
import { jsonBody, respond } from '../../../../../lib/agents/core-http';
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
 const {id:raw}=await params;
 return respond(async()=>{
  const token=(await cookies()).get(SESSION_COOKIE)?.value, user=sessionOwner(token); check(user,'unauthorized',401);
  const id=Number(raw);check(Number.isSafeInteger(id)&&id>0);
  const body=await jsonBody(request);check(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&typeof (body as {confirm?:unknown}).confirm==='boolean');
  return decide(user.id,id,(body as {confirm:boolean}).confirm,tools);
 });
}
