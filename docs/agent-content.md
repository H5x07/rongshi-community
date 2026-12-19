# Agent 内容业务工具

`lib/agents/content.ts` 导出 `contentTools: Record<string, { scope, description, inputSchema, run, publicWrite? }>`。注册器只公开 `community.*`、`ideas.*`、`projects.*`、`todos.*` 的已实现能力；没有删除、投票、管理/审批工具。调用格式为 `tool.run(verifiedAuthorUserId, validatedArgs)`：第一参数必须由 API、MCP 或 agent broker 从已验证凭据解析，绝不可从模型参数推断。每次运行会重新校验账号未禁用；上游仍须按 `scope` 校验授权并执行审计。

## 公开写入与 ID

表中 `publicWrite: true` 的公开社区操作及 `projects.create*` 交给**主控 broker**统一处理：在公开前做草稿确认/直发策略、API/MCP 签名、授权范围审计，并使用调用用户的真实 userId 和署名。公开写入返回原业务表的真实 `{ id }`；想法操作返回想法或节点/连线真实 ID 及版本；项目创建返回真实项目 ID。

- 论坛主题/评论编辑只限作者；读取筛选已发布主题与可见评论。编辑工具要求 `getPost` 返回的 SHA-256 `version`，避免同毫秒修改冲突。
- 共建建议的创建公开；列表仅含 `discussion`，不泄露管理备注、状态或支持统计。无支持/投票工具。
- 想法沿用原业务读写、私有归属与图验证；管理员仅可读取自己团队可见的想法，不能代替编辑者写入。`ideas.get.version` 是图 `lastTouchedAt` 毫秒版本；`ideas.edit` 使用返回的 `metadataVersion`（SHA-256）。图节点和边的正 ID 只能属于目标图；边端点也须属于该图。文档复用 `idea_documents`：只可由 owner 追加同种类版本，`expectedVersion` 必须与最新版本匹配，首版填 `0`；工具只存入 agent 提交内容，不会替 AI 生成文档。
- 项目读取只针对有 active 项目成员关系（或 owner）的调用者，仅返回 active 阶段、模块；pending 模块不回传提案/任务。提案仅可由成员在运行模块提交；任务仅项目 manager 创建；进展仅任务负责人/manager 提交。运行时模块、用户和资源归属检查复用既有实现。
- 项目没有独立通用文档存储；`projects.createDocument` 将内容作为真实 `project_content` 公告，限 owner/project_admin，返回该公告 ID。项目创建是 owner 专属 member 项目，预置未启动的提案、任务模块，不改官方项目或审批设置。
- 个人待办只允许作者读取、创建和完成，不暴露删除。

参数 schema 采用严格 JSON 对象及 `additionalProperties: false`；执行器另外拒绝原型对象、未知键、错误类型/范围/长度及枚举越界。分页 limit 最多 100。原业务校验、成员资格、模块上下文、字段长度和版本规则仍为最终边界。

## 工具名与 scope

- `community:read`: `community.search`, `community.getPost`, `community.listSuggestions`
- `community:write` + `publicWrite`: `community.createPost`, `community.editPost`, `community.createComment`, `community.editComment`, `community.createSuggestion`
- `ideas:read`: `ideas.list`, `ideas.get`, `ideas.listDocuments`
- `ideas:write`: `ideas.create`, `ideas.edit`, `ideas.addNode`, `ideas.editNode`, `ideas.addEdge`, `ideas.editEdge`, `ideas.createDocument`
- `projects:read`: `projects.list`, `projects.get`
- `projects:write` + `publicWrite`: `projects.create`, `projects.createProposal`, `projects.createTask`, `projects.createProgress`, `projects.createDocument`
- `todos:read`: `todos.list`; `todos:write`: `todos.create`, `todos.complete`

## 测试

运行 `npm run verify:agents-content`。脚本迁移随机生成的临时 SQLite 文件，覆盖所有 28 个工具、跨用户/跨项目/模块/评论父项/边端点/禁用用户的拒绝、版本冲突、公开数据过滤、真实 ID、待启动模块遮蔽以及外键完整性。测试执行后关闭并删除临时目录，不读取真实数据库。
