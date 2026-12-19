import { AgentError, check } from './index';
export async function jsonBody(request:Request) {
  check(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json','json_required',415);
  const reader=request.body?.getReader();
  check(reader);
  let bytes=0, text='';
  const decoder=new TextDecoder();
  while (true) {
    const {value,done}=await reader.read();
    if (done) break;
    bytes+=value.length;
    if (bytes>1048576) { await reader.cancel(); throw new AgentError('payload_too_large',413); }
    text+=decoder.decode(value,{stream:true});
  }
  try { return JSON.parse(text+decoder.decode()) as unknown; } catch { throw new AgentError(); }
}
export async function respond(run:()=>unknown) {
  const headers={'Cache-Control':'private, no-store'};
  try { return Response.json(await run(),{headers}); }
  catch (e) {
    const err=e instanceof AgentError?e:new AgentError('internal_error',500);
    return Response.json({error:err.message},{status:err.status,headers});
  }
}
