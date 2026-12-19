"use client";

import { ArrowDown, ArrowLeft, ArrowUp, ChevronRight, ListMusic, LockKeyhole, Pencil, RefreshCw, Trash2, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { WorkspaceState } from "../../lib/workspaces";
import s from "./board.module.css";

type Command = (action: string, data?: Record<string, unknown>) => Promise<boolean>;
type Room = NonNullable<WorkspaceState["current"]>;
type Playlist = Room["playlists"][number];

function NameForm({ label, button, save }: { label: string; button: string; save: (value: string) => Promise<boolean> }) {
  return <form className={s.form} onSubmit={async e => {
    e.preventDefault();
    const form = e.currentTarget;
    if (await save(String(new FormData(form).get("name")))) form.reset();
  }}>
    <input name="name" aria-label={label} placeholder={label} required maxLength={60} />
    <button className="primary-button">{button}</button>
  </form>;
}

export default function Board({ initial, playlistId }: { initial: WorkspaceState; playlistId?: number }) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { current, spaces, user } = state;
  const invites = spaces.filter(w => w.status === "pending");
  const joined = spaces.filter(w => w.status !== "pending");
  const send: Command = async (action, data) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/workspaces", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId: current?.id, action, ...data }),
      });
      if (res.status === 401) {
        location.assign("/login?next=/workspaces");
        return false;
      }
      const result = await res.json();
      if (!res.ok) {
        if (res.status === 403) setState({ ...state, current: null, spaces: spaces.filter(w => w.id !== current?.id) });
        setError(result.error);
        return false;
      }
      if (result.user.id !== user.id) {
        location.reload();
        return false;
      }
      setState(result);
      return true;
    } catch {
      setError("连接失败，请刷新确认最新状态。");
      return false;
    } finally { setBusy(false); }
  };

  return <fieldset className={s.board} disabled={busy} aria-busy={busy}>
    <div className={s.bar}>
      {current ? <button className="text-button" onClick={() => send("list")}><ArrowLeft size={16}/>全部工作区</button>
        : <h2 className="section-title">我的工作区 <span className="section-count">{joined.length}</span></h2>}
      <button className="text-button" onClick={() => send(current ? "open" : "list")}><RefreshCw size={15}/>刷新</button>
    </div>
    {error && <p role="alert" className={s.error}>{error}</p>}
    {current ? <Studio room={current} key={current.id} send={send} owner={current.ownerId === user.id}
      playlistId={current.id === initial.current?.id ? playlistId : undefined}/> : <>
      {invites.length > 0 && <section className={s.invites}>
        <h3>待处理邀请</h3>
        {invites.map(w => {
          const target = { workspaceId: w.id, membershipId: w.membershipId };
          return <div key={w.id} className={s.row}>
            <span className={s.main}><strong>{w.name}</strong><small>@{w.owner} 邀请你加入</small></span>
            <button className="text-button" onClick={() => send("decline", target)}>拒绝</button>
            <button className="primary-button" onClick={() => send("accept", target)}>接受</button>
          </div>;
        })}
      </section>}
      <NameForm label="工作区名称" button="创建工作区" save={name => send("create", { name })}/>
      <div className="ledger">{joined.map(w => <button key={w.id} className={s.row} onClick={() => send("open", { workspaceId: w.id })}>
        <LockKeyhole size={17}/><span className={s.main}><strong>{w.name}</strong>
          <small>{w.ownerId === user.id ? "我创建的" : `我加入的 · 创建者 @${w.owner}`}</small></span>
        <ChevronRight size={17}/>
      </button>)}</div>
      {!joined.length && <p className="empty-line">创建一个私有工作区，就可以建歌单、邀请成员了。</p>}
    </>}
  </fieldset>;
}

function Studio({ room, send, owner, playlistId }: { room: Room; send: Command; owner: boolean; playlistId?: number }) {
  const [selection, setSelection] = useState(playlistId);
  const playlist = room.playlists.find(p => p.id === selection) ?? room.playlists[0];
  const count = room.people.filter(p => p.status === "active").length + 1;
  return <>
    <h2 className={s.heading}><LockKeyhole size={18}/>{room.name}</h2>
    <details className={s.members}>
      <summary><Users size={16}/>成员 · {count} 人{owner && "　邀请与管理"}</summary>
      {owner && <NameForm label="社区用户名" button="发送邀请" save={username => send("invite", { username })}/>}
      <div className={s.row}><span className={s.main}>@{room.owner}</span><small>创建者</small></div>
      {room.people.map(p => {
        const pending = p.status === "pending";
        const label = pending ? "撤回邀请" : "移除成员";
        return <div className={s.row} key={p.id}>
          <span className={s.main}>@{p.username}</span><small>{pending ? "待接受" : "成员"}</small>
          {owner && <button className="text-button" onClick={() => {
            if (confirm(`确认${label}：@${p.username}？`)) send(pending ? "revoke" : "remove", { membershipId: p.id });
          }}>{label}</button>}
        </div>;
      })}
      {!owner && <button className="text-button" onClick={() => {
        if (confirm("退出后需要创建者重新邀请才能加入，确认退出？")) send("leave");
      }}>退出工作区</button>}
    </details>
    <div className={s.studio}>
      <section>
        <div className={s.bar}>
          <h3>共享歌单 <span className="section-count">{room.playlists.length}</span></h3>
          <a href={`/workspaces/${room.id}/workbench`}>歌单工作台 →</a>
        </div>
        <NameForm label="歌单名称" button="新建歌单" save={async name => {
          const ok = await send("playlist", { name });
          if (ok) setSelection(undefined);
          return ok;
        }}/>
        <div className={s.lists}>{room.playlists.map(p =>
          <button className={s.row} key={p.id} aria-pressed={playlist.id === p.id} onClick={() => setSelection(p.id)}>
            <ListMusic size={17}/><span className={s.main}>{p.name}</span><small>{p.tracks.length} 首</small>
          </button>)}</div>
      </section>
      {playlist ? <Tracks key={playlist.id} playlist={playlist} send={send}/> :
        <p className="empty-line">还没有歌单。新建歌单后，所有成员都可以添加曲目。</p>}
    </div>
  </>;
}

function Tracks({ playlist, send }: { playlist: Playlist; send: Command }) {
  const [editing, setEditing] = useState<{ id: string; version: number }>();
  const { tracks, version, id: playlistId } = playlist;
  const change: Command = (action, data) => send(action, { playlistId, version, ...data });
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    if (editing) {
      if (await change("edit", { ...fields, trackId: editing.id, version: editing.version })) setEditing(undefined);
    } else if (await change("add", fields)) form.reset();
  };
  const editor = (track?: Playlist["tracks"][number]) => <form className={`${s.form} ${s.editor}`} onSubmit={submit}>
    <input aria-label="曲名" name="title" placeholder="曲名" required maxLength={120} defaultValue={track?.title}/>
    <input aria-label="歌手" name="artist" placeholder="歌手" required maxLength={120} defaultValue={track?.artist}/>
    <button className="primary-button">{track ? "保存" : "添加曲目"}</button>
    {track && <button type="button" className="text-button" onClick={() => setEditing(undefined)}>取消</button>}
  </form>;
  return <section>
    <div className={s.bar}><h3>{playlist.name}</h3><small>{tracks.length} 首 · 版本 {version}</small></div>
    {!editing && editor()}
    {editing && version !== editing.version && <p className={s.error}>歌单已更新，请取消当前编辑，核对最新曲目后再修改。</p>}
    {!tracks.length && <p className="empty-line">添加第一首歌吧。</p>}
    {tracks.map((t, i) => <div className={s.row} key={t.id}>
      <small>{String(i + 1).padStart(2, "0")}</small>
      {editing?.id === t.id ? editor(t) : <>
        <span className={s.main}><strong>{t.title}</strong><small>{t.artist}</small></span>
        {!editing && <div className={s.tools}>
          <button disabled={!i} aria-label={`上移 ${t.title}`} onClick={() => change("move", { trackId: t.id, delta: -1 })}><ArrowUp/></button>
          <button disabled={i === tracks.length - 1} aria-label={`下移 ${t.title}`} onClick={() => change("move", { trackId: t.id, delta: 1 })}><ArrowDown/></button>
          <button aria-label={`编辑 ${t.title}`} onClick={() => setEditing({ id: t.id, version })}><Pencil/></button>
          <button aria-label={`删除 ${t.title}`} onClick={() => confirm(`确认删除《${t.title}》？`) && change("delete", { trackId: t.id })}><Trash2/></button>
        </div>}
      </>}
    </div>)}
    {editing && !tracks.some(t => t.id === editing.id) && <button className="text-button" onClick={() => setEditing(undefined)}>曲目已移除，结束编辑</button>}
  </section>;
}
