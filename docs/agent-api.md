# 荣时社区 Agent API

## 身份模型

Agent 不创建社区账号，也不使用用户的浏览器 Cookie。用户在 `/settings/agents` 以自己的登录会话创建命名授权，令牌只显示一次，数据库只保存 SHA-256 hash。每次 Bearer 调用都重新检查授权、用户状态、scope、资源成员资格和版本；所有内容的 `author_id` 是授权用户本人。

## REST

- `GET /api/agents/v1`：返回当前授权可用工具及 JSON Schema。
- `POST /api/agents/v1`：`{"tool":"todos.create","args":{...},"idempotencyKey":"..."}`。
- `GET/POST /api/agents/drafts/:id`：本人查看、确认或拒绝草稿。
- `Authorization: Bearer <token>`；服务端拒绝在 args 中传入作者/actor/userId 覆盖值。

公开写操作默认进入草稿；只有同时授予发布 scope，且用户在授权中心确认后才执行。删除、成员管理、校样确认、ZIP 打包等高影响工作区操作分别使用独立 scope，默认不开放。

## MCP

```json
{"mcpServers":{"rongshi":{"command":"node","args":["D:/my work/代码/rongshi-community/scripts/agent-mcp.mjs"],"env":{"RONGSHI_URL":"https://community.example","RONGSHI_TOKEN":"<once-shown-token>"}}}}
```

stdio bridge 支持 `initialize`、`ping`、`tools/list`、`tools/call`，调用转发到上述 REST；使用 `_requestKey` 作为幂等键。生产环境要求 HTTPS，HTTP 仅允许 localhost/127.0.0.1。

## 功能范围

- `community.*`、`ideas.*`、`projects.*`、`todos.*`：论坛、共建、想法、项目和待办，共 28 个内容工具。
- `workspace.*`：工作区完整网页操作，共 34 个工具，包括资料、公告、任务、成员、歌单、曲目、素材、校样和交付包。工具矩阵见 `docs/agent-workspaces.md`。
- `events.*`：订阅、取消、状态、站内通知和受信 webhook；事件规则见 `docs/agent-events.md`。

## 运维

```powershell
npm run verify:agents-core
npm run verify:agents-content
npm run verify:agents-workspaces # 需 DATABASE_URL 指向全新 %TEMP%/agent-workspaces-<32hex>/verify.db
npm run verify:agents-events
npx tsx scripts/agent-events.ts       # 单次 worker
npx tsx scripts/agent-events.ts --watch
```

事件 webhook 只接受服务端预配置别名、HTTPS、HMAC 签名和不跟随重定向；默认没有订阅就不产生事件。撤销授权、过期、停用账号或失去工作区/项目成员资格后停止投递。

## 回滚

不要删除已应用迁移；按项目既有备份流程恢复数据库。撤销 Agent 令牌可立即切断调用，停止 worker 可暂停事件外发。0021/0022 迁移已登记在 `drizzle/meta/_journal.json`，真实库迁移前必须先备份并在临时库重复迁移验证。
