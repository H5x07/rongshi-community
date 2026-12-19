"use client";

import { useEffect, useRef, useState } from "react";
import { createThumbLoader } from "../../../../lib/workspaces/preview-thumbs";
import { dashboard, type Room } from "../../../../lib/workspaces/workbench";
import Panel, { type Tab } from "./panel";
import styles from "./panel.module.css";
import s from "../../board.module.css";

async function makeThumb(src: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(src, { signal });
  if (!response.ok) throw Error();
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 640 / bitmap.width, 400 / bitmap.height);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    ctx.drawImage(bitmap, 0, 0, width, height);
    return canvas.toDataURL("image/webp", 0.8);
  } finally { bitmap.close(); }
}

export default function Preview({ html, initial, initialThumbs = {}, owner, active }: {
  active?: number;
  html: string; initial: Room; initialThumbs?: Record<string, string>; owner: boolean;
}) {
  const [room, setRoom] = useState(initial);
  const [thumbs, setThumbs] = useState<Record<string, string>>(initialThumbs);
  const [panel, open] = useState<{ id: number; tab: Tab; fileId?: string }>();
  const list = room.playlists.find(p => p.id === panel?.id);
  const frame = useRef<HTMLIFrameElement>(null);
  const [selected, select] = useState(active);
  const [creating, create] = useState(false);
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const roomRef = useRef(room);
  roomRef.current = room;
  const thumbsRef = useRef(thumbs);
  const loaderRef = useRef<ReturnType<typeof createThumbLoader> | null>(null);
  if (!loaderRef.current) {
    loaderRef.current = createThumbLoader({
      fetchThumb: makeThumb,
      getRoom: () => roomRef.current,
      getThumbs: () => thumbsRef.current,
      onLoaded: (hash, dataUrl, nextThumbs) => {
        thumbsRef.current = nextThumbs;
        setThumbs(prev => (prev[hash] ? prev : { ...prev, [hash]: dataUrl }));
        frame.current?.contentWindow?.postMessage({ dashboard: dashboard(roomRef.current, nextThumbs) }, "*");
      },
    });
  }
  const editor = `/workspaces?workspace=${room.id}${selected ? `&playlist=${selected}` : ""}`;
  useEffect(() => { if (creating) dialog.current?.showModal(); }, [creating]);
  function sync(next: Room, focus: number, nextThumbs = thumbsRef.current) {
    roomRef.current = next; thumbsRef.current = nextThumbs;
    setRoom(next); select(focus);
    frame.current?.contentWindow?.postMessage({ dashboard: dashboard(next, nextThumbs), focus }, "*");
  }
  useEffect(() => {
    const loader = loaderRef.current!;
    loader.mount();
    return () => loader.dispose();
  }, []);
  useEffect(() => {
    loaderRef.current?.sync(room, thumbsRef.current);
  }, [room, thumbs]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    if (!name) return report("请输入歌单名称");
    pending.current = true; wait(true); report("");
    try {
      const response = await fetch("/api/workspaces", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "playlist", workspaceId: room.id, name }) });
      const result = await response.json();
      if (!response.ok) return report(result.error);
      // Creation returns the transaction snapshot, newest id first.
      const next: Room = result.current;
      const added = next.playlists[0];
      if (next.id !== room.id || added?.name !== name) throw Error();
      sync(next, added.id); create(false); open({ id: added.id, tab: "tracks" });
    } catch { report("请刷新核对是否已创建，再重试。"); }
    finally { pending.current = false; wait(false); }
  }
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow || event.origin !== "null") return;
      const { editPlaylist, panel: tab, id, fileId } = event.data ?? {};
      if (room.playlists.some(p => p.id === event.data?.selected)) select(event.data.selected);
      if (creating || panel) return;
      if (event.data?.createPlaylist === true) { report(""); create(true); }
      if (room.playlists.some(p => p.id === editPlaylist)) { select(editPlaylist); open({ id: editPlaylist, tab: "tracks" }); }
      if (room.playlists.some(p => p.id === id) && ["files", "metadata", "delivery", "preview"].includes(tab)) {
        select(id); open({ id, tab, fileId: typeof fileId === "string" ? fileId : undefined });
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [creating, panel, room]);
  return <main className={s.preview}>
    <nav><a href={editor}>← 返回共享歌单</a>
      <button className="primary-button" onClick={() => { report(""); create(true); }}>＋ 新建歌单</button>
      <button className="text-button" onClick={() => location.reload()}>刷新工作台</button></nav>
    {creating && <dialog ref={dialog} className={styles.panel} aria-label="新建歌单" onCancel={e => { if (busy) e.preventDefault(); }} onClose={() => create(false)}>
      <h3>新建歌单 · {room.name}</h3>
      <form onSubmit={submit}>
        <label>歌单名称<input name="name" required maxLength={60} autoFocus placeholder="歌单名称"/></label>
        {error && <p role="alert">{error}</p>}
        <div className={styles.row}><button disabled={busy} className={styles.primary}>创建并添加曲目</button>
          <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>取消</button></div>
      </form>
    </dialog>}
    <iframe ref={frame} title="歌单工作台" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={html}/>
    {panel && list && <Panel list={list} owner={owner} initial={panel.tab} initialFileId={panel.fileId}
      close={() => open(undefined)} update={next => sync(next, list.id)}/>}
  </main>;
}
