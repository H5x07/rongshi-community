# 想法板块改进（2026-11-20）

依据 X 本轮提出的体验反馈，逐条落地。前端由主会话实现，后端三项由子 agent（`tokenshop/gpt-6.1-sol`）完成，主会话独立复核并跑浏览器与构建验证。

## 一、需求 → 改动

| # | 反馈 | 处理 | 位置 |
| --- | --- | --- | --- |
| 1 | 「字体改颜色似乎无效」 | 真 bug：`readableText` 会用对比度算法覆盖已选字色，浅色/低对比直接被换成黑或白。改为**显式字色优先**，仅在未设置字色时才按填充色自动取可读色；设置面板提示同步改为「文字按所选颜色显示；与填充太接近时请手动换色」 | `app/ideas/node-style.ts`、`app/ideas/[id]/canvas.tsx` |
| 2 | 「节点形状可再多点」 | 形状从 3 种扩到 6 种：矩形、圆角、胶囊、椭圆、便签（折角）、平行四边形。椭圆/平行四边形自动加内边距，避免轮廓切字；服务端校验与 Drizzle 列类型同步扩到六种（SQLite 列为无 CHECK 的 TEXT，**不需要新迁移**） | `app/ideas/node-style.ts`、`canvas.tsx`、`lib/db/schema.ts` |
| 3 | 「节点只能拓展宽度，配合字体调大似乎可解决」 | 描述本身标注「具体表现待确认」，本轮**不改行为**：宽度仍 140–420 可调，高度随内容自动伸缩。若确认需要的是「手动调高度/自由缩放」，属新需求，需单独立项 | — |
| 4 | 「拖拽建立节点回车后还要点击输入框才能创建」 | 拖拽结束焦点留在画布上，Enter 打不到表单。现在表单出现即用 `requestAnimationFrame` 聚焦内容输入框，并在 `document` 捕获阶段接管：Enter 提交（`requestSubmit`）、Escape 取消，忽略输入法合成态；创建成功后自动进入节点编辑态（原有） | `canvas.tsx` |
| 5 | 「手机端拖到节点极容易误触连接节点」 | 手柄原为 28px 且触屏常显可点，手指拖节点就会抓到它。触屏下改为 20px、默认 `pointer-events: none`，只有**选中节点**或正在连线时可用；同时给每个节点加 `connectable`（触屏仅选中节点可发起连线）做第二道保险；窄屏提示「先点选节点，再拖节点边上的圆点连线」 | `app/ideas/ideas-ai.css`、`canvas.tsx` |
| 6 | 「手机端调节字体，方框应放置在上方功能键一起」 | 窄屏（≤900px）工具栏新增字号滑块（`aria-label="工具栏字号"`），与顶部功能键同排；侧栏的字号项在窄屏隐藏，避免两处重复 | `canvas.tsx`、`ideas-ai.css` |
| 7 | 「AI 拓展节点不会根据子父节点、已有同样关系去拓展」 | 三处补齐：①请求上下文新增 `focus`（目标节点的父节点、已有子节点、同级节点、所有直接相连的树边/关联边）；②提示词要求先读 `focus`、接着已有父子与同类关系往下推、不得重复或近义改写已有子节点；③服务端按 `bodyKey` 归一化去重，丢弃与图中已有节点或同批重复的建议 | `lib/ai-actions.ts` |
| 8 | 「生成文档内容可勾选」 | 生成文档区新增勾选面板（全选/全不选、逐节点勾选，默认全选，未勾选的节点不写入）；后端 `document` 接受 `nodeIds`（非空、必须属于当前图、自动去重），图上下文、安全限额、审计计数、介绍书覆盖校验全部按勾选子图计算；未传 `nodeIds` 时仍按全图 | `canvas.tsx`、`lib/ai-actions.ts` |
| 9 | 「介绍书要摆脱思维导图模板，用文章形式」 | 提示词重写：开头一段点明问题，自然段铺开、段间承接，3–6 段，明确禁止 Markdown 标题/编号/列表/分节，禁止「节点」「分支」「连线」「导图」等结构词；保留「每个非空节点正文必须原文入文」这一可验证覆盖要求。服务端新增结构拒收：原文被掩码后再出现标题行或超过 3 行列表，判为模板化输出并报「介绍书要写成连贯文章，不要标题或清单，请重试」 | `lib/ai-actions.ts` |
| 10 | 实测「无法保存显示请求来源无效」 | 真 bug：dev 用 `--hostname 0.0.0.0` 启动时 `request.url` 的 origin 是 `http://0.0.0.0:3000`，与浏览器 Origin 永远不等。改为用 `Host` / `X-Forwarded-Host` 与 Origin 的 host 比对（含逗号列表与大小写处理），`null` 直接拒绝；CSRF 语义不变 | `app/ideas/http.ts` |
| 11 | 实测「拖到空白建节点还要点输入框、点空白」 | 三个原因叠加：①拖拽使用 pointer capture，`onConnectEnd` 的 `event.target` 是手柄而不是画布，`closest('.react-flow__pane')` 恒为 null，表单根本不弹；改为 `document.elementFromPoint(clientX, clientY)` 判定落点。②`onPaneClick` 无条件清空表单，半途点空白就丢弃输入；现在仅当表单打开超过 500ms 且内容为空才关闭。③创建后调用了 `edit(id)`，新节点又开一层编辑器（即「输入框展开、无光标、不可拖」状态一）；表单里已经输入过内容，改为 `edit(null)`，创建完直接是可拖拽的成品节点，并把节点编辑器聚焦改成 `useLayoutEffect`。另外触屏连接吸附半径 24→12，减少贴近节点时的误连 | `app/ideas/[id]/canvas.tsx` |
| 12 | 「生成文档的勾选添加生成内容（项目书、建议、介绍书…）」 | 「生成文档」区新增「生成类型」四个勾选：立项书（charter）、需求文档（prd）、立项建议（suggestion）、介绍书（intro），默认全选，全不选时按钮禁用。请求带 `kinds`；后端校验非空且限定四种、去重，提示词只要求返回所选类型，`normalize` 只校验/落库所选类型；未传 `kinds` 时仍生成四份（兼容旧流程与立项弹窗）。介绍书未勾选时不再触发覆盖重试 | `app/ideas/[id]/canvas.tsx`、`lib/ai-actions.ts`、`app/ideas/ideas-ai.css` |

## 二、验证

| 命令 | 退出码 | 说明 |
| --- | ---: | --- |
| `npm run typecheck` | 0 | 主会话与子 agent 各自独立执行 |
| `npm run verify:ideas` | 0 | 隔离迁移的临时 SQLite，未访问 `data/rongshi.db` |
| `npm run verify:ai-actions` | 0 | 本地 mock 上游；含 501 节点文档拒绝、上限 8/10、单段介绍书与缺项重试 |
| `npx tsx scripts/ideas-repro/revision-ui.ts` | 0 | 真实 Chromium + 临时库 + mock：10 组断言全 PASS，含 390/360 窄屏无横向溢出、文档生成/版本 1→2、手柄拖拽连线与重连 |
| `npx tsx scripts/ideas-repro/parent-style-check.ts` | 0 | 新增：显式字色优先、六种形状渲染差异、校验接受六种/拒绝其他 |
| `npm run build` | 0 | 生产构建通过（`.next` 先移到 `D:\Ts home\tmp`，未改动应用资源；含 `/icon.svg` 与 `/ideas/[id]`） |
| `npx tsx scripts/ideas-repro/manual-check-connection.ts` | 0 | 新增：桌面与触屏两种模式下，拖手柄到空白 → 表单出现且焦点已在内容框 → 只按 Enter 创建成功；新节点无编辑器（不在状态一/二）、有正文、可直接拖拽（位移 ~52,35 / 48,36） |
| 来源校验（隔离实例 :3113） | — | LAN Origin 200 `{"ok":true}`、localhost 200；`http://evil.test` 与 `null` 均 403 |
| `npx tsx scripts/ideas-repro/parent-document-kinds.ts` | 0 | 新增：只勾介绍书只写 1 份；charter+suggestion 去重写 2 份；不传 kinds 仍写 4 份；非法/空 kinds 拒绕且零写入 |
| `npx tsx scripts/ideas-repro/manual-check-doc-kinds.ts` | 0 | 新增（浏览器）：默认四项全选；取消介绍书后请求 `kinds=[charter,prd,suggestion]` 且仍带 nodeIds；全不选时按钮禁用 |

补充（子 agent 在临时库上的 mock 用例）：无效勾选不请求上游；501 节点全图仍拒绝生成且零文档写入，仅勾两项可生成；展开请求包含父子、同级与关联边，发散未指定目标时回退根节点。

## 三、待确认 / 限制

- 「节点只能拓展宽度」为待确认项，本轮未改动外观行为；若要「手动高度/自由缩放」，请确认后单列。
- 六种形状是本轮的具体选择，若还需要更多（如菱形、圆形图标），可以再加。
- 触屏手柄的可用性只做了 CSS/声明式收敛与桌面回归，**真机手指手势未自动化**。
- 介绍书结构拒收是确定性规则（标题/列表计数），真实模型的散文质量仍取决于模型本身，mock 只能验证契约与覆盖。
- 迁移 `0017_ideas_node_style.sql` 已在开发库之外验证；生产库如需应用请先备份。
