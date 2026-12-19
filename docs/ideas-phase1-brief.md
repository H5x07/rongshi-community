# Phase 1 施工简报（OpenCode worker）

对象仓库：`D:\my work\代码\rongshi-community`（Next.js 15 App Router + React 19 + SQLite/better-sqlite3 + drizzle）
必读：`docs/ideas-module-spec.md`（本仓库内，规格以它为准）

## 任务
按规格的「Phase 1」实现想法模块的前端与数据层，**不含任何 AI 调用**。
Phase 2（`/api/ideas/[id]/ai`、建议层、可行性、文档生成）**本轮不做**，但要把接口挂点留好（按钮禁用态 + `TODO phase2` 注释）。

## 允许修改 / 新建
- `lib/db/schema.ts`（只在文件末尾追加六张新表，不动既有表）
- `drizzle/`（由 `npm run db:generate` 生成）
- `lib/ideas.ts`（新建：想法与节点的读写、整图保存、发酵罐查询）
- `lib/ai-crypto.ts`（新建：AES-256-GCM 加解密，供 Phase 2 与设置页用）
- `app/ideas/**`（新建：列表、new、[id] 画布、ferment）
- `app/settings/ai/**`（新建：凭据 CRUD 页）
- `app/components/workspace.tsx`（只加一个 nav 项与一个 Section 联合类型成员）
- `app/notebook.css`（只追加规格 5.4 列的 5 个 token 与画布/节点必要类）
- `app/globals.css`（仅在必须时追加画布容器布局）
- `package.json`（加依赖与脚本）
- `.env.example`（加 `AI_CONFIG_SECRET=` 注释行）
- `scripts/verify-ideas.ts`（新建：Phase 1 手测脚本）

## 禁止
- 不改任何既有表结构、不改既有 `lib/projects.ts` / 权限 / 通知逻辑（只调用）
- 不改 `app/projects/**`、`app/forum/**`、`app/community/**`
- 不重构 `notebook.css` 既有类，不引入新的颜色字面量到既有组件
- 不接线任何真实 LLM 请求本轮
- 不 `git commit`

## 依赖
```
npm install @xyflow/react@13.0.2 dagre@0.8.5
npm install -D @types/dagre
```

## 实现要点（易错处点名）
1. **整图保存**：`saveIdeaGraph(ideaId, userId, {nodes, edges})` 一次事务内 diff-upsert + 删除消失的行；同时刷新 `ideas.lastTouchedAt`。客户端 600ms 防抖。
2. **权限**：非 owner 访问私有想法 → `notFound()`。`visibility='team'` 时只读。
3. **撤销**：客户端 snapshot 栈（50 步），不依赖服务端历史。
4. **发酵罐 SVG**：原生手写，不引图表库；空状态一行文案。
5. **立项弹层**：两个独立勾选框，都不勾时按钮禁用 + 提示。建 project 时 status 用 `draft`，`source` 用 `member`，并按导图主干生成 `project_stages`（orderIndex 从 0 递增，首条 status `current`）。
6. **`/settings/ai`**：`AI_CONFIG_SECRET` 缺失时保存接口返回 503 并在页面顶部给一行提示；`keyCipher` 绝不下发到客户端，列表只显示 `keyHint`。
7. **中文文案**沿用站内语气（短句、不营销）。
8. 视觉遵守 `DESIGN.md`：无渐变、无多余阴影、圆角 4/6px、动效 160/220ms、辅助文字 ≥12px。

## 必须自检并贴出输出
```
npm run typecheck
npm run build
npx tsx scripts/verify-ideas.ts
npm run verify:personal-todos
```
四项都要通过。若失败且属于本切片范围就修；若属于既有代码问题，报告而不是擅自改。

## 报告格式
1. 改了哪些文件（逐条）
2. 新增依赖与迁移文件名
3. 四项自检的真实输出（不要概括）
4. 与简报冲突或做不到的地方（不许静默跳过）
5. 留给 Phase 2 的挂点清单