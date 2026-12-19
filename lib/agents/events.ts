import { authorized, endpoint, labels, requirements, sql, type Kind, type Subscription } from './event-common';

type Args = Record<string,unknown>;
type Tool = {scope:string; description:string; inputSchema:Args; run:(userId:number,args:Args,grantId:number)=>unknown};
function tool(scope:string,description:string,properties:Args,required:string[],handler:Tool['run']): Tool {
  return {scope,description,inputSchema:{type:'object',properties,required,additionalProperties:false},
    run:(user,args,grant)=>sql.transaction(()=>{
      if (!authorized(user,grant,scope)) throw new Error('事件授权无效');
      if (!args || typeof args!=='object' || Array.isArray(args) || Object.keys(args).some(k=>!Object.prototype.hasOwnProperty.call(properties,k))) throw new Error('事件参数无效');
      return handler(user,args,grant);
    }).immediate()};
}
function positive(v:unknown) {
  if (typeof v!=='number' || !Number.isSafeInteger(v) || v<1) throw new Error('ID 无效');
  return v;
}
const idSchema={type:'integer',minimum:1};
const read='events:read', write='events:write';
export const eventTools:Record<string,Tool>={
  'events.subscribe':tool(write,'订阅指定项目或工作区的新事件；须对应读取权限，todo 另需 todos:write，webhook 仅接受服务端别名。',{
    kind:{type:'string',enum:Object.keys(labels)},resourceId:idSchema,action:{type:'string',enum:['todo','notify','webhook']},destination:{type:'string',pattern:'^[a-zA-Z0-9_-]{1,48}$'}
  },['kind','resourceId','action'],(user,args,grant)=>{
    const kind=args.kind as Kind, resource=positive(args.resourceId), action=args.action;
    if (typeof action!=='string' || typeof kind!=='string' || !Object.prototype.hasOwnProperty.call(labels,kind) ||
      (action!=='webhook' && action!==(kind.endsWith('task_assigned')?'todo':'notify'))) throw new Error('不支持该事件或动作');
    if (!authorized(user,grant,...requirements(kind,action))) throw new Error('缺少资源或动作授权');
    const alias=args.destination;
    if (action==='webhook' ? typeof alias!=='string' || !endpoint(alias,user) : alias!==undefined) throw new Error('投递目标不可用');
    const params=[kind,resource,user,action,alias??''];
    const old=sql.prepare(`SELECT * FROM agent_event_subscriptions WHERE kind=? AND resource_id=? AND user_id=? AND action=? AND destination=? AND cancelled_at IS NULL`).get(...params) as Subscription|undefined;
    if (old && old.grant_id!==grant) {
      if (authorized(user,old.grant_id,...requirements(kind,action))) throw new Error('已有其他授权订阅');
      sql.prepare('UPDATE agent_event_subscriptions SET cancelled_at=? WHERE id=?').run(Date.now(),old.id);
    }
    const id=old?.grant_id===grant ? old.id : Number(sql.prepare(`INSERT INTO agent_event_subscriptions(kind,resource_id,user_id,action,destination,grant_id,created_at) VALUES(?,?,?,?,?,?,?)`).run(...params,grant,Date.now()).lastInsertRowid);
    if (!sql.prepare('SELECT 1 FROM agent_event_live WHERE id=?').get(id)) throw new Error('资源不可用或不是有效成员');
    return {subscriptionId:id};
  }),
  'events.unsubscribe':tool(write,'取消本授权订阅并停止后续投递',{subscriptionId:idSchema},['subscriptionId'],(user,args,grant)=>{
    const id=positive(args.subscriptionId);
    const changed=sql.prepare('UPDATE agent_event_subscriptions SET cancelled_at=? WHERE id=? AND user_id=? AND grant_id=? AND cancelled_at IS NULL').run(Date.now(),id,user,grant).changes;
    if (changed) sql.prepare("UPDATE agent_events SET state='cancelled' WHERE subscription_id=? AND state IN ('pending','sending')").run(id);
    return {cancelled:!!changed};
  }),
  'events.subscriptions':tool(read,'列出本授权的未取消订阅',{},[],(user,_,grant)=>
    sql.prepare(`SELECT id AS subscriptionId,kind,resource_id AS resourceId,action,destination,created_at AS createdAt FROM agent_event_subscriptions WHERE user_id=? AND grant_id=? AND cancelled_at IS NULL ORDER BY id`).all(user,grant)),
  'events.list':tool(read,'按订阅查询事件和投递状态，每次最多 100 条',{subscriptionId:idSchema,afterId:{type:'integer',minimum:0}},['subscriptionId'],(user,args,grant)=>{
    const id=positive(args.subscriptionId), after=args.afterId===undefined || args.afterId===0 ? 0 : positive(args.afterId);
    const sub=sql.prepare('SELECT * FROM agent_event_live WHERE id=? AND user_id=? AND grant_id=?').get(id,user,grant) as Subscription|undefined;
    if (!sub || !authorized(user,grant,...requirements(sub.kind,sub.action))) throw new Error('订阅不可用');
    return sql.prepare(`SELECT id,entity_id AS entityId,created_at AS createdAt,state,attempts FROM agent_events WHERE subscription_id=? AND id>? ORDER BY id LIMIT 100`).all(id,after);
  }),
};
