# Phase 2a 施工简报：AI 动作后端（不做界面）

对象仓库：`D:\my work\代码\rongshi-community`
规格：`docs/ideas-module-spec.md` 第 5 节（AI 层）是本轮的权威依据。**先读它。**
本轮只做后端。**界面、建议层、可行性面板、文档面板都不做**，那是 2b，由另一个 worker 负责。

## 已有可复用的东西（不要重造）
- `lib/ai-crypto.ts`：`aiConfigReady()`、`decryptAiKey()`
- `lib/ideas.ts`：`testAiCredential()` 里已有「取当前用户凭据 + OpenAI 兼容调用 + 安全错误映射」的范式，**照这个风格来**，错误文案保持一致（`key 无效或无权限` / `限流` / `上游故障或端点不可达`）
- `lib/ideas.ts`：`readIdea()` 做想法与图读取，`saveIdeaGraph()` 做整图保存
- 表 `ideaAiRuns`（action/status/request/response/appliedPayload）、`ideaFeasibility`、`ideaDocuments` 已建好，直接用
- `IdeaError`、`ideaRequest`（含 Origin 校验）在 `app/ideas/http.ts`

## 要新建的文件（只允许动这些）
- `lib/ai-actions.ts`（新建）
- `app/api/ideas/[id]/ai/route.ts`（新建）
- `scripts/verify-ai-actions.ts`（新建）
- `package.json`（只加一个 `verify:ai-actions` 脚本）

**禁止改动**：`app/ideas/[id]/canvas.tsx`、`app/notebook.css`、`lib/db/schema.ts`、`lib/projects.ts`、`lib/ideas.ts` 的既有导出签名（可以新增导出，但不能改老的）。
**测试脚本必须放 `scripts/`，绝对不许放 `app/` 目录下。**

## 接口契约（2b 会照这个写前端，不许擅自改字段名）

`POST /api/ideas/[id]/ai`，JSON body：`{ action, ...params }`

统一失败响应：`{ error: string }` + 状态码。**任何响应、日志、错误里都不得出现 API key 明文。**

| action | 入参 | 成功响应 |
|---|---|---|
| `connect` | `{ nodeIds?: string[] }`（可空=全图） | `{ runId, suggestions: [{ id, source, target, label, reason, confidence }] }` |
| `layout` | `{}` | `{ runId, positions: [{ id, x, y }] }` |
| `expand` | `{ nodeId: string }` | `{ runId, suggestions: [{ id, kind, body, parent, reason }] }` |
| `brainstorm` | `{ nodeId?: string }` | `{ runId, suggestions: [{ id, kind, body, parent, reason }] }` |
| `feasibility` | `{}` | `{ runId, dimensions: { goal, resource, time, skill, dependency, risk }, reasons: { 同键: string }, verdict: "go"\|"ferment"\|"split"\|"drop", suggestion }` |
| `document` | `{}` | `{ runId, documents: [{ kind: "charter"\|"prd"\|"suggestion", title, bodyMd }] }` |
| `apply` | `{ runId, status: "applied"\|"rejected", applied?: object }` | `{ ok: true }` |

`suggestions[].id` 由服务端生成（nanoid 风格或用 `crypto.randomUUID()`），代表「一条待用户决策的建议」，前端后续用它做接受/忽略。**它不是数据库节点 id。**

## 硬性校验（服务端必须做，缺一就丢该条而不是整单报错）
1. `source`/`target`/`parent` 必须是**当前图里真实存在的节点 id**，否则丢弃该条建议。
2. 禁止自环（source === target）。
3. 已存在的边（同 source+target+kind）不重复建议。
4. `connect` 最多 12 条、`expand` 最多 8 条、`brainstorm` 保留 6–10 条、`label` 截断到 6 字。
5. `feasibility` 六个维度强制取整并 clamp 到 0–5；`verdict` 不在枚举内则整单 422。
6. `layout` 的 `positions` 必须覆盖**全部**节点，坐标必须有限（`Number.isFinite`），否则 422。
7. `body` 截断 10000 字；超出则截断而不是报错。
8. 节点数量超过 500 时，喂 prompt 前截断到前 120 个节点（按 id 升序），并在 prompt 里说明「已截断」，**不要**因此报错。

## 错误码
- `AI_CONFIG_SECRET` 缺失 → `503`，文案「运维尚未完成 AI 配置，暂不能使用 AI」
- 当前用户没有默认凭据 → `412`，`{ error: "还没配置 API Key", reason: "no_credential" }`
- 上游 401/403 → `502` + `key 无效或无权限`；429 → `502` + `限流`；5xx/网络/超时 → `502` + `上游故障或端点不可达`
- 模型返回不是合法 JSON 或校验不过 → `422` + `AI 返回内容无法解析，请重试`
- 想法不存在或无权访问 → `404`（沿用 `readIdea` 的语义）

## 模型调用要求
- 端点：`{baseUrl}/chat/completions`，`Authorization: Bearer <解密后的 key>`
- 超时 60s（`AbortSignal.timeout(60000)`），**不重试**
- 优先 `response_format: { type: "json_object" }`；若上游 400 且提示不支持，则去掉该字段重发一次
- 解析：先 `JSON.parse`，失败则抓第一个 `{` 到最后一个 `}` 再解析；仍失败 → 422
- `temperature` 用 0.7（brainstorm 可用 0.9），`max_tokens` 按 action 给合理值
- prompt 里必须写死这几条：不许编造用户没写的事实；不确定写「待确认」；关系词 ≤6 字；文档用中文 Markdown，含 背景/目标/范围/里程碑/风险/待确认 六节

## 落库要求
每次调用都写一行 `ideaAiRuns`：`action`、`status='pending'`、`request`（入参与截断信息）、`response`（模型原始 JSON 字符串，**截断到 200KB 以内**）、`actorId`。
`apply` 时更新对应 run：`status`、`appliedPayload`。跨用户访问别人的 runId → 404。
`feasibility` 成功时同时写一行 `ideaFeasibility`（dimensions/reasons/verdict/suggestion/model）。
`document` 成功时写 `ideaDocuments`（version 自增，同 idea+kind 已有则 +1）。

## 必须写的验证脚本 `scripts/verify-ai-actions.ts`
用**本地 mock 上游**（node `http.createServer` 起一个假的 OpenAI 兼容端点），不要打真实模型。断言至少覆盖：
1. 无 `AI_CONFIG_SECRET` → 503
2. 无默认凭据 → 412 且 `reason=no_credential`
3. `connect` 返回的每条边端点都存在于图中；自环与重复边被丢弃
4. 模型返回非法 JSON → 422
5. 模型返回 `positions` 缺节点 → 422
6. `feasibility` 维度被 clamp 到 0–5，落库行存在
7. `document` 两次调用 version 递增
8. `apply` 写入 `appliedPayload`，跨用户 runId → 404
9. **key 不出现在响应体、`ideaAiRuns.response` 与打印日志中**
10. 上游 401 → 502 且文案是 `key 无效或无权限`（不透传上游 body）

## 必须自检并贴真实输出
```
npm run typecheck
npx tsx scripts/verify-ai-actions.ts
npx tsx scripts/verify-ideas.ts
npm run build
```
注意：别让 dev server 与 build 同时跑（会 `SQLITE_BUSY`）。

## 报告格式
1. 新建/修改的文件清单
2. 六个 action 各自的 prompt 要点（每人一两句，不要贴全文）
3. 校验规则实现位置（文件:行号）
4. 10 条断言的真实输出
5. 四项自检真实输出
6. 与契约有出入的地方（说明理由，不许静默改字段名）
