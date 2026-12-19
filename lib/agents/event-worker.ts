import { createHmac } from 'node:crypto';
import { authorized, endpoint, labels, requirements, sql, type Subscription } from './event-common';

type Job = {id:number; subscription_id:number; entity_id:number; created_at:number; attempts:number};
const maxAttempts=5;
function source(s:Subscription, entity:number) {
  const args=[entity,s.resource_id];
  switch(s.kind) {
    case 'project.task_assigned':
      return sql.prepare("SELECT title FROM project_tasks WHERE id=? AND project_id=? AND assignee_id=? AND status<>'done'").get(...args,s.user_id);
    case 'workspace.task_assigned':
      return sql.prepare("SELECT title FROM workspace_tasks WHERE id=? AND workspace_id=? AND assignee_id=? AND status<>'done'").get(...args,s.user_id);
    case 'project.proposal_reply':
      return sql.prepare('SELECT p.id AS proposal FROM proposal_comments c JOIN proposals p ON p.id=c.proposal_id AND p.project_id=c.project_id WHERE c.id=? AND c.project_id=? AND p.author_id=?').get(...args,s.user_id);
    case 'project.stage_changed':
      return sql.prepare('SELECT 1 FROM project_stages WHERE id=? AND project_id=?').get(...args);
    case 'workspace.order_changed':
      return sql.prepare('SELECT 1 FROM workbench_orders o JOIN workspace_playlists p ON p.id=o.playlist_id WHERE p.id=? AND p.workspace_id=?').get(...args);
  }
}
// SQLite serializes claims. Internal actions and state changes commit atomically.
const claim=sql.transaction(()=>{
  const now=Date.now();
  const job=sql.prepare("SELECT * FROM agent_events WHERE state IN ('pending','sending') AND due_at<=? ORDER BY due_at,id LIMIT 1").get(now) as Job|undefined;
  if (!job) return;
  function finish(state:string) {
    sql.prepare('UPDATE agent_events SET state=? WHERE id=?').run(state,job!.id);
    return {state};
  }
  if (job.attempts>=maxAttempts) return finish('failed');
  const sub=sql.prepare('SELECT * FROM agent_event_live WHERE id=?').get(job.subscription_id) as Subscription|undefined;
  if (!sub || !authorized(sub.user_id,sub.grant_id,...requirements(sub.kind,sub.action))) return finish('cancelled');
  const row=source(sub,job.entity_id) as {title?:string; proposal?:number}|undefined;
  if (!row) return finish('cancelled');
  const label=labels[sub.kind];
  sql.prepare("UPDATE agent_events SET state='sending',attempts=attempts+1,due_at=? WHERE id=?").run(now+30000,job.id);
  if (sub.action==='todo' && row.title!==undefined) {
    sql.prepare('INSERT INTO personal_todos(user_id,title,created_at,updated_at) VALUES(?,?,?,?)').run(sub.user_id,`${label} #${job.entity_id}：${row.title}`.slice(0,100),now,now);
    return finish('sent');
  }
  if (sub.action==='notify') {
    const entityType=row.proposal ? 'proposal' : sub.kind==='project.stage_changed' ? 'project_stage' : 'workspace_order';
    sql.prepare('INSERT INTO notifications(recipient_id,type,entity_type,entity_id,title,body,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(sub.user_id,sub.kind,entityType,row.proposal??job.entity_id,label,`${sub.kind.startsWith('project.')?'项目':'工作区'} #${sub.resource_id} · #${row.proposal??job.entity_id}`,now);
    return finish('sent');
  }
  const target=sub.action==='webhook' && endpoint(sub.destination,sub.user_id);
  if (!target) return finish('cancelled');
  const body=JSON.stringify({id:job.id,kind:sub.kind,resourceId:sub.resource_id,entityId:job.entity_id,createdAt:job.created_at});
  return {state:'sending',job,target,body};
});

export async function processEvents(limit=50, transport:typeof fetch=fetch) {
  let processed=0;
  while (processed<limit) {
    const item=claim.immediate();
    if (!item) break;
    processed++;
    if (!('job' in item)) continue;
    const {target,body,job}=item;
    const timestamp=String(Math.floor(Date.now()/1000));
    const signature=createHmac('sha256',target.secret).update(`${timestamp}.${body}`).digest('hex');
    let sent=false;
    try {
      const response=await transport(target.url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),body,
        headers:{'Content-Type':'application/json','X-Event-Id':String(job.id),'X-Event-Timestamp':timestamp,'X-Event-Signature':`sha256=${signature}`}});
      sent=response.ok;
      await response.body?.cancel();
    } catch { /* Never log destination, secret, body or remote errors. */ }
    const state=sent?'sent':job.attempts+1>=maxAttempts?'failed':'pending';
    sql.prepare("UPDATE agent_events SET state=?,due_at=? WHERE id=? AND attempts=? AND state='sending'")
      .run(state,Date.now()+10000*2**job.attempts,job.id,job.attempts+1);
  }
  return processed;
}
