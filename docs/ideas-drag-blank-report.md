# 拖拽后空白画布：复现、定位与修复报告

## 状态与证据边界

本轮按先失败脚本、再定位、再修复、再回归执行。真实 Chromium 使用全局 Playwright，独立临时迁移库，`UI_PREVIEW_USER_ID=1`，`npm run dev -- --port 3107`。未安装依赖、未提交 Git。生产修复仅改 `app/ideas/[id]/canvas.tsx`；测试均在 `scripts/ideas-repro/`。

2026-11-22 服务重启后继续收尾，没有重复已完成测试。三份 JSON 仍在；原先的 `.log` 文件不在当前目录。下面命令输出摘录来自本次会话重启前实际执行结果，不是重建或重新运行所得。工作区重启后已有后续功能修改，不能将早先通过结果宣称为当前全部新增功能的重新验收。本报告行号同时注明修复当时和重启后位置。没有覆盖、回滚他人的后续修改。

## 1. 复现：修复前失败

脚本：`scripts/ideas-repro/blank-canvas-drag.cjs`。在任何生产修复前写入并运行；完成全部组合后得到 `drag-before.json`，退出码 1。随后同一脚本原样用于修复后验证（输出路径由环境变量指定）。

原始输出关键行：

```text
FAIL f undo then drag / next drag: graph=1 DOM=1 visible=0 dragStart=false translate(344px, 333.5px) scale(1)
FAIL h collapsed branch child / visible child drag: graph=3 DOM=2 visible=0 dragStart=false translate(45px, 218.497px) scale(1.04872)
{"result":"FAIL","failures":[{"scenario":"f undo then drag","step":"next drag","reason":"blank canvas"},{"scenario":"h collapsed branch child","step":"visible child drag","reason":"blank canvas"}],"errors":[]}
```

稳定证据一：新建单节点 → 拖拽 → Ctrl+Z → 再拖拽。节点位置 `(-73,37)`，DOM 矩形 `x=543,y=645.046875,width=220,height=92.578125`，仍在视口中，但 computed `visibility=hidden`；Flow `hidden=false`，`measured` 缺失。图与 DOM 都是 1，可见数为 0，transform 没变，无控制台错误。

证据二：创建三级分支 → fitView → 折叠根分支（第一层子节点按现有语义保留）→ 拖动可见子节点。graph=3、DOM=2，拖后两个 DOM 均为 `visibility:hidden`；根节点与子节点的 Flow `hidden=false`，孙节点按折叠语义 `hidden=true`，不是所有业务节点被错误折叠。坐标全部有限，transform 不变。

### 全组合快照汇总

完整逐步坐标、DOM 矩形/visibility、Flow 节点/测量/hidden、viewport、dragStart、错误见三份 JSON；下表为完成操作后的 `graph/DOM/visible`。

| 组合 | 修复前 | 修复后 |
| --- | --- | --- |
| a 普通、长距离、快速甩动 | 1/1/1 | 1/1/1 |
| b 滚轮缩小（zoom=0.435275）后拖 | 1/1/1 | 1/1/1 |
| c 双击编辑、不提交直接拖 | 2/2/2，见限制 | 1/1/1 |
| d 容器外松开 | 按住时 1/1/0，松开 1/1/1 | 松开后非空 |
| e 拖后保存再拖 | 1/1/1 | 1/1/1 |
| f 拖后 Ctrl+Z 再拖 | 1/1/0，FAIL | 1/1/1 |
| g 矩形多选后拖组 | 2/2/2 | 2/2/2 |
| h 折叠分支后拖可见子节点 | 3/2/0，FAIL | 3/2/2 |
| i 按住鼠标时键盘切换右栏 | 松开 1/1/1 | 松开 1/1/1 |
| window blur 中断 | mouseup 前 dragStart=true | mouseup 前 dragStart=false |
| 连续 30 次拖拽保存 | 每轮 graph=GET=1 | 每轮 graph=GET=1 |

可见数判定包含 computed visibility，避免把仍占据屏幕矩形的隐藏节点误算为可见。用户主动拖出容器且仍按住期间的暂时离屏只记录，不冒充松开后空白缺陷。

## 2. 根因

**受控 nodes 每次重建却忽略 dimensions change、不带回 measured，使 React Flow 重新接收节点时丢失测量尺寸，NodeWrapper 将仍存在且在视口内的节点设为 visibility:hidden。**

原 `app/ideas/[id]/canvas.tsx:175,237-244`；修复时 `:220,284-300`；重启后对应 `:551,619-635`（文件已扩展）。已安装依赖源码 `node_modules/@xyflow/system/src/utils/store.ts:201-203` 从 `userNode.measured` 复制尺寸，`node_modules/@xyflow/react/src/components/NodeWrapper/index.tsx:61,203` 根据 hasDimensions 决定 visibility。

归类：不是 graph 清空、不是非有限/超大坐标、不是 viewport 失效，也不是内部 store 节点数量变 0；是内部测量元数据与外部受控数组不一致。已有 recover 只校验几何相交，无法恢复一个几何上相交却因缺少测量被隐藏的节点。

`dragStart` 仅依赖 stop 清理是另外确认的状态机缺口：显式发送 window blur 时仍为 true，但不能据此把它冒称为以上两个自然空白的唯一根因。

## 3. 修法

- 保留受控架构，不迁移 useNodesState/useEdgesState；新增仅用于视图的 measurements，接收有限且正数的 dimensions，按 id 带回 nodes.measured，不进入业务图、数据库或撤销快照。解决测量被外部受控 props 覆盖的问题，不靠强行显示 CSS 或反复 fitView。
- 所有 position 写入统一 `publish(next)`，不再直接 current/setGraph。共用数值校验、rev、草稿与自动保存逻辑。拖拽第一次真实变化只记录一次起始图到撤销栈；后续 move 更新版本但不重复压栈。
- 活跃拖拽写入前校验节点数量与 id 集合，必须与拖前及当前一致；既不许减少，也不许增加。显式新增、删除、历史操作、草稿恢复先结束拖拽事务，再走它们自己的合法结构变更。
- finishDrag 统一清理；覆盖 node/group stop、window pointerup/mouseup、pointercancel、blur、visibilitychange、beforeunload、组件卸载、保存入口及历史/结构操作。mouseup 兜底延迟至当前事件处理结束，避免早于 React Flow 最终坐标。
- 拖拽结束 bump dragEpoch，保障最后一帧坐标没变时也能执行已有可见性检查；没有重新改布局算法或订阅 viewport 强制拉回用户平移。
- 自动保存等待活跃手势结束，避免长按拖动被定时保存切成多个撤销事务；每个真实 move 仍立即记录本地草稿。手动保存会明确结束当前事务。

重启后代码位置：finishDrag `:157`；publish 与节点集合保护 `:202-218`；flush `:224-226`；window 中断监听 `:291-309`；measured 回传 `:551`；dimensions/拖拽回调 `:619-635`。

收益：保留既有持久化、id 映射和草稿版本语义，改动小于切换整套本地节点状态。代价：频繁 move 现在走版本与草稿更新；大型图的性能没有做基准测试。

## 4. 回归结果

### 原样专门拖拽脚本

```text
node scripts/ideas-repro/blank-canvas-drag.cjs
Exit code: 0
```

`drag-after.json` 原始结果字段：

```json
{"result":"PASS","failures":[],"errors":[]}
```

同一 f 路径：graph=DOM=visible=1，位置仍为 `(-73,37)`，transform 仍为 `translate(344px, 333.5px) scale(1)`，但 measured 为 `{width:220,height:93}`、visibility=visible。h 路径 graph=3、DOM=visible=2，根和子节点尺寸保留，未改变折叠语义。

### 上一轮脚本

通过 `IDEAS_REPRO_PREVIOUS=1` 在同一隔离服务中原样执行 `scripts/ideas-repro/blank-canvas-repro.cjs`。外层运行退出码 0（旧脚本非零会使外层抛错）。重启前输出含：

```text
PASS round 1: rendered = GET nodes = 2
PASS round 20: rendered = GET nodes = 21
```

原始 `drag-previous.log` 重启后缺失；没有伪造替代日志。上面通过结论来自重启前实际工具调用结果，当前仅有同一会话记录，不能提供该日志文件。

### 补充断言

`scripts/ideas-repro/blank-canvas-drag-extra.cjs` 最终运行退出码 0，`drag-extra.json` result=PASS、errors=[]、143 个状态快照。最终真实输出节选：

```text
PASS immediate save then drag a different node: graph = GET = 3; positions/content match
PASS pointercancel clears gesture before mouseup; node count = 3
PASS blur clears gesture before mouseup; node count = 3
PASS multi-node round 1: before = held = released = GET = 3; saved positions/content match
PASS multi-node round 30: before = held = released = GET = 3; saved positions/content match
PASS offline drag draft survives reload and UI recovery, including all coordinates; GET = 3
```

1 至 30 轮均执行相同数量/坐标断言，不只比较最终次数。补充脚本还确认真实节点坐标发生变化，避免把未实际拖动误算通过。

## 5. 四项自检真实输出

以下均在重启前实际执行，退出码均 0；build 在 dev server 已结束后用另一个独立临时库执行。后续工作区变化没有重跑，遵守本次继续请求。

### npm run typecheck

```text
> rongshi-community@0.1.0 typecheck
> tsc --noEmit
```

### npx tsx scripts/verify-ideas.ts

```text
PASS H1 metadata/promote omit version and leave graph version unchanged; stale client HTTP 409 preserves B's node
PASS H2 409 draft round-trip restores text/graph and original baseVersion; retry 409 retains local draft
PASS M4 team admin graph/metadata/promote allowed; member writes denied; admin private read/write HTTP 404
PASS M2 shared limits block additions; server rejects growth; legacy 501-node/2001-edge graph permits text edits and deletion
PASS create idea + root; private reads hidden; non-owner writes rejected
PASS add 8 nodes + 3 edges; refresh preserves text, coordinates, endpoints and lastTouchedAt
PASS stale graph version returns 409; another tab's saved nodes remain intact
PASS self-loop, foreign row injection and tree cycle rejected; transaction leaves graph unchanged
PASS diff-upsert, removed rows, collapsed state, raw-text preservation and repeated saves
PASS team read-only; fermentation note and query
PASS promote: draft/member project, owner membership, history, BFS stages (0/current), backlink, idempotency and existing project helpers
PASS missing AI_CONFIG_SECRET: save endpoint returns HTTP 503; no credential stored
PASS AES-256-GCM round-trip, random IV, authentication tag tampering and wrong master secret
PASS M1 test action: missing secret 503, user isolation, ping/max_tokens=1, timeout signal, HTTP mappings, persisted results and no key echo (mock upstream)
PASS credentials CRUD, blank-key preservation, per-user isolation, single default, deletion fallback and ciphertext-free HTTP JSON
PASS private graph HTTP 404 and cross-origin mutation HTTP 403
ideas verification passed (isolated migrated SQLite; no LLM requests)
```

### npm run verify:personal-todos

```text
> rongshi-community@0.1.0 verify:personal-todos
> tsx scripts/verify-personal-todos.ts

personal todo verification passed: ownership, title validation, completion/reopen, delete
```

### npm run build

真实输出节选（省略路由表及 PowerShell 转码异常的装饰字符行）：

```text
> rongshi-community@0.1.0 build
> next build

   - Environments: .env.local

   Creating an optimized production build ...
   Linting and checking validity of types ...
   Collecting page data ...
   Generating static pages (0/22) ...
   Generating static pages (5/22)
   Generating static pages (10/22)
   Generating static pages (16/22)
   Finalizing page optimization ...
   Collecting build traces ...
```

工具当时返回退出码 0；完整输出当时包含 Compiled successfully in 3.7s、Generating static pages (22/22)，框线/勾号被 PowerShell 转码。未把缺失日志重建成所谓原始文件。

## 6. 限制与环境清理

- 自然复现 f/h 有调度因素：不是每次运行的每条路径都失败；最终修复前证据同时捕获二者。没有通过注入非法坐标或手动改图制造失败。
- c 修复前出现编辑 DOM 更换后的额外节点（graph 从 1 到 2），所以该步不能宣称覆盖了纯粹的同一节点拖动；修复后同一序列为 1 节点且坐标实际改变。e 的不同节点保存后再拖由补充三节点脚本覆盖。
- window blur/pointercancel 中断通过显式 DOM 事件发送覆盖，鼠标移动/按下/松开是真实 Playwright 输入；不是物理操作系统失焦事件，也没有穷尽操作系统指针丢失场景。
- 多选矩形使用 Shift 启用选择，因为安装版本默认左键 panOnDrag 优先于 selectionOnDrag。右栏切换使用键盘激活，保留鼠标按住状态。
- 早期测试脚本曾因组选择缺失、折叠按钮离屏而中断，之后修正测试动作；没有把这些算成产品空白缺陷。Windows 清理曾 EPERM；逐个删除本轮明确创建的临时目录，并增加补充脚本清理等待/PowerShell fallback，最终补充运行退出码 0。
- 一次补充三节点循环遇到 dev 编译约 30 秒导致保存等待超时；扩大补充脚本等待后完成全部 30 轮。没有为此修改产品保存接口。
- 本轮 dev 进程树与 Chromium 均在 finally 中关闭；临时数据库及 WAL/SHM 已删除。重启后检查没有本轮匹配的 node dev 进程或 ideas-drag-* 临时目录。未关闭无关用户进程。
- 没有重新验收重启期间增加的其他功能，也没有宣称本修复解释所有未来空白问题。

### 重新执行（需要时由用户发起）

```powershell
$env:DRAG_EVIDENCE='scripts/ideas-repro/drag-after.json'
$env:IDEAS_REPRO_PREVIOUS='1'
node scripts/ideas-repro/blank-canvas-drag.cjs
node scripts/ideas-repro/blank-canvas-drag-extra.cjs
```

两脚本自行建立/清理隔离库及 :3107 服务；运行前确保端口空闲，不要与 build 并行。不要覆盖 `drag-before.json`。
