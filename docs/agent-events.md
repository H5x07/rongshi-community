# Agent 事件订阅与自动化

## 默认行为与安全边界

事件自动化默认关闭：没有 `agent_event_subscriptions` 记录时，触发器不会创建队列项。订阅必须由已认证的 agent grant 创建，并同时具备 `events:write`、资源读取 scope（项目为 `projects:read`，工作区为 `workspaces:read`）；任务自动转入本人待办还需要 `todos:write`。读取事件需要 `events:read`。

支持的事件：

- `project.task_assigned` / `workspace.task_assigned`：新任务分配给订阅者，`todo` 动作创建个人待办。
- `project.proposal_reply`：他人回复订阅者的提案，`notify` 写入站内通知。
- `project.stage_changed`：项目阶段状态变化，`notify` 写入站内通知。
- `workspace.order_changed`：工作区订单创建或字段、复核、打包状态变化，`notify` 写入站内通知。

Webhook 不接受请求提供的 URL。服务端通过 `AGENT_EVENT_WEBHOOKS` 预配置别名，格式为 JSON：

```json
{"release-hook":{"url":"https://automation.example/events","secret":"至少32字节的随机值","userId":123}}
```

订阅的 `destination` 只能是别名；必须匹配授权用户、HTTPS、无用户名/密码/fragment。worker 使用 `redirect: "error"`，不跟随重定向；请求超时 5 秒。发送 JSON 仅含 `id`、`kind`、`resourceId`、`entityId`、`createdAt`，并带 `X-Event-Id`、`X-Event-Timestamp` 与 `X-Event-Signature: sha256=<HMAC-SHA256(timestamp.body)>`。接收方应按 Event ID 去重并校验时间戳。

## 迁移和 worker

应用正常执行 Drizzle 迁移即可；`drizzle/0022_agent_events.sql` 使用每条语句后的 `--> statement-breakpoint`，包含订阅、事件队列、资源成员视图和业务触发器。若本地 journal 尚未包含 0022，验证脚本会在临时数据库中手动执行 SQL；生产库应先补 journal，再运行迁移，避免绕过迁移记录。

一次性处理队列：

```bash
DATABASE_URL=./data/rongshi.db npx tsx scripts/agent-events.ts
```

持续 worker：

```bash
DATABASE_URL=./data/rongshi.db npx tsx scripts/agent-events.ts --watch
```

worker 是可重复启动的；SQLite 事务先 claim，再投递。成功、取消、失败均持久化。Webhook 失败最多 5 次，指数退避；事件 ID、`X-Event-Id` 和唯一订阅键共同提供重试去重。站内通知和待办在 claim 事务中写入，避免重复创建。授权撤销、过期、账号停用、取消订阅或失去项目/工作区成员资格都会停止后续投递。

## 工具接口

主控 API/MCP 应暴露 `lib/agents/events.ts` 的 `eventTools`：`events.subscribe`、`events.unsubscribe`、`events.subscriptions`、`events.list`。每项工具均执行 grant、scope、资源成员资格和白名单校验；不要绕过工具直接接受 URL 或把事件完整业务对象转发给远端。

## 验证

```bash
npx tsx scripts/verify-agents-events.ts
```

验证脚本使用独立临时 SQLite 库和本地 `fetch` stub，覆盖迁移、触发器、scope、待办/通知自动化、Webhook HMAC、失败重试、并发去重、取消订阅、成员资格变化、账号停用和 grant 撤销；不会访问真实数据库或网络目的地。
