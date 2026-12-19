# Agent 工作区等价适配

`lib/agents/workspaces.ts` 注册表以已认证用户数据库 ID 为唯一身份参数：`run(userId, args)`；身份、session token、actor/action 不能由参数覆盖。每次执行验证账号仍可用；管理资源和下载则在数据库事务内复核成员身份、对象归属与当前版本。网页既有 cookie/session 服务函数仍保留，不创建 session。

scope 是完整授权字符串，注册表无通用降级 scope。字段 Schema 为闭对象；运行时再次检查整数安全范围、字符串长度/空白、枚举、UUID、未知键和 Base64。工作区 owner、活跃成员、受邀者各有不同权限；创建者不能退出，成员不能管理成员、确认/打包或编辑工作区资料。

| 操作/工具 | Scope | 参数与效果 |
|---|---|---|
| `list`, `open`, `overview`, `dashboard` | `workspaces:read` | 列出工作区及待处理邀请；打开工作区、共享歌单订单、任务和公告；完整概览/工作台数据 |
| `invite`, `accept`, `decline`, `revoke`, `remove`, `leave` | `workspaces:members` | 创建者以社区用户名邀请、受邀人应答、owner 撤回/移除、正式成员退出；没有邀请 edit API，重邀需邀请流程 |
| `create`, `profile` | `workspaces:write` | 建工作区；保存简介与 HTTPS 封面（空字符串可清空字段） |
| `deleteProfile`, `deletePlaylist` | `workspaces:delete` | 分别删除资料或歌单连同关联订单/素材；不删除工作区 |
| `announce`, `editAnnouncement`, `task`, `editTask`, `completeTask` | `workspaces:write` | 创建/编辑公告；创建/全量编辑任务；正式成员 `userId` 可作 assignee，负责人完成自己的任务。编辑时省略可选说明/负责人会清空对应值；保留完成状态 |
| `deleteAnnouncement`, `deleteTask` | `workspaces:delete` | 删除指定工作区内公告/任务 |
| `playlist`, `metadata`, `add`, `edit`, `move` | `workspaces:write` | 建歌单；带乐观并发版本的订单字段全量编辑；歌单曲目增/改/交换排序 |
| `delete`（曲目）, `deleteFile` | `workspaces:delete` | 删除曲目（解关联素材，不删素材）；删除歌单素材 |
| `upload` | `workspaces:write` | 标准填充 Base64 上传 png/jpeg/webp 或 UTF-8 txt/lrc；校验名称、MIME、魔数/解码、尺寸及类型；可用 trackId 关联曲目 |
| `preview`, `download`, `downloadZip` | `workspaces:read` | 返回文件名、MIME、长度、Base64；预览与下载均校验歌单版本/完整 hash，ZIP 只读当前已确认打包版本 |
| `approve` | `workspaces:approve` | owner 提交版本 hash 和理由；当前版本必须有曲目和素材，文件会校验；确认单不可重复 |
| `package` | `workspaces:package` | owner 对已确认快照生成可复核 ZIP；已有 ZIP 再次请求返回 409 |

歌单订单修改要求 `{workspaceId,playlistId,version}`；素材读取/预览/审批/打包要求同一版本加 `hash`。任何歌单修改递增版本、清除校样与包状态，旧链接 409。单文件上限 5 MiB；列表最多 64 项、累计 32 MiB。歌单订单现有可编辑字段仅 `name/orderNumber/customer/author/year/status/layout/notes`，无订单删除 API 的页面分支之外，适配器提供 owner-only `deletePlaylist`。

## 独立隔离验证

只从仓库根执行；PowerShell 创建全新、名字有固定前缀的系统临时子目录，子进程继承 DATABASE_URL。脚本在导入 DB/建库之前 canonicalize 临时目录并要求数据库文件不存在、名称固定为 `verify.db`。测试迁移使用现有 drizzle SQL，仅操作这一个新库；不访问社区真实库，不启动服务、不改 schema/migration、不构建项目。

```powershell
$dir = Join-Path ([IO.Path]::GetTempPath()) ('agent-workspaces-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
try {
  $env:DATABASE_URL = Join-Path $dir 'verify.db'
  node node_modules/tsx/dist/cli.mjs scripts/verify-agents-workspaces.ts
  if ($LASTEXITCODE -ne 0) { throw "验证失败 ($LASTEXITCODE)" }
} finally {
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
}
```

脚本检查全部注册工具/schema/scope、错误参数/actor/session 注入、未登录用户、账号禁用、隔离成员及邀请撤回/拒绝/接受/移除/退出、公告/资料 CRUD、任务分配/完成/CRUD、订单字段、曲目全编辑排序删除、图片/歌词/备注/说明上传、文件预览下载、并发陈旧版本和哈希、确认、ZIP 哈希与素材、文件删除后的校样失效和歌单删除。断言没有创建任何 session。