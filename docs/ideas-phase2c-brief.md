# Phase 2c 施工简报：补齐三个缺口（收口 Phase 2）

对象仓库：`D:\my work\代码\rongshi-community`
前置已完成：`lib/ai-actions.ts`、`app/api/ideas/[id]/ai/route.ts`（Phase 2a）；建议层界面（Phase 2b）。**契约为准，不要改字段名。**

## 要补的三个缺口

### 缺口 1：文档版本号拿不到（2b 只能显示「版本号暂不可用」）
- `document` 成功的响应里，`documents[]` 每项要带上 `version`（后端本来就递增存了，把它返回出去）。
- 同时返回 `generatedAt`（ISO 字符串）。

### 缺口 2：可行性 / 文档刷新后消失（没有读取入口）
新增 **`GET /api/ideas/[id]/ai`**，返回：

```json
{
  "feasibility": [{ "id": 12, "dimensions": {...}, "reasons": {...}, "verdict": "go", "suggestion": "...", "model": "...", "createdAt": "2026-11-18T12:00:00.000Z" }, ...],
  "documents": [{ "id": 5, "kind": "charter", "title": "...", "bodyMd": "...", "version": 2, "createdAt": "...", "updatedAt": "..." }, ...],
  "hasCredential": true
}
```
- `feasibility` 按 `id` 倒序，**最多返回最近 10 条**。
- `documents` 返回**每个 kind 的最新一版**（charter/prd/suggestion 各一条），不带历史版本。
- 权限：读不到该想法（含非 owner 访问私有）→ 404；能读则返回（团队只读成员也能读，符合「只读可见」）。
- **绝不下发 `keyCipher` 或任何凭据字段。**

### 缺口 3：立项弹层的「生成项目文档」勾选是死的
`lib/ideas.ts` 的 `promoteIdea` 里现在写着：

```ts
if (options.documents) throw new IdeaError("文档生成尚未开放", 501);
```

要求改成：
- `lib/ideas.ts`：把那个 501 去掉；守卫改为 `if (!options.project) throw new IdeaError("至少选一项")`。`promoteIdea` 只负责建项目，**不要在 `lib/ideas.ts` 里 import `lib/ai-actions.ts`**（会形成循环依赖）。
- `app/ideas/[id]/data/route.ts` 的 `promote` 分支做编排：
  1. 若 `documents === true`：先 `runAiAction(id, userId, { action: "document" })`（这会写 `ideaDocuments`）。失败就把错误原样抛出，**不要建出半个项目**。
  2. 若 `project === true`：再调 `promoteIdea(id, userId, { project: true, documents: false })`。
  3. 若只勾文档（`project=false, documents=true`）：只做第 1 步，**不改 `ideas.status`，不置 `promoted`**（规格 4.3 最后一条）。
  4. 都不勾：仍返回「至少选一项」的 400 级错误。
- 响应里带上 `{ projectId: number | null, documentsGenerated: number }`。
- 用户没配 AI key 时勾文档 → 走现有 412 + `reason: "no_credential"` 语义，前端要能提示「先去配 Key」而不是崩。

## 前端要跟着改（只在 `app/ideas/**` 内）
- 画布挂载时 `GET /api/ideas/<id>/ai`，把已有的可行性评估和文档填进右侧面板（**不要**因此在挂载时就发 AI 请求）。
- 文档面板显示真实 `version`；不再显示「版本号暂不可用」。
- 立项弹层里「生成项目文档」勾选框**解除禁用**；未配 key 时勾选后提示去配置。
- 未配 key 时 `GET` 仍要能读到历史评估/文档（历史是数据，不是 AI 调用）。

## 文件所有权
**允许改**：`lib/ideas.ts`（只动 `promoteIdea` 的守卫）、`lib/ai-actions.ts`、`app/api/ideas/[id]/ai/route.ts`、`app/ideas/[id]/data/route.ts`、`app/ideas/[id]/canvas.tsx`、`app/ideas/ideas-ai.css`、`scripts/verify-ai-actions.ts`、`scripts/verify-ai-ui.ts`。

**严禁改**：`app/notebook.css`、`app/ui-refinements.css`、`app/layout.tsx`、`app/community/**`、`app/projects/**`、`app/components/workspace.tsx`、`lib/db/schema.ts`。
（另一个会话仍在改 UI 相关文件。）

dev server 用 **3112**；不要动 3111（如果它在跑）。

## 验证要求
1. 在 `scripts/verify-ai-actions.ts` 补断言：
   - `document` 响应含 `version` 且第二次调用为 2
   - `GET` 返回最近 10 条 feasibility、每 kind 最新一版文档、不含凭据字段
   - 非 owner 访问私有想法 `GET` → 404
   - 只勾文档的 promote：`ideaDocuments` 有行、`ideas.status` 不变、`projectId` 为 null
   - 项目+文档都勾：项目建出、文档写出、`projectId` 回填
   - 文档生成失败（mock 返回非法 JSON）时**不产生项目**
2. 在 `scripts/verify-ai-ui.ts` 补断言：
   - 刷新页面后可行性面板与文档仍在（来自 `GET`，不是重新生成）
   - 文档显示真实版本号
   - 立项弹层两个勾选框都能勾；只勾文档时列表里该想法**不显示为已立项**
3. 两项脚本都要能在被 mock 上游下跑通；真实浏览器那项必须真的跑 Chromium。

## 自检并贴真实输出
```
npm run typecheck
npx tsx scripts/verify-ideas.ts
npx tsx scripts/verify-ai-actions.ts
npx tsx scripts/verify-ai-ui.ts
npm run build
```

## 报告格式
1. 每个缺口怎么补的（文件:行号）
2. 新增断言与真实输出
3. 五项自检真实输出
4. 与规格/简报冲突处（说明理由）
