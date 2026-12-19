"use client";

import { useEffect, useRef, useState } from "react";
import { dashboard, type Room } from "../../../../lib/workspaces/workbench";
import Panel, { type Tab } from "./panel";
import s from "../../board.module.css";

export default function Preview({ html, initial, owner }: {
  html: string; initial: Room; owner: boolean;
}) {
  const [room, setRoom] = useState(initial);
  const [panel, open] = useState<{ id: number; tab: Tab }>();
  const list = room.playlists.find(p => p.id === panel?.id);
  const frame = useRef<HTMLIFrameElement>(null);
  const editor = `/workspaces?workspace=${room.id}`;
  useEffect(() => {
    function receive(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow || event.origin !== "null") return;
      const { editPlaylist, panel: tab, id } = event.data ?? {};
      if (room.playlists.some(p => p.id === editPlaylist)) location.assign(`${editor}&playlist=${editPlaylist}`);
      if (room.playlists.some(p => p.id === id) && ["files", "metadata", "delivery", "preview"].includes(tab)) open({ id, tab });
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [editor, room]);
  return <main className={s.preview}>
    <nav><a href={editor}>← 返回共享歌单</a>
      <button className="text-button" onClick={() => location.reload()}>刷新工作台</button></nav>
    <iframe ref={frame} title="歌单工作台" sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={html}/>
    {panel && list && <Panel list={list} owner={owner} initial={panel.tab} close={() => open(undefined)}
      update={next => {
        setRoom(next);
        frame.current?.contentWindow?.postMessage({ dashboard: dashboard(next) }, "*");
      }}/>}
  </main>;
}
