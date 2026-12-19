import type { Metadata } from "next";
import "./globals.css";
import "./builder.css";
import "./notebook.css";
import "./ui-refinements.css";

export const metadata: Metadata = {
  title: "我爱溶蚀战队 · 社区工作台",
  description: "溶蚀战队的个人工作台、共创平台、技术论坛与社区共建空间",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
