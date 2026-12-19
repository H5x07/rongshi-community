# 缺陷修复：画布操作过程中所有节点突然消失变空白

对象仓库：`D:\my work\代码\rongshi-community`
模块：`app/ideas/[id]/canvas.tsx`（React Flow v12 画布）

## 现象（用户实测）
正常操作过程中（加节点、拖拽、编辑内容、连线等），**画布突然变成一片空白，所有节点消失**。重新进入该想法（刷新或重新导航）后节点又全部回来。

关键推论：
- 重新进入能恢复 → **服务端数据是好的**，问题纯在前端渲染状态或 viewport 变换。
- 所以不要往「保存逻辑丢数据」方向查，查渲染层。

## 我的两个初步怀疑（优先验证，但不要被它限制）
1. `add()` 里的 `flow.current?.setCenter(x, y, { zoom: Math.min(flow.current.getZoom(), 1), ... })`。若 `getZoom()` 返回 `undefined`/`NaN`，viewport transform 会变成 NaN，整块画布空白，重新进入时 `fitView` 重算 → 恢复。**先打印实际的 transform 值确认。**
2. 临时 id（负数 `-1/-2…`）与保存后真实 id 的映射（`nodeMap`/`edgeMap`）若在某条路径上不同步，`screenToFlowPosition`、dagre 布局的 `layout.node(id)` 都可能产出 `undefined.x` → NaN 坐标 → 节点飞到不可见区或直接不渲染。

## 要求（顺序不能反）

### 第一步：先复现出会失败的验证
在**真实 Chromium**（全局 Playwright，路径 `C:\Users\h5xwa\AppData\Roaming\npm\node_modules`，浏览器已下载到 `%LOCALAPPDATA%\ms-playwright`）里复现这个空白现象，写成一个能稳定复现的脚本。

- 用临时数据库（`%LOCALAPPDATA%\Temp\opencode\` 下），`npm run dev -- --port 3107`，`UI_PREVIEW_USER_ID=1`。
- 暴力尝试各类操作组合直到稳定复现，建议覆盖：加多个节点 → 拖拽 → 双击编辑文字 → Enter 提交 → 连线 → 折叠/展开分支 → 整理布局 → 撤销 → 快速连续操作 → 切换右栏 → 窗口 resize。
- 复现判据（任一即可）：
  - `.react-flow__node` 数量突然变 0 而 `graph` 里还有节点；
  - 或 `.react-flow__viewport` 的 `transform` 里出现 `NaN`；
  - 或所有节点的屏幕坐标落到视口外。
- 复现时必须抓到：**操作序列、触发前后 `graph.nodes.length`、viewport transform 字符串、控制台错误**。
- 这个脚本修好之后必须能证明「修复前失败、修复后通过」。**如果暂时复现不出来，如实报告并列出你试过的组合，不要假装通过。**

### 第二步：定位根因
- 在 `canvas.tsx` 里临时加日志（`console.log` 或 DOM 上的 `data-debug` 属性），确认是下列哪一类：
  a) `graph` state 被置空或节点被全部标记 `hidden`；
  b) viewport transform 变 NaN；
  c) 节点坐标变 NaN/Infinity；
  d) React Flow 内部 store 与传入 `nodes` 不一致。
- **把根因写成一句话**，附代码行号与证据。

### 第三步：修复
硬约束：
- 只改 `app/ideas/**`（必要时 `app/notebook.css` 追加）。
- 修法必须防住这一类问题，而不是只堵住那条操作路径。例如：
  - 任何传给 `setCenter` / `setViewport` / 节点 `position` 的数值都要校验有限性，非有限则跳过而不是写入；
  - `zoom` 必须 clamp 到 `[minZoom, maxZoom]` 并兜底；
  - 推导 `nodes`/`edges` 时对非法坐标做安全兜底；
  - 若根因是 id 映射不同步，就在保存成功后**同步回写 `current.current` 里的 id**，让内存图与服务端 id 始终一致。
- 修完删掉临时调试日志（或改成只在 `NODE_ENV !== 'production'` 下的 `console.warn`，且不得刷屏）。

### 第四步：回归
- 第一步的浏览器脚本必须原样通过。
- 额外补一条断言：连续做 20 轮「加节点/拖拽/编辑/撤销」后，`.react-flow__node` 数量始终等于 `GET /ideas/<id>/data` 返回的节点数。

## 必须自检并贴真实输出
```
npm run typecheck
npx tsx scripts/verify-ideas.ts
npm run verify:personal-todos
npm run build
```

## 报告格式
1. **复现**：操作序列 + 「修复前」失败的原始输出（必须包含空白的判据证据）。
2. **根因**：一句话 + 文件:行号 + 证据。
3. **修法**：改了什么，为什么能防住整类问题。
4. **回归**：修复后的原始输出。
5. 四项自检真实输出。
6. 做不到的地方说清原因。

## 环境注意
- 不要 `git commit`，不要新增项目依赖。
- dev server 和 build 不要同时跑（会 `SQLITE_BUSY`）。
- 测完关掉 dev server 与浏览器，删掉临时库。
