"use client";

import { useEffect, useRef, useState } from "react";
import { kinds, layouts, stages, limit } from "../../../../lib/workspaces/options";
import { sortAssets, type Asset, type Room } from "../../../../lib/workspaces/workbench";
import s from "./panel.module.css";

type List = Room["playlists"][number];
import { Tracks } from "../../tracks";
const tabs = { tracks: "曲目编辑", metadata: "订单信息", files: "文件管理", delivery: "校样与交付" };
export type Tab = keyof typeof tabs | "preview";
const options = (values: Record<string, string>) =>
  Object.entries(values).map(([value, label]) => <option key={value} value={value}>{label}</option>);

function endpoint(list: List, params: Record<string, string>) {
  return "/api/workspaces/files?" + new URLSearchParams({
    workspaceId: String(list.workspaceId), playlistId: String(list.id), version: String(list.version), hash: list.hash, ...params,
  });
}

function Lightbox({ list, files, start, close }: { list: List; files: Asset[]; start: number; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, select] = useState(start);
  const [text, show] = useState("");
  const [error, fail] = useState(false);
  const file = files[index];
  const src = endpoint(list, { fileId: file.id, preview: "1" });
  const move = (delta: number) => {
    show(""); fail(false);
    select((index + delta + files.length) % files.length);
  };
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (file.mime !== "text/plain") return;
    const signal = new AbortController();
    fetch(src, { signal: signal.signal }).then(async response => {
      if (!response.ok) throw Error();
      const content = await response.text();
      if (!signal.signal.aborted) show(content);
    }).catch(() => { if (!signal.signal.aborted) fail(true); });
    return () => signal.abort();
  }, [file, src]);
  return <dialog className={`${s.panel} ${s.light}`} ref={dialog} onClose={close}
    aria-label="素材预览" onKeyDown={e => {
      if (e.key === "ArrowRight") move(1);
      if (e.key === "ArrowLeft") move(-1);
    }}>
    <div className={s.row}><strong>{file.name} · {index + 1}/{files.length}</strong>
      <span className={s.badge}>{kinds[file.kind as keyof typeof kinds] ?? file.kind}</span>
      <button onClick={() => dialog.current?.close()}>关闭预览</button></div>
    {error ? <p role="alert">预览已失效，请刷新工作台</p> : file.mime === "text/plain" ?
      <pre>{text}</pre> : <img key={src} src={src} alt={file.name} onError={() => fail(true)}/>}
    <div className={s.row}><button onClick={() => move(-1)}>← 上一份</button>
      <a href={endpoint(list, { fileId: file.id })} download>下载</a>
      <button onClick={() => move(1)}>下一份 →</button></div>
  </dialog>;
}

export default function Panel({ list, owner, initial, initialFileId, close, update }: {
  list: List; owner: boolean; initial: Tab; initialFileId?: string; close: () => void; update: (room: Room) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, switchTab] = useState(initial === "preview" ? "files" : initial);
  const [preview, view] = useState<number | null>(null);
  const [busy, wait] = useState(false);
  const [message, report] = useState("");
  const { fields, assets, approval, packaged, version, hash, tracks } = list;
  const ordered = sortAssets(assets);
  useEffect(() => {
    dialog.current?.showModal();
    if (initial === "preview" && ordered.length) {
      const target = initialFileId ? ordered.findIndex(f => f.id === initialFileId) : 0;
      view(target >= 0 ? target : 0);
    }
  }, [initial, initialFileId]);
  const pending = useRef(false);
  async function send(action: string, data: Record<string, unknown> = {}, file?: File): Promise<boolean> {
    if (pending.current) return false;
    if (file && (!file.size || file.size > limit)) { report("文件不能为空或超过 5 MiB"); return false; }
    if ((approval && ["upload", "metadata"].includes(action)) || action === "deleteFile") {
      if (!confirm("确定修改？此操作不能撤销，已有确认与 ZIP 将失效。")) return false;
    }
    pending.current = true; wait(true); report("正在处理…");
    try {
      const response = file ? await fetch(endpoint(list, { ...(data as Record<string, string>), name: file.name }), {
        method: "POST", headers: { "X-Workbench": "upload", "Content-Type": file.type || "text/plain" }, body: file,
      }) : await fetch("/api/workspaces", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version, ...data, action, workspaceId: list.workspaceId, playlistId: list.id, hash }),
      });
      const result = await response.json();
      if (!response.ok) { report(result.error); return false; }
      update(result.current);
      report(action === "package" ? "ZIP 已生成" : action === "approve" ? "已登记客户确认" : "已保存");
      return true;
    } catch { report("请求失败，请刷新核对后重试"); return false; }
    finally { pending.current = false; wait(false); }
  }
  return <>
    <dialog ref={dialog} className={s.panel} aria-label="管理歌单" onClose={close} onCancel={e => { if (busy) e.preventDefault(); }}>
      <div className={s.row}><strong>{list.name} · v{version}</strong>
        <button disabled={busy} onClick={() => dialog.current?.close()}>关闭</button></div>
      <fieldset disabled={busy}>
        <div className={`${s.row} ${s.tabs}`}>{Object.entries(tabs).map(([key, label]) =>
          <button key={key} aria-pressed={tab === key} onClick={() => { switchTab(key as keyof typeof tabs); report(""); }}>{label}</button>)}</div>
        <div role="status">{message}</div>
        <div hidden={tab !== "tracks"}><Tracks key={list.id} playlist={list} send={send}/></div>
        {tab === "metadata" && <form key={version} onSubmit={e => {
          e.preventDefault();
          send("metadata", Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>);
        }}>
          <div className={s.grid}>
            <label>歌单名称 / 品牌<input name="name" defaultValue={list.name} required maxLength={60}/></label>
            <label>订单号<input name="orderNumber" defaultValue={fields.orderNumber} required maxLength={60}/></label>
            <label>作者<input name="author" defaultValue={fields.author} maxLength={60}/></label>
            <label>客户<input name="customer" defaultValue={fields.customer} maxLength={60}/></label>
            <label>年度<input name="year" pattern="[0-9]{4}" defaultValue={fields.year} required/></label>
            <label>版式<select name="layout" defaultValue={fields.layout}>{options(layouts)}</select></label>
            <label>制作状态<select name="status" defaultValue={fields.status}>{options(stages)}</select></label>
          </div>
          <label>订单说明<textarea name="notes" defaultValue={fields.notes} maxLength={1000}/></label>
          <button className={s.primary}>保存订单</button>
        </form>}
        {tab === "files" && <form key={version} onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          send("upload", { kind: String(data.get("kind")), trackId: String(data.get("trackId")) }, data.get("asset") as File);
        }}>
          <div className={s.grid}>
            <label>素材类别<select name="kind">{options(kinds)}</select></label>
            <label>关联曲目<select name="trackId"><option value="">整张歌单</option>
              {tracks.map((t,i) => <option key={t.id} value={t.id}>{i+1}. {t.title}</option>)}</select></label>
          </div>
          <p>图片 PNG、JPEG、WebP ≤ 5 MiB；UTF-8 文本 TXT、歌词 LRC ≤ 256 KiB。文件名使用中英文、数字、空格、括号、短横线或下划线。每单最多 64 份、32 MiB。</p>
          <input name="asset" aria-label="选择素材" type="file" required accept=".jpg,.jpeg,.png,.webp,.txt,.lrc"/>
          <button className={s.primary}>上传素材</button>
        </form>}
        {(tab === "files" || tab === "delivery") && <>
          <h3>校样文件 · {ordered.length}</h3>
          {Object.entries(kinds).map(([kind, label]) => {
            const items = ordered.map((f, i) => ({ f, i })).filter(({ f }) => f.kind === kind);
            if (!items.length) return null;
            return <div key={kind} className={s.group}>
              <h4 className={s.groupTitle}>{label} · {items.length}</h4>
              {items.map(({ f, i }) => <section key={f.id}>
                <strong>{f.name}</strong>
                <p>{label} · {tracks.find(t => t.id === f.trackId)?.title || "整张歌单"} · {f.size} B</p>
                <small>SHA-256 {f.hash}</small>
                <div className={s.row}>
                  <button onClick={() => view(i)}>预览</button>
                  <a href={endpoint(list, { fileId: f.id, preview: "1" })} target="_blank" rel="noreferrer">打开</a>
                  <a href={endpoint(list, { fileId: f.id })} download>下载</a>
                  {tab === "files" && <button onClick={() => send("deleteFile", { fileId: f.id })}>删除</button>}
                </div>
              </section>)}
            </div>;
          })}
        </>}
        {tab === "delivery" && <>
          <p>v{version} · {layouts[fields.layout]} · {tracks.length} 首<br/>校样 SHA-256：{hash}</p>
          <p>任何改稿都会使确认和交付包失效。ZIP 包含订单、曲目和全部素材，仅供工作区下载，不会发送给客户。</p>
          {approval && <p>已确认 · {new Date(approval.at).toLocaleString()} · {approval.reason}</p>}
          {packaged ? <section><small>ZIP SHA-256 {packaged.digest}</small>
            <a href={endpoint(list, { fileId: "zip" })} download>下载 ZIP · v{packaged.version}</a></section> :
            !owner ? <p>仅创建者可以登记客户确认、生成 ZIP。</p> :
            approval ? <button className={s.primary} onClick={() => send("package")}>生成 ZIP</button> :
            !tracks.length || !assets.length ? <p>请先录入曲目并上传素材。</p> :
            <form onSubmit={e => { e.preventDefault(); send("approve", { reason: String(new FormData(e.currentTarget).get("reason")) }); }}>
              <label>客户确认理由<textarea name="reason" placeholder="填写客户明确认可此版本的依据" required maxLength={500}/></label>
              <button className={s.primary}>确认校样</button>
            </form>}
        </>}
      </fieldset>
    </dialog>
    {preview !== null && ordered[preview] && <Lightbox list={list} files={ordered} start={preview} close={() => view(null)}/>}
  </>;
}
