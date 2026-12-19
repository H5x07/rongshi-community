import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '../lib/db/schema';
import { AGENT_SCOPES } from '../lib/agents';
import { catalog, dispatch, fields } from '../lib/agents/core-dispatch';

const ddl=readFileSync('drizzle/0021_agents.sql','utf8');
assert.match(ddl,/--> statement-breakpoint/);
const raw=new Database(':memory:');
const d=drizzle(raw,{schema});
migrate(d,{migrationsFolder:'drizzle'});
for(const name of ['agent_grants','agent_audit','agent_drafts','agent_requests']) assert.ok(raw.prepare("select 1 from sqlite_master where type='table' and name=?").get(name));
assert.equal((raw.pragma('table_info(forum_posts)') as {name:string}[]).some(c=>c.name==='via_agent'),true);
assert.equal(AGENT_SCOPES.includes('workspaces:approve'),true);
const tools={
 'private.read':{scope:'projects:read',description:'read',inputSchema:{type:'object',properties:{id:{type:'integer',minimum:1}},required:['id'],additionalProperties:false},run:()=>({ok:true})},
 'public.write':{scope:'community:write',description:'write',publicWrite:true,inputSchema:{type:'object',properties:{title:{type:'string',minLength:1,maxLength:30}},required:['title'],additionalProperties:false},run:()=>{throw Error('must become draft')}}
};
assert.deepEqual(catalog({userId:1,grantId:1,scopes:['projects:read']} as any,tools).map(x=>x.name),['private.read']);
assert.throws(()=>fields({id:1,extra:1},['id']));
console.log('PASS: isolated sqlite migrations, tool permission catalog, strict fields, scopes, forum attribution');
raw.close();
