# 空白画布修复报告

## 1. 复现（先失败，后修改修复逻辑）

环境：Windows，真实 Playwright Chromium，Next dev :3107，UI_PREVIEW_USER_ID=1，独立迁移的临时 SQLite。实际安装的是 @xyflow/react 13.0.2（不是附件所述 v12）。没有安装依赖、修改保存接口或提交 Git。

脚本：`node app/ideas/blank-canvas-repro.cjs`。每次通过 UI 新建独立想法。

操作：20 轮「加节点 → 双击编辑 → Enter → 拖拽 → 撤销 → 切换右栏 → resize → 整理布局 → 保存并与 GET 比较节点数」；然后按住 Space 向左拖动画布 8 次，在远处双击空白加节点、编辑并 Enter，点击「整理布局」。主动平移时允许无节点；失败断言在远处节点已经出现之后的布局操作上。

最初 20 轮没有复现，未据此猜改。补测远处节点布局后复现。移除临时 data-debug 后，用浏览器测试侧读取 React Fiber 的 graph state，重新取得以下失败。该版本脚本随后**原样**用于修复后验证。完整修复前输出中的 JSON 保存在 `app/ideas/blank-canvas-before.json`。

原始输出关键段：

```text
PASS round 1: rendered = GET nodes = 2
PASS round 20: rendered = GET nodes = 21
```

```json
{
  "result": "FAIL blank canvas",
  "before": {
    "graph": 22,
    "hidden": [],
    "transform": "translate(-6390px, 290.547px) scale(1)",
    "rendered": 22,
    "visible": 1,
    "positions": [
      { "id": "-37", "x": 0, "y": 2850 },
      { "id": "-39", "x": 0, "y": 3000 },
      { "id": "-41", "x": 6734, "y": 29.453125 }
    ]
  },
  "after": {
    "graph": 22,
    "hidden": [],
    "transform": "translate(-6390px, 290.547px) scale(1)",
    "rendered": 22,
    "visible": 0,
    "positions": [
      { "id": "-37", "x": 0, "y": 2850 },
      { "id": "-39", "x": 0, "y": 3000 },
      { "id": "-41", "x": 0, "y": 3150 }
    ]
  },
  "errors": []
}
```

```text
Error: blank canvas reproduced
    at step (D:\my work\代码\rongshi-community\app\ideas\blank-canvas-repro.cjs:35:13)
    at async main (D:\my work\代码\rongshi-community\app\ideas\blank-canvas-repro.cjs:90:5)
Exit code: 1
```

以上 JSON 是完整证据的 before/after/errors 摘录；完整文件还含全部操作序列。

## 2. 根因

**整理布局修改所有节点坐标却不协调旧 viewport，导致图数据和 DOM 完整但全部节点落到视口外；重新进入时 fitView 才恢复。**

位置：原 `app/ideas/[id]/canvas.tsx:181-185`，修复后布局发布位于 `:235`。原代码只 publish dagre 坐标，没有调整 viewport。证据：graph=22、rendered=22 始终不变，节点 -41 从 (6734,29.453125) 移到 (0,3150)，transform 原封不动，可见节点从 1 降为 0，控制台没有错误。

不是 a（graph 清空/全部 hidden）、b（NaN transform）、c（非有限坐标），也未发现 d（内部节点丢失）。属于附件第三项复现判据：所有节点屏幕坐标在画布外。此前临时调试属性也观察到 graph/Flow 节点均为 62。没有证据证明 id 映射或 getZoom 非有限是本次根因。

## 3. 修法

仅修改 `app/ideas/**`：

- `canvas.tsx:178-221`：图状态变化或画布尺寸变化后，检查是否仍有非 hidden 节点与 viewport 相交。如果全在外面（或 viewport 非有限/zoom 越界），使用有限边界重算中心和 zoom。最小 zoom 下若相隔太远仍无法显示任何节点，聚焦一个真实节点。
- 不订阅 viewport 变化；用户主动平移不会被强制拉回。拖拽过程中不自动纠正；正常仍有可见节点时保留视角。覆盖布局、撤销/重做、折叠和尺寸变化导致的整体离屏，而非只在布局按钮上加一次 fitView。
- `canvas.tsx:35-40,70-72,145-155,175,235,242`：新增有限坐标检查；publish 和推导 nodes 安全回退；非法拖拽位置跳过；dagre 缺失/非有限坐标保留原位置；所有 setCenter 入参检查，zoom clamp 至 [0.1,1.5]，非法 zoom 回退 1。
- 未修改服务端保存逻辑和 id 映射。临时 data-debug 已删除，无生产调试日志。测试在浏览器侧读取 React Fiber，仅适用于 dev。

## 4. 回归真实输出

原样运行 `node app/ideas/blank-canvas-repro.cjs`，退出码 0：

```text
PASS round 1: rendered = GET nodes = 2
PASS round 2: rendered = GET nodes = 3
PASS round 3: rendered = GET nodes = 4
PASS round 4: rendered = GET nodes = 5
PASS round 5: rendered = GET nodes = 6
PASS round 6: rendered = GET nodes = 7
PASS round 7: rendered = GET nodes = 8
PASS round 8: rendered = GET nodes = 9
PASS round 9: rendered = GET nodes = 10
PASS round 10: rendered = GET nodes = 11
PASS round 11: rendered = GET nodes = 12
PASS round 12: rendered = GET nodes = 13
PASS round 13: rendered = GET nodes = 14
PASS round 14: rendered = GET nodes = 15
PASS round 15: rendered = GET nodes = 16
PASS round 16: rendered = GET nodes = 17
PASS round 17: rendered = GET nodes = 18
PASS round 18: rendered = GET nodes = 19
PASS round 19: rendered = GET nodes = 20
PASS round 20: rendered = GET nodes = 21
```

末行 JSON 的 state/result/errors 原始字段摘录（省略与修复前相同的 steps 列表）：

```json
{"result":"PASS all operations remain visible","state":{"graph":22,"hidden":[],"transform":"translate(435.626px, 108.571px) scale(0.167033)","rendered":22,"visible":22,"positions":[{"id":"-37","x":0,"y":2850},{"id":"-39","x":0,"y":3000},{"id":"-41","x":0,"y":3150}]},"errors":[]}
```

额外 `node app/ideas/blank-canvas-extra.cjs`，退出码 0（默认启用动画）：

```text
PASS depth-3 tree collapse/expand: rendered 4 -> 2 -> 4
PASS real handle drag connects root to leaf: GET edges = 4
PASS rapid adds with animated setCenter: rendered = GET nodes = 13; console errors = []
```

节点数与 GET 的比较在每轮保存完成后执行；输入/拖拽尚未自动保存的瞬间不应与服务器节点数强求相等。折叠时 DOM 数量按设计减少，额外脚本单独验证。

## 5. 四项自检真实输出（均退出码 0）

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

dev server 已停止；构建使用同一临时数据库。

```text
> rongshi-community@0.1.0 build
> next build

   ▲ Next.js 15.5.28
   - Environments: .env.local

   Creating an optimized production build ...
 ✓ Compiled successfully in 4.3s
   Linting and checking validity of types ...
   Collecting page data ...
   Generating static pages (0/22) ...
   Generating static pages (5/22)
   Generating static pages (10/22)
   Generating static pages (16/22)
 ✓ Generating static pages (22/22)
   Finalizing page optimization ...
   Collecting build traces ...

Route (app)                                 Size  First Load JS
┌ ƒ /                                      168 B         114 kB
├ ○ /_not-found                            998 B         104 kB
├ ƒ /admin                                 857 B         103 kB
├ ƒ /api/auth/login                        137 B         103 kB
├ ƒ /api/auth/logout                       137 B         103 kB
├ ƒ /api/auth/register                     137 B         103 kB
├ ƒ /community                             176 B         116 kB
├ ƒ /forum                                 192 B         116 kB
├ ƒ /forum/[id]                            187 B         116 kB
├ ○ /icon.svg                                0 B            0 B
├ ƒ /ideas                                 166 B         106 kB
├ ƒ /ideas/[id]                           119 kB         225 kB
├ ƒ /ideas/[id]/data                       137 B         103 kB
├ ƒ /ideas/ferment                         166 B         106 kB
├ ƒ /ideas/new                             852 B         103 kB
├ ƒ /login                               1.31 kB         107 kB
├ ƒ /notifications                         982 B         107 kB
├ ƒ /projects                              188 B         114 kB
├ ƒ /projects/[id]                          3 kB         121 kB
├ ƒ /projects/[id]/workflow              4.71 kB         123 kB
├ ƒ /projects/new                        8.24 kB         114 kB
├ ƒ /projects/past                         188 B         114 kB
├ ƒ /register                            1.31 kB         107 kB
├ ƒ /settings/ai                         1.98 kB         115 kB
└ ƒ /settings/ai/data                      137 B         103 kB
+ First Load JS shared by all             103 kB
  ├ chunks/255-51cc180f6c33fa39.js       46.3 kB
  ├ chunks/4bd1b696-409494caf8c83275.js  54.2 kB
  └ other shared chunks (total)          2.06 kB

○  (Static)   prerendered as static content
ƒ  (Dynamic)  server-rendered on demand
```

## 6. 限制、清理与重新运行

- 已复现并修复一种确定的、符合附件判据的空白。无法证明未知的用户原操作必定是同一触发路径；没有伪造 NaN 或 id 映射根因，也未通过注入非法值冒充自然复现。
- 探索时重复使用累积到 81 个节点的旧想法，有一次远处双击后的文本框等待超时，不计为复现或通过。最终脚本改为每次 UI 新建想法，消除累积数据干扰，然后先重新取得失败，再改修复代码。
- dev server 进程树与浏览器均已关闭，进程检查无相关残留；已删除临时库及其 WAL/SHM。现有用户改动未回滚。
- 重新运行（PowerShell；先选一个不存在的临时库路径）：

```powershell
$env:DATABASE_URL="$env:LOCALAPPDATA\Temp\opencode\canvas-repro-new.db"
$env:UI_PREVIEW_USER_ID='1'
npx tsx app/ideas/blank-canvas-fixture.ts
npm run dev -- --port 3107
# 在另一终端：
node app/ideas/blank-canvas-repro.cjs
node app/ideas/blank-canvas-extra.cjs
# 测完停止 server 并删除该临时库及其 WAL/SHM。
```
