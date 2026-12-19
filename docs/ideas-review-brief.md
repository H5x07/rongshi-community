# 代码审核任务（reviewer）

对象仓库：`D:\my work\代码\rongshi-community`（Next.js 15 App Router + React 19 + SQLite/better-sqlite3 + drizzle-orm）
本次新增的功能模块：**想法模块（/ideas）Phase 1** + **用户自带 AI key 的凭据管理（/settings/ai）**

## 你的角色
你是审核者，**不负责重写**。目标是找出真实缺陷，不是提风格偏好。

## 审核范围（只看这些）
- `docs/ideas-module-spec.md`（需求规格，判断实现是否符合）
- `lib/ideas.ts`
- `lib/ai-crypto.ts`
- `app/ideas/**`（`page.tsx`、`new/`、`[id]/canvas.tsx`、`[id]/data/route.ts`、`ferment/page.tsx`、`http.ts`、`layout.tsx`）
- `app/settings/ai/**`
- `drizzle/0016_last_luke_cage.sql` 与 `lib/db/schema.ts` 末尾新增的七张表
- `app/components/workspace.tsx` 的改动
- `app/notebook.css` 末尾新增的 token 与类
- `scripts/verify-ideas.ts`

## 重点查这些（按严重度排序）

### A. 安全（最高优先级）
1. `userAiCredentials.keyCipher` 是否可能泄漏到任何客户端响应、日志、错误信息、React props、RSC payload。**逐条追调用链**。
2. AES-256-GCM 用法：IV 是否每次随机、是否 12 字节、tag 是否校验、密钥派生是否合理、密文格式解析是否可能 panic。
3. 越权：非 owner 能否通过 `/ideas/[id]/data`、保存接口、立项接口读写他人想法。`visibility='team'` 是否只读。
4. 是否存在跨用户查询能拿到别人凭据。
5. CSRF：变更类请求是否有来源校验（`verify-ideas.ts` 里提到 cross-origin mutation 返回 403，核对实现是否真覆盖所有写接口）。
6. 注入：节点 `body` 文本渲染是否转义，是否用了 `dangerouslySetInnerHTML`。

### B. 数据正确性
7. 整图保存的事务边界：diff-upsert + 删除消失行是否原子；中途失败是否留下半张图。
8. 自环、跨 idea 的边注入、tree 成环是否都被拒。
9. `graphVersion` 乐观锁：409 冲突路径下本地内容是否真的保住；并发保存会不会丢节点。
10. `lastTouchedAt` 刷新时机是否正确（任何节点写入都要刷新）。
11. 立项：`projects` / `project_stages` / `project_members` / `project_history` 是否同事务；重复点立项是否幂等；`ideas.projectId` 回填是否一致。
12. 级联删除：删 idea 时 nodes/edges/aiRuns/feasibility/documents 是否都跟着走，有没有孤儿行。

### C. 前端可靠性
13. `canvas.tsx` 的撤销栈：是否只存客户端快照、50 步上限、撤销后与服务端状态是否可能分叉。
14. 防抖保存：卸载/跳转时是否有 pending 丢失（是否 `beforeunload` / 路由拦截）。
15. React Flow 节点 id 与服务端 integer id 的类型转换是否有精度或字符串/数字混用问题。
16. 大图性能：每次全量快照 + 全量保存，节点上千时是否会有明显卡顿（给出阈值判断，不要求优化）。

### D. 与规格的一致性
17. 规格里「AI 全部走建议层」「立项两个勾选、都不勾禁用」等约束在 Phase 1 是否有对应的挂点或占位。
18. 是否有超出简报范围的改动（越界修改既有文件）。

## 明确不做
- 不要修改任何文件。**只输出报告。**
- 不要跑 `npm install`、不要起 dev server。
- 不要提纯风格偏好（缩进、命名喜好、注释多少）。
- 不要因为"Phase 2 没做"就记缺陷，那是计划内。

## 允许跑的命令（只读）
```
npm run typecheck
npx tsx scripts/verify-ideas.ts
```
如需读依赖类型定义，直接读 `node_modules` 里的 `.d.ts`。

## 输出格式
按严重度分组，每条包含：

```
[严重度: 阻断/高/中/低] 一句话标题
位置：文件:行号
问题：具体是什么，为什么是问题
证据：代码片段或命令输出
建议：怎么改（一两句，不要贴完整补丁）
```

最后给一段总结：**阻断级几条、高级几条**，以及「是否可以进入 Phase 2」的明确判断。

如果某处你怀疑但无法确认，写进「存疑」小节，不要算成缺陷。
