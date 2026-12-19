"use client";

import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";
import { ThemeSwitch, useThemePreference } from "../../components/theme-preference";

export default function AppearanceSettings() {

  const { theme } = useThemePreference();
  const enabled = theme === "ukiyo";
  return <main className="content-wrap appearance-page">
    <Link className="text-button" href="/"><ArrowLeft size={16}/>返回工作台</Link>
    <header className="appearance-heading">
      <p className="eyebrow">显示偏好 · 仅保存在此浏览器</p>
      <h1>外观设置</h1>
      <p className="heading-copy">选择你喜欢的社区工作台气质。主题只改变界面外观，不影响内容和操作。</p>
    </header>
    <section className="appearance-setting panel" aria-labelledby="appearance-title">
      <div className="appearance-setting-copy">
        <span className="appearance-setting-icon" aria-hidden="true">{enabled ? "波" : "界"}</span>
        <div><h2 id="appearance-title">浮世绘版画风格</h2><p>以清晰的色版层次、安静的留白和明确的视线顺序重绘界面。</p></div>
      </div>
      <ThemeSwitch/>
    </section>
    <section className="appearance-preview-wrap" aria-labelledby="preview-title">
      <div className="appearance-preview-heading"><div><p className="section-eyebrow">实时预览</p><h2 id="preview-title">{enabled ? "版画主题已应用" : "原有工作台主题"}</h2></div><span className="appearance-status"><Check size={15}/>{enabled ? "已启用" : "当前"}</span></div>
      <div className={`appearance-preview ${enabled ? "appearance-preview-ukiyo" : ""}`}>
        <div className="appearance-preview-copy"><h3>社区工作区</h3><p>成员　　公告　　任务　　共享歌单</p></div>
      </div>
      <p className="appearance-footnote">清除网站数据后会恢复默认外观。</p>
    </section>
  </main>;
}
