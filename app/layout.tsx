import type { Metadata } from "next";
import "./globals.css";
import "./builder.css";
import "./notebook.css";
import "./ui-refinements.css";
import "./ukiyo-theme.css";
import "./hundred-views.css";
import { ThemePreference } from "./components/theme-preference";

export const metadata: Metadata = {
  title: "我爱溶蚀战队 · 社区工作台",
  description: "溶蚀战队的个人工作台、共创平台、技术论坛与社区共建空间",
};

const themeBootScript = `try{if(localStorage.getItem("rs-community-theme")==="ukiyo")document.documentElement.dataset.theme="ukiyo"}catch{}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeBootScript }} /></head>
      <body><ThemePreference>{children}</ThemePreference></body>
    </html>
  );
}
