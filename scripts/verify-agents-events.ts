import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

async function verify() {
  const dir=mkdtempSync(join(tmpdir(),'agent-events-'));
  process.env.DATABASE_URL=join(dir,'fixture.db');
  const secret='x'.repeat(32);
  process.env.AGENT_EVENT_WEBHOOKS=JSON.stringify({local:{url:'https://stub.invalid/events',secret,userId:1},bad:{url:'http://stub.invalid',secret,userId:1}});
  const {db}=await import('../lib/db');
  const sql=db.$client;
  try {
    migrate(db,{migrationsFolder:'./drizzle'});
    if (!sql.prepare("SELECT 1 FROM sqlite_master WHERE name='agent_events'").get()) {
      for (const q of readFileSync('drizzle/0022_agent_events.sql','utf8').split('--> statement-breakpoint')) sql.exec(q);
    }
    const {eventTools}=await import('../lib/agents/events');
    const {processEvents}=await import('../lib/agents/event-worker');
    const scopes=JSON.stringify(['events:read','events:write','projects:read','workspaces:read','todos:write']);
    sql.exec(`INSERT INTO users(id,username,password_hash,created_at,updated_at) VALUES(1,'one','-',1,1),(2,'two','-',1,1);
      INSERT INTO agent_grants(user_id,name,token_hash,scopes,expires_at,created_at) VALUES(1,'test','test','${scopes}',${Date.now()+600000},1),(2,'other','other','${scopes}',${Date.now()+600000},1);
      INSERT INTO projects(name,detail,source,status,owner_id,created_at,updated_at) VALUES('p','','member','active',2,1,1);
      INSERT INTO project_members(project_id,user_id,joined_at,created_at,updated_at) VALUES(1,1,1,1,1);
      INSERT INTO project_stages(project_id,name,order_index,created_at,updated_at) VALUES(1,'s',1,1,1);
      INSERT INTO project_modules(project_id,stage_id,module_type,display_name,order_index,created_at,updated_at) VALUES(1,1,'task','t',1,1,1);
      INSERT INTO proposals(project_id,module_id,author_id,title,body,created_at,updated_at) VALUES(1,1,1,'p','private',1,1);
      INSERT INTO workspaces(name,owner_id,created_at,updated_at) VALUES('w',1,1,1);
      INSERT INTO workspace_playlists(workspace_id,name,tracks,created_at,updated_at) VALUES(1,'l','[]',1,1);
      INSERT INTO workbench_orders(playlist_id,fields) VALUES(1,'{}');`);
    const count=(table:string)=>sql.prepare(`SELECT count(*) FROM ${table}`).pluck().get();
    assert.equal(count('agent_events'),0);
    const run=(name:string,args:Record<string,unknown>,user=1)=>eventTools['events.'+name].run(user,args,user);
    const sub=(kind:string,action:string,destination?:string)=> (run('subscribe',{kind,resourceId:1,action,destination}) as {subscriptionId:number}).subscriptionId;
    const task='project.task_assigned', stage='project.stage_changed', order='workspace.order_changed';
    assert.throws(()=>run('subscribe',{kind:order,action:'notify',resourceId:1},2));
    assert.throws(()=>sub(stage,'webhook','https://stub.invalid'));
    assert.throws(()=>sub(stage,'webhook','bad'));
    sql.prepare('UPDATE agent_grants SET scopes=? WHERE id=1').run('["events:write","projects:read"]');
    assert.throws(()=>sub(task,'todo'));
    sql.prepare('UPDATE agent_grants SET scopes=? WHERE id=1').run(scopes);
    assert.equal(sub(task,'todo'),sub(task,'todo'));
    sub('workspace.task_assigned','todo'); sub('project.proposal_reply','notify'); sub(order,'notify'); sub(stage,'notify');
    const subscriptionId=sub(stage,'webhook','local');
    assert.deepEqual(run('unsubscribe',{subscriptionId},2),{cancelled:false});
    assert.throws(()=>run('list',{subscriptionId},2));
    sql.exec(`INSERT INTO project_tasks(project_id,module_id,title,assignee_id,creator_id,created_at,updated_at) VALUES(1,1,'secret',1,2,1,1);
      UPDATE project_tasks SET assignee_id=1;
      INSERT INTO workspace_tasks(workspace_id,title,created_at,updated_at) VALUES(1,'private',1,1);
      UPDATE workspace_tasks SET assignee_id=1;
      INSERT INTO proposal_comments(project_id,module_id,proposal_id,author_id,body,created_at,updated_at) VALUES(1,1,1,2,'hidden',1,1),(1,1,1,1,'self',1,1);
      UPDATE workbench_orders SET fields='{"customer":"private"}';
      UPDATE project_stages SET status='current';`);
    let calls=0, first='';
    const stub:typeof fetch=async(url,init)=>{
      calls++;
      const body=String(init?.body), headers=new Headers(init?.headers);
      assert.equal(url,'https://stub.invalid/events'); assert.equal(init?.redirect,'error');
      assert.equal(headers.get('X-Event-Signature'),'sha256='+createHmac('sha256',secret).update(headers.get('X-Event-Timestamp')+'.'+body).digest('hex'));
      assert.deepEqual(Object.keys(JSON.parse(body)),['id','kind','resourceId','entityId','createdAt']);
      if (!first) first=body; else assert.equal(body,first);
      return new Response(null,{status:calls===1?503:204});
    };
    assert.equal(await processEvents(20,stub),6);
    assert.equal(count('personal_todos'),2); assert.equal(count('notifications'),3);
    assert.equal(await processEvents(20,stub),0);
    sql.exec("UPDATE agent_events SET due_at=0 WHERE state='pending'");
    await Promise.all([processEvents(10,stub),processEvents(10,stub)]);
    assert.equal(calls,2); assert.equal(count("agent_events WHERE state='sent'"),6);
    assert.equal((run('list',{subscriptionId}) as unknown[]).length,1);
    sql.exec("UPDATE project_stages SET status='completed'; UPDATE project_members SET status='left'");
    await processEvents(20,stub); assert.equal(calls,2); assert.equal(count('notifications'),3);
    sql.exec("UPDATE project_members SET status='active'; UPDATE project_stages SET status='current'; UPDATE users SET disabled_at=1 WHERE id=1");
    await processEvents(20,stub); assert.equal(calls,2); assert.equal(count('notifications'),3);
    sql.exec("UPDATE users SET disabled_at=NULL; UPDATE project_stages SET status='completed'");
    let failures=0;
    for (let i=0;i<6;i++) {
      sql.exec("UPDATE agent_events SET due_at=0 WHERE state='pending'");
      await processEvents(20,async()=>{ failures++; throw new Error('offline'); });
    }
    assert.equal(failures,5); assert.equal(count("agent_events WHERE state='failed' AND attempts=5"),1);
    sql.exec("UPDATE project_stages SET status='current'");
    assert.deepEqual(run('unsubscribe',{subscriptionId}),{cancelled:true});
    await processEvents(20,stub); assert.equal(calls,2); assert.equal(count('notifications'),5);
    sub(stage,'webhook','local');
    sql.exec("UPDATE project_stages SET status='completed'; UPDATE agent_grants SET revoked_at=1");
    await processEvents(20,stub); assert.equal(calls,2); assert.equal(count('notifications'),5);
    assert.deepEqual(sql.pragma('foreign_key_check'),[]);
    console.log('PASS: isolated migrations, triggers, scopes, automation, webhook signatures/retry, deduplication, cancellation and membership/revocation');
  } finally { sql.close(); rmSync(dir,{recursive:true,force:true}); }
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
