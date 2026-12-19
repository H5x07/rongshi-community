# 想法模块（/ideas）设计规格

更新：2026-11-18 · 决策人：X · 执行：OpenCode worker
归属：并入 `rongshi-community`（Next.js 15 + React 19 + SQLite/drizzle），不新建独立站。

## 1. 目标

把「一句话念头」快速堆成思维导图，由 AI 辅助成型，最后收口成站内项目 + 项目文档 + 可行性结论。
两件事必须成立：

1. **录入快**。打开就能写，不用先填表单。
2. **AI 只做建议，不改用户的图**。所有 AI 产出的连线 / 节点 / 布局，都要经过用户预览、可编辑、可撤销。

## 2. 概念与状态机

想法（idea）状态：

```
seed ──编辑/加节点──> growing ──> promoting ──> promoted（已立项）
  │                       │
  └──丢进发酵罐───────────┴──> fermenting ──> growing / dropped
seed / growing / fermenting / dropped ──归档──> archived ──恢复编辑──> growing
```

- `seed`：刚建，只有标题。
- `growing`：正在画。
- `fermenting`：发酵罐。用户暂不立项或还要想，沉降观察。
- `promoted`：已生成站内项目（`projectId` 非空）。
- `dropped`：放弃。保留可查，不进默认列表。
- `archived`：已归档，不创建项目；锁定导图，恢复编辑后回到 growing。

## 3. 数据模型（新增表，drizzle schema）

追加到 `lib/db/schema.ts`，命名沿用现风格（camelCase 字段 / snake_case 列 / `timestamps` 片段）。

### ideas
| 列 | 类型 | 说明 |
|---|---|---|
| id | integer pk | |
| ownerId | integer → users.id, cascade | 私有归属 |
| title | text notNull | 一句话主题（入口） |
| summary | text default '' | 粗描述 |
| status | text enum(seed,growing,fermenting,promoted,dropped,archived) default 'seed' | |
| visibility | text enum(private,team) default 'private' | team 才在团队列表可见 |
| projectId | integer → projects.id, set null | 立项后回填 |
| fermentNote | text default '' | 为什么先不发，等什么 |
| lastTouchedAt | timestamp_ms notNull | 任何节点写入都刷新；发酵罐排序与「熟度」用 |
| ...timestamps | | |

索引：`(ownerId, status, lastTouchedAt)`。

### ideaNodes
| 列 | 类型 | 说明 |
|---|---|---|
| id | integer pk | |
| ideaId | integer → ideas.id cascade | |
| kind | text enum(root,idea,question,risk,resource,task,note) default 'idea' | 决定节点视觉 |
| body | text notNull default '' | 文本，纯文本 + 轻 markdown（**渲染时转义**） |
| x | real notNull default 0 | 画布坐标 |
| y | real notNull default 0 | |
| collapsed | boolean default false | 折叠时只显示一层子节点 |
| aiGenerated | boolean default false | 标出 AI 建的，方便一键清理 |
| ...timestamps | | |

索引：`(ideaId)`。

### ideaEdges
| 列 | 类型 | 说明 |
|---|---|---|
| id | integer pk | |
| ideaId | integer → ideas.id cascade | 冗余，便于整图读写 |
| sourceId | integer → ideaNodes.id cascade | |
| targetId | integer → ideaNodes.id cascade | |
| label | text default '' | 关系词（「导致」「依赖」「替代」） |
| kind | text enum(tree,link) default 'link' | tree=主干父子，link=跨枝关联 |
| aiGenerated | boolean default false | |
| ...timestamps | | |

约束：`(ideaId, sourceId, targetId, kind)` 唯一。禁止自环（应用层校验）。

### ideaAiRuns（AI 操作日志，撤销/审计用）
| 列 | 类型 | 说明 |
|---|---|---|
| id | integer pk | |
| ideaId | integer → ideas.id cascade | |
| actorId | integer → users.id set null | |
| action | text enum(connect,layout,expand,brainstorm,feasibility,document) | |
| status | text enum(pending,applied,rejected,failed) default 'pending' | |
| request | text default '{}' | JSON：入参（选中节点、用户提示等） |
| response | text default '{}' | JSON：模型原始产出 |
| appliedPayload | text | JSON：用户实际接受的部分（撤销依据，用于「撤销这次 AI 操作」） |
| ...timestamps | | |

### ideaFeasibility（可行性评分，可多次评估留历史）
| 列 | 类型 | 说明 |
|---|---|---|
| id | integer pk | |
| ideaId | integer → ideas.id cascade | |
| dimensions | text notNull | JSON：`{goal:0-5, resource, time, skill, dependency, risk}` |
| reasons | text notNull | JSON：每维一句依据 |
| verdict | text enum(go,ferment,split,drop) | |
| suggestion | text default '' | 建议动作 |
| model | text default '' | 用了哪个模型 |
| createdAt | timestamp_ms notNull | |

### ideaDocuments
| 列 | 类型 | 说明 |
|---|---|---|
| id | integer pk | |
| ideaId | integer → ideas.id cascade | |
| kind | text enum(charter,prd,suggestion) | charter=立项书，prd=产品需求，suggestion=相关建议 |
| title | text notNull | |
| bodyMd | text notNull | Markdown 正文 |
| version | integer notNull default 1 | 重新生成递增，历史不删 |
| model | text default '' | |
| ...timestamps | | |

### userAiCredentials（用户自带 key）
| 列 | 类型 | 说明 |
|---|---|---|
| id | integer pk | |
| userId | integer → users.id cascade | |
| label | text notNull default '默认' | 用户自己命名，可存多条 |
| baseUrl | text notNull | OpenAI 兼容端点，用户自填 |
| model | text notNull | 模型 id，用户自填 |
| keyCipher | text notNull | **AES-256-GCM 密文**，格式 `v1:iv:tag:data`（base64） |
| keyHint | text notNull | 明文永不出库，只存末 4 位用于界面显示 |
| isDefault | boolean notNull default false | 每人只允许一条 true（应用层保证） |
| lastCheckedAt | timestamp_ms | 上次「测试连接」时间 |
| lastCheckOk | boolean | 上次结果 |
| ...timestamps | | |

唯一约束：`(userId, label)`。索引：`(userId)`。
**这个表永远不参与任何跨用户查询，任何页面不得把 `keyCipher` 传给客户端。**

迁移：`npm run db:generate && npm run db:migrate`。

## 4. 页面与交互

### 4.1 `/ideas` 列表
沿用 `Workspace` 壳层 + `notebook.css` 的 section/行式列表规范，不套卡片。

- 顶部分组：**在写**（seed/growing）、**发酵罐**（fermenting）、**已立项**（promoted）、**已归档**（archived）。
- 每行：标题 · 节点数 · 最后触碰（相对时间）· 状态印章。
- 一行空状态文案，不渲染空容器。
- 主按钮 `新建想法`（同 topbar 的 `primary-button`）。

### 4.2 `/ideas/new`
只要一个输入框 + 一句「随便写，之后慢慢长」。提交即创建 idea + root 节点，跳画布。**不做多字段表单。**

### 4.3 `/ideas/[id]` 画布（核心）
技术选型：`@xyflow/react`（React Flow v12）+ `dagre`（自动布局）+ `elkjs` 不用。
理由：需要任意连线、拖拽、框选、minimap，树形库（mind-elixir）做不了跨枝关系和 AI 建议边。

**画布区**
- 背景网格用 `notebook.css` 新增的 token（见 5.3），不用外部图片。
- 节点：圆角 4px，按 `kind` 用现有语义色描边（idea=墨、question=石板蓝、risk=危险红、resource=赭黄、task=叶绿、note=灰）。AI 生成的节点加虚线描边。
- 双击空白 = 新建节点并直接进入编辑；Tab = 加子节点；Enter = 加同级；Delete = 删节点（连带边，可撤销）。
- 连线：从节点边缘 handle 拖出；连线中点可加关系词。
- 右栏（可收起）：「AI 助手」按钮组 + 「可行性」+「生成文档」。

**AI 建议层（关键）**
所有 AI 产出先进 `pending` 建议层，不碰真实图数据：

- **建议边**：画成虚线 + 半透明 + 中间 `?` 徽标。点击弹出小卡：建议理由 + 「接受 / 改写关系词 / 忽略」。
- **建议节点**：幽灵节点，同样三选一。
- **批量**：顶部出现 `3 条建议` 条，含「全部接受 / 逐条看 / 全部忽略」。
- **布局预览**：AI 整理布局先算好目标位置，以 60% 透明度动画预览（可用「对比」按住看原样），确认才落库；取消则坐标不动。
- 每次接受/忽略写完 `ideaAiRuns.appliedPayload`，支持「撤销这次 AI 操作」。

**撤销栈**
客户端 snapshot 历史（nodes+edges 全量 JSON），上限 50 步，`Ctrl+Z` / `Ctrl+Shift+Z`。
服务端保存走 debounce 600ms 的全量 diff 写（图规模小，直接整图 upsert 最省事）。

**发酵罐入口**：画布右上 `丢进发酵罐`，弹一个字段：`为什么不现在做` + `等什么条件`，然后 status→fermenting。

**立项收口**：`立项` 按钮 → 弹层含两个**独立勾选框**（默认都不勾）：
- ☐ 创建站内项目（`projects` 记录）
- ☐ 生成项目文档（charter + prd）

勾选情况对应动作：
- 只勾项目：建 `projects`（status `draft`，ownerId=当前用户）+ 从导图生成 `project_stages`（按 tree 主干层级）+ 回填 `ideas.projectId`。
- 只勾文档：只写 `ideaDocuments`，idea 状态留在 `growing`（用户可能只想存档）。
- 都勾：两者都走。
- 都不勾：只把状态设为 `promoted`？**不允许**——按钮禁用并提示至少选一项。

### 4.4 `/ideas/ferment` 发酵罐可视化
不是列表，是可视图。规则：

- 每颗想法 = 一个圆点，**直径 = 节点数**，**颜色 = 距上次触碰的时间**（新→赭黄，久→石板蓝，超 30 天→灰）。
- 横轴 = 创建时间，纵轴 = 熟度（节点数 × 最近触碰衰减）。
- 气泡可点进画布；悬停显示 `为什么不现在做`。
- 顶部一句结论 + 建议动作：「有 2 颗超过 30 天没动，建议放弃或降低优先级」。
- 原生 SVG 手写，不引图表库（离线可用）。

## 5. AI 层（用户自带 key）

### 5.0 原则
**每个用户用自己的 API key**，站点不提供共享额度。由此三条硬要求：

1. key **只在服务端解密使用**，任何响应、日志、错误信息里都不得出现明文。
2. key 落库必须加密。主密钥来自 env `AI_CONFIG_SECRET`（32+ 字节随机串，写 `.env.example` 空值注释）。主密钥缺失时：允许保存？**不允许**——保存接口直接 503 并在设置页提示运维未完成配置，避免明文落库。
3. 用户没配 key 时，想法模块**全部功能照常可用**，只是 AI 按钮禁用 + 引导「去配置」。

加密实现：`lib/ai-crypto.ts`，`crypto.createCipheriv('aes-256-gcm', key, iv12)`，存 `v1:<iv>:<tag>:<data>`（base64）。主密钥用 `crypto.scryptSync(AI_CONFIG_SECRET, 'rongshi-ai', 32)` 派生，不要直接把字符串当 key。

### 5.1 设置页 `/settings/ai`
- 表单：名称 / 端点 baseUrl / 模型 id / API Key。
- 保存后列表显示：`名称 · 模型 · sk-…abcd · 上次测试通过/失败`。**编辑时 key 输入框留空 = 不改**。
- 按钮：`测试连接`（发一条 1 token 的最小请求，结果写 `lastCheckedAt/lastCheckOk`）、`设为默认`、`删除`。
- 支持多条配置，AI 动作默认用 default 那条。
- 从画布点「去配置」直接跳这里并带 `?next=/ideas/{id}`。

### 5.2 调用方式
- 服务端 route handler：`POST /api/ideas/[id]/ai`，`action` 区分。
- 用**当前登录用户**的默认凭据，OpenAI 兼容 `POST {baseUrl}/chat/completions`。
- 该用户无凭据 → `412` + `{reason:'no_credential'}`；前端据此显示引导，不当成错误弹窗。
- 上游失败 → 402/401/429/5xx 原样映射成可读文案（配额、key 无效、限流、上游故障），并写 `ideaAiRuns.status='failed'`。
- 超时 60s；不做重试（用户手动点重试）。

### 5.3 六个动作的 I/O 契约
统一要求模型返回**严格 JSON**（`response_format: json_object`，不支持的降级为解析首个 `{...}`），服务端做 zod-less 手写校验，字段缺失整条丢弃而不是崩。

| action | 入参 | 产出 |
|---|---|---|
| `connect` | 全图节点（id/kind/body）+ 选中节点 | `{edges:[{source,target,label,reason,confidence}]}`，source/target 必须是已有节点 id |
| `layout` | 全图结构（不含坐标） | `{positions:[{id,x,y}]}` 全部节点必须齐；或 `{tree:[{id,children}]}` 由服务端跑 dagre |
| `expand` | 目标节点 + 上下文祖先链 | `{nodes:[{kind,body,parent,reason}]}` |
| `brainstorm` | 主题 + 现有关键词 | `{nodes:[{kind,body,parent,reason}]}`，6–10 条，故意发散 |
| `feasibility` | 主题 + 全部节点正文 | `{dimensions:{goal,resource,time,skill,dependency,risk},reasons:{同键:字符串},verdict,suggestion}`，维度 0–5 整数 |
| `document` | 主题 + 全图 + 可行性最近一次 | `{charter:{title,bodyMd},prd:{title,bodyMd},suggestion:string}` |

Prompt 里的硬约束：
- 不允许编造用户没写的事实；不确定就写「待确认」。
- 关系词只用短词（≤6 字）。
- 文档用中文，Markdown，含 背景/目标/范围/里程碑/风险/待确认 六节。

### 5.4 样式 token（追加到 `notebook.css`）
只允许新增这几个，且必须以现有 token 为基准推导，不引入新的色相：

```css
--canvas-bg: #f7f3ea;      /* 画布底，比 --paper 略亮 */
--canvas-dot: #ddd5c6;     /* 网格点 */
--edge-line: #b9ae9c;      /* 普通连线 */
--edge-ai: rgba(75,98,116,.55);  /* AI 建议边，石板蓝 */
--node-sheet: #fffdf8;     /* 节点面，复用 --sheet 值 */
```
禁忌照 `DESIGN.md`：不加渐变、不加阴影（浮层除外）、圆角 4/6px、动效 160/220ms。

## 6. 权限
- 默认私有：非 owner 访问 `/ideas/[id]` 返回 404（不是 403，避免探测）。
- `visibility = team` 时，团队成员可读不可改；改需 owner 或 admin。
- 立项创建的 `projects` 记录走现有 `lib/projects.ts` 与权限逻辑，不新开一套。

## 7. 交付拆分

**Phase 1（不依赖任何 key，跑完即可用）**
1. schema 六张表 + `userAiCredentials` + 迁移
2. `lib/ai-crypto.ts` 加解密 + 单测式校验脚本
3. `/settings/ai` 凭据 CRUD + 测试连接（无凭据时想法模块照常可用）
4. `/ideas` 列表、`/ideas/new`、`/ideas/[id]` 画布（增删节点/连线、拖拽、撤销栈、防抖保存）
5. 发酵罐入口与 `/ideas/ferment` 可视化
6. 立项弹层（两个勾选）+ 建 project + 回填

**Phase 2（用户配了 key 就能用）**
7. `/api/ideas/[id]/ai` 六个 action（带凭据解析与错误映射）+ 建议层 UI（虚线边、幽灵节点、批量条、布局预览对比）
8. 可行性面板 + 文档生成与版本

**验收（每 phase 都要跑）**
- `npm run typecheck` 零错误
- `npm run build` 通过
- 手测脚本：新建 → 加 8 节点 3 边 → 刷新数据一致 → 发酵罐出现 → 立项建出 project 且 stages 正确
- 现有 `verify:*` 脚本仍全绿（不得回归）
