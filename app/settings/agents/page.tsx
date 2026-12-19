'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import './agents.css';
import { scopeLabels } from '../../../lib/agents/core-scopes';
type Center={grants:{id:number;name:string;scopes:(keyof typeof scopeLabels)[];expiresAt:string;revokedAt:string|null}[];drafts:{id:number;name:string;tool:string;args:string}[];history:{id:number;action:string;detail:string;createdAt:string}[]};
const defaults=new Date(Date.now()+30*86400000).toISOString().slice(0,16);
export default function AgentsPage(){
 const [data,setData]=useState<Center|null>(null),[name,setName]=useState(''),[expires,setExpires]=useState(defaults),[scopes,setScopes]=useState<string[]>([]),[token,setToken]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function refresh(){const r=await fetch('/api/agents/v1',{cache:'no-store'}),j=await r.json();if(!r.ok)throw Error(j.error);setData(j)}
 useEffect(()=>{refresh().catch(e=>setError(e.message))},[]);
 async function send(body:object){setBusy(true);setError('');try{const r=await fetch('/api/agents/v1',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),j=await r.json();if(!r.ok)throw Error(j.error);if(j.token){setToken(j.token);setName('');setScopes([])}await refresh()}catch(e){setError(e instanceof Error?e.message:'请求失败')}finally{setBusy(false)}}
 const toggle=(s:string)=>setScopes(v=>v.includes(s)?v.filter(x=>x!==s):[...v,s]);
 return <main className="agent-settings"><Link href="/" className="agent-back">← 返回工作台</Link><header><span>授权与连接</span><h1>智能体授权中心</h1><p>令牌只显示一次，请妥善保存。撤销或变更权限可立即阻止后续调用。</p></header>
 {error&&<p role="alert" className="agent-error">{error}</p>}{token&&<section className="agent-token"><h2>仅此一次显示</h2><p>请立刻复制保存，离开页面后不能再次查看。</p><code>{token}</code><button onClick={()=>{navigator.clipboard?.writeText(token);}}>复制令牌</button><button onClick={()=>setToken('')}>已保存并关闭</button></section>}
 <section className="agent-panel"><h2>创建命名授权</h2><form onSubmit={e=>{e.preventDefault();void send({op:'create',name,scopes,expiresAt:new Date(expires).toISOString()})}}><label>授权名称<input value={name} onChange={e=>setName(e.target.value)} maxLength={80} required placeholder="例如：本地工作流助理"/></label><label>到期时间<input type="datetime-local" value={expires} onChange={e=>setExpires(e.target.value)} required/></label><fieldset><legend>最小权限原则：只勾选所需能力</legend>{Object.entries(scopeLabels).map(([s,label])=><label className="agent-check" key={s}><input type="checkbox" checked={scopes.includes(s)} onChange={()=>toggle(s)}/><span>{label}</span><code>{s}</code></label>)}</fieldset><button disabled={busy||!scopes.length}>创建并显示一次性令牌</button></form></section>
 <section className="agent-panel"><h2>授权列表</h2>{data?.grants.length?data.grants.map(g=><article className="agent-grant" key={g.id}><h3>{g.name}</h3><p>{g.scopes.map(s=>scopeLabels[s]??s).join('、')}</p><time>到期：{new Date(g.expiresAt).toLocaleString('zh-CN')}</time><button disabled={busy||!!g.revokedAt} onClick={()=>confirm(`撤销「${g.name}」？`)&&void send({op:'revoke',id:g.id})}>{g.revokedAt?'已撤销':'立即撤销'}</button></article>):<p>暂无授权</p>}</section>
 <section className="agent-panel"><h2>等待本人确认的公开操作</h2>{data?.drafts.length?data.drafts.map(d=><article className="agent-grant" key={d.id}><h3>{d.name} · {d.tool}</h3><pre>{JSON.stringify(JSON.parse(d.args),null,2)}</pre><p>确认前会再次检查该授权仍有效且具有写权限。</p><button disabled={busy} onClick={()=>void send({op:'decide',id:d.id,confirm:false})}>拒绝</button><button disabled={busy} onClick={()=>confirm('确认执行此操作？')&&void send({op:'decide',id:d.id,confirm:true})}>复查并确认</button></article>):<p>暂无待审草稿</p>}</section>
 <section className="agent-panel"><h2>事件订阅说明</h2><p>事件工具仅创建订阅，不会推送到任意 URL。订阅按用户与授权隔离，事件读取需 events:read；创建和取消订阅需 events:write，且须拥有对应项目或工作区读取权限。webhook 仅可使用服务端配置的受信别名。</p></section>
 <section className="agent-panel"><h2>最近安全记录</h2><ul>{data?.history.map(h=><li key={h.id}><time>{new Date(h.createdAt).toLocaleString('zh-CN')}</time>　{h.action}　{h.detail}</li>)}</ul></section><p className="agent-endpoint">API 地址：<code>GET /api/agents/v1</code> 查看授权工具；<code>POST</code> 以 JSON 调用。</p></main>;
}
