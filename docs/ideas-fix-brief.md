# 修复任务：6astra 审核发现的问题（Phase 1.5）

对象仓库：`D:\my work\代码\rongshi-community`
审核报告全文见 `docs/ideas-review-report.md`（如不存在，以本文件为准）。
规格：`docs/ideas-module-spec.md`

只修下面 6 条，**不要顺手重构**，不要动 Phase 2 的内容（AI 建议层/可行性/文档生成）。

---

## H1（高）元数据更新会给旧图换上新版本号，绕过乐观锁

**位置**：`app/ideas/[id]/canvas.tsx`（`update()` 约 62/144/183 行）、`app/ideas/[id]/data/route.ts:20-27`、`lib/ideas.ts:77,85-86`

**复现**：A、B 同时打开同一想法 → B 新增节点保存 → A 无本地改动，只改可见范围（`flush()` 因无待存内容直接返回）→ A 拿到新版本号但仍持旧图 → A 编辑节点保存，版本校验通过，**B 的新节点被删**。

**要求**：把「图版本」与「元数据」彻底分开。
- 服务端：`update`（改标题/可见范围/状态/发酵备注）、`promote` 等**非图写入**的 action，响应里**不得返回 `version`**。
- 客户端：只在**图保存成功**时更新 `version.current`；元数据类响应不得推进本地版本。
- 若确实需要元数据并发保护，另加 `metaVersion` 字段并单独校验，不要与图版本混用。

**验收**：新增回归断言 —— 元数据更新后，客户端持有版本不变；用旧图 + 旧版本保存返回 409 且另一页节点仍在。

---

## H2（高）浏览器后退/前进时保存失败被吞掉，未保存内容无恢复路径

**位置**：`app/ideas/[id]/canvas.tsx:94-110`

**要求**：卸载前保存失败不能静默丢弃。加本地草稿兜底：
- 画布有未保存改动时，把 `{nodes, edges, baseVersion, savedAt}` 写入 `localStorage`，键名 `idea-draft:<ideaId>`。
- 图保存成功后清除该草稿。
- 重新进入该想法时，若存在草稿且 `baseVersion` 与服务端当前版本不同，页面顶部出现一行提示：`检测到未保存的草稿（保存于 …）`，两个按钮 `恢复草稿` / `丢弃`。恢复 = 用草稿内容覆盖画布并标记为待保存（走正常保存流程，409 时按现有冲突逻辑处理，保留本地）。
- 卸载时仍尝试 `flush()`，但失败不再只是 `.catch(() => {})`，至少要落到草稿。

**验收**：脚本或手测 —— 构造 409 后刷新页面，草稿提示出现，点恢复后内容回来。

---

## M1（中）Phase 1 规格要求的「测试连接」未实现

**位置**：`app/settings/ai/credentials.tsx:23`、`app/settings/ai/data/route.ts:9-16`

**背景**：规格 `docs/ideas-module-spec.md` 5.1 明确把「测试连接」列入 Phase 1。之前简报错误地让 worker 延后，现在补上。

**要求**：
- 新增 action `test`：用**当前用户**该条凭据，向 `{baseUrl}/chat/completions` 发最小请求（`max_tokens: 1`，一条 `"ping"`），超时 20s。
- 结果写 `lastCheckedAt` / `lastCheckOk`。
- 失败时返回可读文案：401/403 → `key 无效或无权限`；429 → `限流`；5xx/网络 → `上游故障或端点不可达`；**任何情况下都不得回显 key**，错误体只透出状态码与截断后的 message（≤200 字）。
- 前端按钮解除禁用，点击后行内显示结果，成功后刷新列表。
- 未配置 `AI_CONFIG_SECRET` 时仍返回 503（与 save 一致）。

---

## M2（中）前端不限制节点/边数量，超限后整张图永远存不上

**位置**：`lib/ideas.ts:46`（服务端 500 节点 / 2000 边）、`app/ideas/[id]/canvas.tsx:116-120,161-170`

**要求**：
- 抽一组共享常量 `IDEA_LIMITS = { nodes: 500, edges: 2000 }`，前后端共用（放 `lib/ideas.ts` 导出，客户端 import）。
- 新增节点/连线前判断，超限则阻止并提示（例：`节点已达上限 500，先删一些再加。`），**不能等到保存才失败**。
- 已有图即使已超限，编辑文本与删除仍必须能保存。

---

## M3（中）从右栏再次编辑节点不重置撤销记录标记

**位置**：`app/ideas/[id]/canvas.tsx:145,174`

**要求**：统一进入编辑态的入口。右栏 `onClick={() => setEditing(selectedNode.id)}` 改走与双击相同的入口，保证每次开始新一轮节点编辑都重置 `editRecorded.current = false`，撤销栈一次只回退一轮编辑。

---

## M4（中）团队想法的管理员编辑权限未实现

**位置**：`lib/ideas.ts:17-20`、`app/ideas/[id]/page.tsx:11`

**规格原文**：`visibility = team` 时，团队成员可读不可改；改需 **owner 或 admin**。

**要求**：
- 后端写权限判断改为：`ownerId === userId` 或 `role === 'admin' && visibility === 'team'`。私有想法仍然只有 owner。
- 前端 `readOnly` 同步该规则。
- 不改动私有想法的访问边界（非 owner 访问私有仍 404）。

---

## 硬约束
- 只改上述位置涉及的文件：`lib/ideas.ts`、`app/ideas/**`、`app/settings/ai/**`、`scripts/verify-ideas.ts`、必要时 `app/notebook.css`（只追加）。
- 不修改既有表结构（若确需加列，先停下来报告）。
- 不改 `lib/projects.ts` 与既有项目/通知逻辑。
- 不引入新依赖。
- 不 `git commit`。

## 必须自检并贴真实输出
```
npm run typecheck
npx tsx scripts/verify-ideas.ts
npm run verify:personal-todos
npm run build
```
并在 `scripts/verify-ideas.ts` 里为 H1、H2（草稿逻辑可用纯函数单测）、M2、M4 各加至少一条断言。

## 报告格式
1. 逐条说明 H1/H2/M1/M2/M3/M4 怎么改的（文件:行号）
2. 新增的回归断言列表
3. 四项自检真实输出
4. 做不到或与审核建议有分歧的地方（说明理由，不许静默跳过）
