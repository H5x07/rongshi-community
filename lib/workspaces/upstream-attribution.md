# 歌单工作台来源

上游：[haoo-7/annual-playlist-workbench 的 src/workbench.html](https://github.com/haoo-7/annual-playlist-workbench/blob/abd708769a34df976b516c02f0694d251accd551/src/workbench.html)
（main 提交 `abd708769a34df976b516c02f0694d251accd551`）。
本次读取的模板 SHA-256：`d3ee7bc352417b576d35a21a68d539866b6eee237302d1e8a49bf1b89db0a0f1`。
该提交没有 LICENSE 文件。本次按用户明确指定的源码和范围集成，不代表上游已授权一般复用或再分发。

`workbench.html` 保留模板的内联样式、图标、列表、筛选、曲目详情及两个占位符。
原模板没有固定的外部脚本或图片；`demo/assets/...` 来自演示数据，按 GitHub Pages 项目根地址解析。
`demo/demo-data.json` 仅用于核对字段。未引入演示图、订单、编辑页或带数据的 index。
沙箱不执行本机文件、命令、审批、打包或网络请求。父页面校验消息来源、歌单与操作后打开管理面板。

`workbench.ts` 仅映射通过 `runWorkspace(open)` 校验的当前工作区歌单。
每个歌单对应一个 order，以歌单 ID 区分同名项，brand 为歌单名，作者默认显示工作区创建者。
制作状态与版式可编辑，确认、打包状态只来自服务端记录。时间为生成快照的 UTC 时间。
写入沿用 `/api/workspaces` 的会话、成员、歌单归属和版本校验。文件由 `/api/workspaces/files`
按当前权限及版本提供，存储在 SQLite，禁止任意路径。图片解码使用现有 Next 依赖 sharp。

0019 为既有歌单按需添加订单记录。SHA-256 覆盖工作区、歌单、版本、字段、排序曲目、
按 ID 排序的素材元数据及各自内容摘要。确认时、打包时、下载 ZIP 时都校验全部素材。
最终包为 UTF-8 ZIP32 STORE，包含 playlist.json 与 assets/，不包含内部确认理由。
仅保存当前交付版本、生成时间和摘要；下载时按相同顺序和固定时间戳重建，校验一致后返回。
修改曲目、元数据或文件会递增版本并清除当前确认和打包记录。移除曲目时关联文件保留在整张歌单。

验证：从仓库根目录运行 `node --import tsx lib/workspaces/verify-workbench.ts`。
测试在临时目录创建独立 SQLite 库和截图，使用端口 3487 的隔离 Next 开发实例。
