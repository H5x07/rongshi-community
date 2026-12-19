# Phase 4 施工简报：立项建议改名 + 报告分两类（项目书 / 介绍书）

对象仓库：`D:\my work\代码\rongshi-community`
背景规格：`docs/ideas-module-spec.md`（5.3 的 document 契约）、`docs/ideas-backlog-20261119.md`

## 需求（X 原话收敛）

1. 「建议」改名为 **「立项建议」**。
2. 生成报告分为两类：
   - **项目书**：保持原来的内容（立项书 `charter` + 需求文档 `prd` + 立项建议）。
   - **介绍书**：新增。**对整个思维导图做总结写成一篇文档，不进行任何建议/评估/改进意见。**

## 一、数据层

`lib/db/schema.ts` 的 `ideaDocuments.kind` 枚举，在 `["charter","prd","suggestion"]` 基础上**追加 `"intro"`**。

约束：
- 只加枚举值，**不改字段、不加列、不动其他表**。
- SQLite 下 `text(..., { enum })` 只是 TS 类型，不生成 CHECK 约束，所以理论上不需要迁移。**仍要跑一次 `npm run db:generate`**：
  - 如果生成的是空迁移或没有变化 → 直接说明，不保留空文件。
  - **如果生成了任何会改表的 SQL → 停下来报告，不要执行。**

## 二、后端（`lib/ai-actions.ts`，只动 `document` 分支与提示词）

### 提示词

`document` 的 system 要求改成：

- 返回 `{"charter":{...},"prd":{...},"suggestion":"...","intro":{"title":"...","bodyMd":"..."}}`。
- `intro` 的硬约束（写进提示词，且后端也要校验）：
  - 只做**客观总结**：这份想法在讲什么、有哪些分支、关键结论是什么。
  - **禁止**出现：建议、推荐、应当、可以考虑、改进、风险提示、下一步计划、可行性判断、优先级。
  - 结构建议：一段总述 + 按主干分支分节复述 + 一段收束的事实性小结。
  - 不得编造用户没写的内容；信息不足处写「待补充」。

### 校验

- 新增 `intro` 的解析：`title` 非空 ≤200 字，`bodyMd` 非空 ≤10000 字。
- **建议词拦截**：`intro.bodyMd` 里出现建议类词（建议/推荐/应当/应该/可以考虑/改进/下一步/优先级/可行性）→ 整次 `document` 返回 `invalid()`（HTTP 400，文案「介绍书不能包含建议内容，请重试」）。
- 原有 `charter`/`prd`/`suggestion` 的校验与字段名**一字不动**，返回结构只**新增** `documents[]` 里的 `intro` 项。
- `suggestion` 的 `title` 从 `相关建议` 改为 **`立项建议`**。

### 落库

`documents[]` 四项都写 `ideaDocuments`，`kind` 分别为 `charter`/`prd`/`suggestion`/`intro`，`version` 递增规则沿用现有实现。

## 三、前端

### 3.1 类型

`app/ideas/suggestions.ts` 的 `AiDocument.kind` 联合类型加 `"intro"`。

### 3.2 文档面板（`app/ideas/[id]/canvas.tsx` 的「生成文档」区）

按两类分组展示，顺序固定：

```
项目书
  立项书      <version> <生成时间>
  需求文档    ...
  立项建议    ...
介绍书
  介绍书      ...
```

要求：
- 组标题用 `h4` 或等价层级，不要新增卡片嵌套（遵守 `DESIGN.md`：章节 = 标题 + 墨线 + 内容）。
- 每篇文档保留现有的展开/收起与版本显示；`intro` 同样支持。
- 文案统一：**「建议」一律改为「立项建议」**。全仓 `app/ideas/**` 里所有面向用户的「建议」，只有在指**文档类别**时才改成「立项建议」；指**AI 待审建议条目**的（`建议 1/5`、`接受建议`、`建议节点文字`）**保持不变**，不要误改。
- 生成按钮的提示文案说明会一次生成两类。

## 四、立项流程

`立项` 弹层的「☐ 生成项目文档」保持原样，但勾选后要**两类文档都生成并都保存**（项目书 3 篇 + 介绍书 1 篇）。弹层说明文字补一句「同时生成介绍书」。

## 五、文件所有权

**允许改**：
- `lib/ai-actions.ts`（只动 `document` 相关：提示词、解析、`documents` 组装）
- `lib/db/schema.ts`（**只加 `"intro"` 枚举值**）
- `app/ideas/suggestions.ts`
- `app/ideas/[id]/canvas.tsx`
- `app/ideas/ideas-ai.css`（新增样式时）
- `scripts/verify-ai-actions.ts`（只追加断言）
- `scripts/ideas-repro/*`

**严禁改**：`app/notebook.css`、`app/ui-refinements.css`、`app/layout.tsx`、`app/community/**`、`app/projects/**`、`app/components/workspace.tsx`、`lib/ideas.ts`、`app/ideas/[id]/data/route.ts`、`app/api/**`、`drizzle/` 下已有迁移。

## 六、必须自检并贴真实输出

```
npm run typecheck
npx tsx scripts/verify-ideas.ts
npx tsx scripts/verify-ai-actions.ts
npm run verify:personal-todos
npm run build
```

新增断言（加到 `scripts/verify-ai-actions.ts`）至少覆盖：
1. `document` 返回 4 条 documents，kind 集合 = {charter, prd, suggestion, intro}。
2. `suggestion.title === "立项建议"`。
3. `intro` 正文含「建议」类词 → 整次 400，且**不落库**。
4. `intro` 缺失或为空 → 400。
5. 原有 charter/prd/suggestion 字段与长度限制不变。
6. 同一 idea 再生成一次，4 条 kind 的 version 各自 +1。

浏览器侧（`scripts/ideas-repro/phase4-*.cjs`，真实 Chromium）：生成一次文档后，面板出现「项目书」「介绍书」两个分组，且「立项建议」标题可见；介绍书条目可展开。

## 七、环境纪律

- 测试脚本只放 `scripts/ideas-repro/`，禁止进 `app/`。
- 删 `.next` 前必须先停 dev server。
- dev server 与 build 不同时跑。
- 端口用 3114，动手前确认 3107/3111/3112/3113 无人占用。
- 用临时库 + `UI_PREVIEW_USER_ID=1`；AI 用本地 mock 上游即可，不打真实模型。
- 不 `git commit`，不新增依赖，收尾清理临时库与进程。

## 八、报告格式

1. `db:generate` 的实际结果（有无迁移、为什么）。
2. 提示词改动前后对比（关键句）。
3. 解析/校验/落库/前端分组逐项改法与文件:行号。
4. 新增断言与真实输出。
5. 五项自检真实输出。
6. 与简报冲突或做不到的地方，说明理由。