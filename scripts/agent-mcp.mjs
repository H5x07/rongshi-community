#!/usr/bin/env node
import { createInterface } from 'node:readline';
const base = new URL(process.env.RONGSHI_URL || 'http://127.0.0.1:3000');
if (base.username || base.password || !(base.protocol === 'https:' || (base.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(base.hostname)))) throw Error('Use HTTPS or loopback');
const endpoint = new URL('/api/agents/v1', base);
const token = process.env.RONGSHI_TOKEN;
if (!token || /\s/.test(token)) throw Error('Set RONGSHI_TOKEN');
const send = obj => process.stdout.write(JSON.stringify({jsonrpc:'2.0',...obj})+'\n');
const fail = (id,code,message) => send({id,error:{code,message}});
async function api(payload) {
  const response = await fetch(endpoint, {method:payload?'POST':'GET', headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(60000),body:payload?JSON.stringify(payload):undefined});
  const data = await response.json();
  if (!response.ok) throw Error(typeof data.error==='string'?data.error:`HTTP ${response.status}`);
  return data;
}
const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
  let req;
  try { req=JSON.parse(line); } catch { fail(null,-32700,'Parse error'); continue; }
  if (!req || req.jsonrpc!=='2.0' || typeof req.method!=='string') {fail(null,-32600,'Invalid request');continue;}
  const {id,method,params={}}=req;
  if (id===undefined) continue;
  const ok=result=>send({id,result});
  try {
    if(method==='initialize') ok({protocolVersion:versions.includes(params.protocolVersion)?params.protocolVersion:versions[0],capabilities:{tools:{listChanged:false}},serverInfo:{name:'rongshi-community',version:'1.0.0'}});
    else if(method==='ping') ok({});
    else if(method==='tools/list') {
      const {tools}=await api();
      ok({tools:tools.map(({name,description,inputSchema})=>({name,description,inputSchema:{...inputSchema,properties:{...inputSchema.properties,_requestKey:{type:'string',description:'可选幂等键，同一写操作重试请保持一致'}}}}))});
    } else if(method==='tools/call') {
      if(typeof params.name!=='string'||(params.arguments!==undefined&&(!params.arguments||typeof params.arguments!=='object'||Array.isArray(params.arguments)))) {fail(id,-32602,'Invalid tool arguments');continue;}
      const {_requestKey:idempotencyKey,...args}=params.arguments??{};
      const {result}=await api({tool:params.name,args,idempotencyKey});
      ok({content:[{type:'text',text:JSON.stringify(result??null)}]});
    } else fail(id,-32601,'Method not found');
  } catch(e) {
    const message=String(e.message).replaceAll(token,'[redacted]').slice(0,300);
    if(method==='tools/call') ok({isError:true,content:[{type:'text',text:message}]});
    else fail(id,-32603,message);
  }
}
