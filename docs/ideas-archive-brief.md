# 想法模块「归档」状态 — 实施简报

项目根：`D:\my work\代码\rongshi-community`（Next.js 15 + React 19 + Drizzle + better-sqlite3，Windows / pwsh）

## 1. 需求

用户把思维导图写完后，除了「立项」，还可以选择「归档」：想法保留、可回看，但不创建项目。
归档 = 冻结的存档：导图锁定不可编辑，随时可以「恢复编辑」回到 growing。

**新增状态值：`archived`（中文标签「已归档」）**。不要重命名或删除已有 `seed / growing / fermenting / promoted / dropped`。

## 2. 现有状态与入口（必须保留）

| 入口 | 当前位置 | 现在行为 | 本次处理 |
|---|---|---|---|
| 想法列表分组 | `app/ideas/page.tsx` `groups` | 在写(seed/growing) / 发酵罐(fermenting) / 已立项(promoted)；dropped 折叠区 | **新增**「已归档」分组，保留其余分组与 dropped 折叠区 |
| 画布右上操作区 | `app/ideas/[id]/canvas.tsx` 第 614 行附近 `idea-toolbar-end` | 无 projectId 时：丢进发酵罐 / 立项；有 projectId 时：查看项目 | **新增**「归档」按钮；归档后该位置改为「已归档」+「恢复编辑」 |
| 发酵罐 | 同 toolbar，「丢进发酵罐」→ modal ferment | status→fermenting + fermentNote | 保持不变 |
| 立项 | 同 toolbar，「立项」→ modal promote | 建 project / 生成文档 | 保持不变；被归档拦截 |
| 侧栏状态操作 | canvas 第 716 行 | fermenting/dropped 显示「捞回来继续写」；无 projectId 显示「放弃」 | 归档也显示「恢复编辑」；归档时隐藏「放弃」 |
| 服务端更新 | `app/ideas/[id]/data/route.ts` POST `action:"update"` | 透传 status | 不改路由，只改 `lib/ideas.ts` 的校验 |
| 服务端导图保存 | 同路由 POST `action:"graph"` | 任何可编辑者都能保存 | 归档后拒绝保存 |
| 服务端立项 | 同路由 POST `action:"promote"` | 建项目 | 归档后拒绝立项 |

## 3. 行为规则（服务端为准，界面只是提示）

| 规则 | 结果 |
|---|---|
| seed / growing / fermenting / dropped → archived | 允许（owner 或 admin+team 可编辑者） |
| archived → archived | 幂等，允许 |
| archived → growing | 允许，含义「恢复编辑」 |
| archived → fermenting / dropped | 拒绝，409「归档的想法请先恢复再修改」 |
| promoted（已有 projectId）改任何 status | 继续拒绝（保持现有文案「已立项的想法不能更改状态」） |
| archived 后 `saveIdeaGraph` | 拒绝，409「想法已归档，先恢复再编辑」 |
| archived 后 `promoteIdea` | 拒绝，409「已归档的想法请先恢复再立项」 |
| archived 的标题 / 可见范围 | 允许修改（不是导图内容） |
| 团队只读用户 | 行为不变，不能归档/恢复 |

归档**不新增备注字段**，不写 fermentNote，不做数据库迁移（`ideas.status` 是纯 text 列，无 CHECK 约束）。

## 4. 代码改动清单（允许修改的文件，仅这些）

1. `lib/db/schema.ts` — `ideas.status` enum 追加 `"archived"`（第 275 行）。
2. `lib/ideas.ts`
   - `updateIdea` 入参 status 联合类型加 `"archived"`；实现第 3 节的状态转换校验。
   - `saveIdeaGraph`：`owner()` 之后加归档拒绝（409）。
   - `promoteIdea`：`owner()` 之后、`if (idea.projectId)` 之前加归档拒绝（409）。
   - 不改 `listIdeas` 的查询形状；归档项本来就会被列出。
3. `app/ideas/page.tsx` — `groups` 增加 `{ label: "已归档", statuses: ["archived"] }`（放在 已立项 之后）；`labels` 增加 `archived: "已归档"`。保留 dropped 折叠区。
4. `app/ideas/[id]/canvas.tsx`
   - 解构时把 `readOnly` prop 改名为 `permissionReadOnly`，在 `idea` state 声明之后派生：
     `const readOnly = permissionReadOnly || idea.status === "archived";`
     这样所有既有 `disabled={readOnly}` / `flush()` 守卫自动锁住归档想法，**不要逐个改 39 处**。
   - 顶部状态文案：`{permissionReadOnly ? "团队只读" : idea.status === "archived" ? "已归档" : saveStatus}`。
   - `modal` 状态联合类型增加 `"archive"`。
   - toolbar `idea-toolbar-end` 三分支：projectId → 查看项目（不变）；archived → `<span className="muted-copy">已归档</span>` + 「恢复编辑」按钮（`disabled={permissionReadOnly || busy}`，点击 `await update({ status: "growing" })` 后 `setIdea` + 提示「已恢复编辑。」）；其余 → 丢进发酵罐 / **归档** / 立项。
   - 「归档」按钮：`className="secondary-button"`，打开 `modal: "archive"`。
   - 归档 modal（第三分支）：标题「归档想法」，说明「归档后导图会锁定，方便日后回看；不会创建项目，随时可以恢复编辑。」，确认按钮文案「确认归档」，提交时 `await update({ status: "archived" }); setIdea({ ...idea, status: "archived" }); setNotice("已归档，导图已锁定。");`
   - 侧栏：`["fermenting", "dropped", "archived"].includes(idea.status)` 显示恢复按钮；归档时文案「恢复编辑」，其余保持「捞回来继续写」；点恢复后提示「已恢复编辑。」或保留原文案（归档场景用「已恢复编辑。」更好，按状态分支）。
   - 「放弃」按钮条件改为 `!idea.projectId && idea.status !== "archived"`。
   - 归档时在标题行下方显示一条提示（`role="status"`）：`<p className="idea-archive-note" role="status">这颗想法已归档，导图已锁定。需要继续修改请点「恢复编辑」。</p>`。
   - 本地草稿恢复条：`draft && idea.status !== "archived"`（归档时不再提示应用本地草稿，否则保存必失败）。
   - 不要改画布、连线、AI 建议、字号等任何无关逻辑。
5. `app/ui-refinements.css` — 在 `.status-mark-dropped` 旁加：
   `.status-mark-archived { color: var(--ink-2); }`
   并新增：
   `.idea-archive-note { margin: 10px 0 0; padding: 10px 12px; border-left: 3px solid var(--line-strong); background: var(--paper-deep); color: var(--ink-2); font-size: 13px; line-height: 1.6; }`
6. `scripts/verify-ideas.ts` — 追加归档断言（见第 6 节）。
7. `docs/ideas-module-spec.md` — 只做最小同步：状态机加 `archived`、状态表 enum 加 archived、列表分组加「已归档」、补一句归档收口（锁定 + 恢复）。保留其它历史内容。
8. `docs/ideas-archive-report.md` — 新建，短报告：改了哪些文件、验证命令与真实输出、遗留风险。

**禁止修改**：`drizzle/**`（无需迁移）、`app/projects/**`、`lib/projects*.ts`、`app/ideas/ferment/**`、`app/api/ideas/[id]/ai/route.ts`、`lib/ai-actions.ts`、`scripts/verify-ai-actions.ts`、任何 `.env*`、任何依赖/锁文件。

## 5. 术语与文案

- 状态值：`archived`；列表/印章标签：「已归档」。
- 按钮：「归档」「确认归档」「恢复编辑」；提示：「已归档，导图已锁定。」「已恢复编辑。」
- 不使用「完成」「关闭」「删除」等歧义词。

## 6. 验证要求（必须真实执行并把输出摘要写进报告）

1. `npx tsc --noEmit` — 0 error。
2. `npm run verify:ideas` — 全部通过。新增断言至少覆盖：
   - `updateIdea(id, owner, { status: "archived" })` 后 `readIdea().idea.status === "archived"`；
   - 归档后 `saveIdeaGraph` 抛 `IdeaError` 且 `status === 409`；
   - 归档后 `promoteIdea` 抛 `IdeaError` 且 `status === 409`；
   - 归档后 `updateIdea({ status: "fermenting" })` 抛 409；`updateIdea({ status: "growing" })` 成功，随后 `saveIdeaGraph` 成功；
   - HTTP 层：`POST /ideas/:id/data {action:"update",status:"archived"}` 返回 200 且 GET 读到 archived；同一想法 `POST {action:"promote"...}` 返回 409；
   - `listIdeas(owner)` 中能看到 archived 项。
   注意测试脚本使用临时数据库并自建 fixture，不要动 `data/*.db`。
3. `npm run build` — 成功（构建前确认没有 dev server 占用 `.next`，不要启动 dev server）。
4. 检查 `git diff --stat` 只包含允许清单内的文件；未跟踪文件只有报告与简报。

## 7. 交付

- 完成后在回复里给出：改动文件列表、三条验证命令的结果（通过/失败 + 关键行）、任何偏离本简报的地方及原因。
- 遇到规格冲突（例如测试与实现不一致）先按本简报实现并在报告中明确指出，不要静默改需求。
- 不要递归调用 `opencode run` 或其它编码代理。