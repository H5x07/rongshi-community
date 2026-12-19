# Phase 2b 施工简报：前端建议层（AI 交互界面）

对象仓库：`D:\my work\代码\rongshi-community`
规格：`docs/ideas-module-spec.md` 第 4.3 节（AI 建议层）。**先读它。**
后端已完成并通过验证：`lib/ai-actions.ts`、`app/api/ideas/[id]/ai/route.ts`。**契约以代码为准，不要改后端。**

## 一、文件所有权（重要：另一个会话正在改别的文件）

**允许改**：
- `app/ideas/[id]/canvas.tsx`（在现有实现上叠加，不许回退已有逻辑）
- `app/ideas/ideas-ai.css`（新建，AI 相关的全部样式放这里）
- `app/ideas/layout.tsx`（只加一行 `import "./ideas-ai.css";`）
- `app/ideas/suggestions.ts`（新建：建议层的纯函数，便于单测）
- `scripts/verify-ai-ui.ts` 或 `.cjs`（新建，浏览器验证脚本）

**严禁改**：`app/notebook.css`、`app/ui-refinements.css`、`app/layout.tsx`、`app/community/**`、`app/projects/**`、`lib/ai-actions.ts`、`lib/ideas.ts`、`lib/db/schema.ts`、`app/api/**`。
原因：另一个会话正在改 `app/layout.tsx`、`app/community/page.tsx`、`app/projects/[id]/*`、`app/ui-refinements.css`。碰了就会互相覆盖。

**样式规则**：只允许用 `notebook.css` 里已有的 token（`--paper`、`--ink`、`--seal`、`--leaf`、`--ochre`、`--slate`、`--danger`、`--edge-ai`、`--canvas-bg` 等）。不引入新色值、不用渐变、不用大圆角（4/6px）、动效 160/220ms。**不要用 `dangerouslySetInnerHTML`。**

## 二、要实现的交互

### 1. 启用现有 AI 按钮（右栏，现在全是 disabled）
`建议连线` / `AI 整理布局` / `展开节点` / `发散想法` / `评估可行性` / `生成文档`。
- 未配 key（`hasCredential === false`）：保持禁用 + 现有「还没配 Key」提示。
- 点击后按钮进入 loading（文案变化即可，不要阻塞整个画布）。
- 后端返回的 `error` 文案**原样显示**在 `role="status"` 区域，不要自己编。

### 2. 建议层（所有 AI 产出的节点/边都先进这里，绝不直接改图）

请求 `POST /ideas/<id>/ai`：

| action | 请求体 | 响应 |
|---|---|---|
| 建议连线 | `{action:"connect"}` 或 `{action:"connect",nodeIds:[选中]}` | `{runId, suggestions:[{id,source,target,label,reason,confidence}]}` |
| 整理布局 | `{action:"layout"}` | `{runId, positions:[{id,x,y}]}` |
| 展开节点 | `{action:"expand",nodeId}` | `{runId, suggestions:[{id,kind,body,parent,reason}]}` |
| 发散想法 | `{action:"brainstorm",nodeId?}` | 同上 |
| 评估可行性 | `{action:"feasibility"}` | `{runId, dimensions:{goal,resource,time,skill,dependency,risk}, reasons:{同键}, verdict, suggestion}` |
| 生成文档 | `{action:"document"}` | `{runId, documents:[{kind,title,bodyMd}]}` |

**建议边**：渲染为虚线（`stroke: var(--edge-ai)`、`strokeDasharray`），中点一个 `?` 徽标。点它弹小卡：`reason` + 三个动作 `接受` / `改写关系词`（输一个 ≤6 字的关系词再接受）/ `忽略`。

**建议节点**（expand/brainstorm）：幽灵节点——虚线描边 + 60% 透明度 + `AI` 角标。位置由前端算：挂在 `parent` 节点右侧，多个建议纵向错开（每行 120px），**不许落在已有节点上**。点击弹同样的卡：`reason` + `接受` / `改文字` / `忽略`。

**批量条**：右上出现 `N 条建议`，含 `全部接受` / `逐条看` / `全部忽略`。

**接受**后：真正写入图（走现有 `publish()`，进撤销栈 → `Ctrl+Z` 可得），并把这次接受的内容通过 `{action:"apply", runId, status:"applied", applied:{...}}` 报给后端。忽略同理发 `status:"rejected"`。
`apply` 失败不影响本地图（后台静默，不要弹错）。

### 3. 布局预览（必须先看后落）
`AI 整理布局` 拿到 `positions` 后**不直接应用**：
- 以 60% 透明度把节点显示在预览位置（真实坐标不动），顶部条出现 `预览新布局` + `应用` / `取消`，另加一个按住才生效的 `按住对比`（按下显示原布局）。
- 点 `应用` → 一次性 `publish()` 新坐标（进撤销栈，可 Ctrl+Z）。
- 点 `取消` → 坐标回原样，什么都不改。

### 4. 可行性面板
六维条（0–5）+ 每维一句依据 + `verdict` 徽标（`go` 立项 / `ferment` 发酵 / `split` 拆分 / `drop` 放弃）+ 建议文字。
提供一个 `按建议处理` 按钮：`go` → 打开现有立项弹层；`ferment` → 打开现有发酵罐弹层；`split`/`drop` → 只提示文案（不自动执行）。
显示最近一次的评估时间；重新评估后覆盖显示。

### 5. 文档面板
生成后展示 `charter` / `prd` / `suggestion` 三份（有几份显示几份），可切换查看，正文按 Markdown 做**极简**渲染（段落、标题、列表、粗体即可，自己写十几行，不引库，不用 innerHTML），提供 `复制` 按钮（`navigator.clipboard`，失败给提示）。
显示版本号（后端会递增）。

### 6. 撤销这次 AI 操作
接受建议前把当前图快照存下来；接受后顶部短暂出现 `撤销这次 AI 操作`（或右栏一个按钮），点击恢复到该快照并 `publish()`（同样进撤销栈）。

## 三、必须写的验证（真实浏览器 + 本地 mock 上游）

`scripts/verify-ai-ui.cjs`（放 `scripts/`，**不许放 `app/`**）：
1. 起一个本地 OpenAI 兼容 mock（`http.createServer`，按 action 返回对应 JSON），端口自选（如 3211）。
2. 临时库 migrate + 插一个 user(id=1, member)，用 **`saveAiCredential`** 写入一条凭据：`baseUrl` 指向这个 mock、`model` 随便、key 随便。**必须走加密写入，不要绕过。**
3. 起 dev server，端口用 **3112**（**不要用 3111，那是另一个会话的**）。
4. 断言：
   - 未点击前没有幽灵节点/虚线建议边。
   - `建议连线` → 出现 ≥1 条虚线建议边 + `?` 徽标；点徽标出现小卡，卡里有 `reason`。
   - 点 `接受` → 建议边变成真实边：`GET /ideas/<id>/data` 的 `edges` 数量 +1，且该边 `label` 正确。
   - 幽灵节点：`展开节点` → 出现幽灵节点；`接受` 后 `GET` 的 `nodes` 数量 +1。
   - 布局预览：`AI 整理布局` → **应用前** `GET` 的坐标不变；点 `应用` 后坐标变了。
   - `全部忽略` 后建议清空且 `GET` 数据不变。
   - 可行性：面板出现六个维度与 verdict。
   - `Ctrl+Z` 能撤掉刚接受的那条边（`GET` 数量回落——注意撤销后需保存）。
   - 控制台无错误、无横向溢出。
5. 测完关掉 mock、dev server、浏览器，删临时库。

## 四、自检并贴真实输出
```
npm run typecheck
npx tsx scripts/verify-ideas.ts
npx tsx scripts/verify-ai-actions.ts
npm run build
```

**构建注意**：另一个会话可能正跑着 `next dev`（3111）并共用 `.next`。如果 `next build` 报 `.next` 相关的奇怪错误，**不要杀别人的进程**，把原始错误贴出来交给主控处理。

## 五、报告格式
1. 改了哪些文件（逐条，含行号范围）
2. 六个交互各自怎么实现的
3. 验证脚本每条断言的真实输出
4. 四项自检真实输出
5. 与规格冲突或做不到的地方（说明理由，不许静默跳过）
