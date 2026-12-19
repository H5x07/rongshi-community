# 缺陷复现+修复：拖动节点后画布变空白

对象仓库：`D:\my work\代码\rongshi-community`
模块：`app/ideas/[id]/canvas.tsx`

## 已知条件（用户实测补充）
- 现象：操作过程中画布所有节点消失变空白，重新进入后恢复（= 数据没丢，前端渲染/视口问题）。
- **用户明确：出问题前最后一个操作是「拖动节点」。**

上一轮已修的是「整理布局后节点落到视口外」那条路径，已有 `recover()` 兜底 + 数值有限性校验。**本轮目标就是拖拽路径**，不要重复修布局那条。

## 我的初步怀疑（优先验证，别被限制）

`canvas.tsx` 的 `onNodesChange` 里，拖拽时走的是这条**绕过 `publish()` 的分支**：

```tsx
const positions = changes.getByType("position");
if (positions.length) { const next = {...}; if (dragStart.current) { current.current = next; setGraph(next); } else publish(next); }
```

可疑点：
1. **`dragStart.current` 只在 `onNodeDragStop` 清空**。如果 stop 没触发（指针在画布外松开、拖拽中节点组件被重渲染替换、拖拽中触发了保存/recover 导致重挂载），`dragStart.current` 会一直非空 → 之后所有 position change 都走直接赋值分支，不进撤销栈、不 bump `rev`、不触发自动保存，状态机与设计不一致。
2. 受控模式下**每次 pointermove 都 `setGraph(next)`**，而 `nodes` 是每次 render 用 `graph.nodes.map()` 重建的新数组。React Flow 内部 store 与外部受控数组高频互相覆盖，可能出现节点被 React Flow 内部判定为移除/尺寸丢失。重点查 `dimensions` 类型的 change 被我们**忽略**了（我们只处理 select 和 position）会不会导致 measured 信息丢失。
3. 拖拽与 `blur` 的竞争：双击进入编辑 → 直接拖该节点 → textarea blur 触发 `context.body()` → `publish()` 用的 `current.current` 正在被拖拽分支改写。两条写入路径交错。

## 要求（顺序不能反）

### 第一步：写出能复现的失败脚本（真实 Chromium）
- 沿用已有基建：`scripts/ideas-repro/blank-canvas-repro.cjs` 的结构、全局 Playwright（`process.env.APPDATA + '/npm/node_modules/playwright'`）、临时数据库 + `UI_PREVIEW_USER_ID=1` + `npm run dev -- --port 3107`。
- 新增一个**专门测拖拽**的脚本 `scripts/ideas-repro/blank-canvas-drag.cjs`。
- 必须覆盖这些组合，直到复现：
  a) 普通拖拽单节点（含长距离拖、快速甩动）；
  b) 拖拽时缩放不为 1（先滚轮缩小再拖）；
  c) 双击节点进入编辑后**不提交**直接拖该节点；
  d) 拖拽中松开指针落在画布外（移到 `.react-flow` 容器外再 mouseup）；
  e) 拖拽结束后立刻点「保存 / 重试」，再拖下一个；
  f) 拖拽后立刻 Ctrl+Z，再拖；
  g) 多选后拖动整组（`selectionOnDrag`）；
  h) 折叠某分支后拖动其子节点；
  i) 拖拽过程中切换右栏（布局宽度变化触发 ResizeObserver → recover）。
- 每步都采集：`graph.nodes.length`、`.react-flow__node` 数量、可见节点数、全部节点 position（查 NaN/Infinity）、`dragStart` 是否残留（可临时挂到 DOM `data-*`）、viewport transform、控制台错误。
- 判据：`graph.nodes.length > 0` 但可见节点数为 0，或 position 出现非有限值，或 DOM 节点数掉到 0。
- **脚本必须能证明「修复前失败、修复后通过」。先存一份失败证据到 `scripts/ideas-repro/drag-before.json`。**
- 如果穷尽上述组合仍复现不出来，**如实报告**并列出跑过的组合与每步状态快照，不要伪造通过。

### 第二步：定位
- 临时加调试输出（DOM `data-*` 或 `console.warn`），确认是哪一类：
  a) `graph` 被置空 / 节点被标记 `hidden`；
  b) 节点 position 变 NaN 或极大值；
  c) React Flow 内部 store 丢节点（受控数组与内部状态不一致，`dimensions` 未处理）；
  d) viewport 失效（上一轮 recover 已兜底，若仍出现说明 recover 没覆盖这条路径）。
- 根因写一句话 + 文件:行号 + 证据。

### 第三步：修
硬约束：
- 只改 `app/ideas/**`（必要时 `app/notebook.css` 追加）。
- **必须从根上修**，至少做到：
  - 拖拽路径不再绕过 `publish()` 的约束，或明确说明为什么必须绕过且补齐等价的校验与版本管理；
  - `dragStart` 在所有可能中断的出口都清空（`pointerup` / `pointercancel` / `blur` / 组件卸载 / `window` 级兜底），不能只靠 `onNodeDragStop`；
  - 处理 `dimensions` 类型的 change，或改用 React Flow 官方受控写法（见下）；
  - 拖拽结束前后节点数量不得超过开始时的数量，任何写入前校验 `nodes.length` 不许变少。
- 如果判断受控数组方案本身是隐患，允许改成 React Flow 官方推荐的 `useNodesState` / `useEdgesState` 本地态 + `publish` 只负责持久化与撤销栈。**这条路要单独说明收益与风险，并确保不破坏已通过的 16 项 `verify-ideas` 断言和草稿恢复功能。**

### 第四步：回归
- 专门拖拽脚本原样通过。
- 上一轮的 `scripts/ideas-repro/blank-canvas-repro.cjs` 仍然通过（不许回归）。
- 连续 30 轮「拖拽 + 保存」后节点数始终 = `GET /ideas/<id>/data` 返回的节点数。

## 必须自检并贴真实输出
```
npm run typecheck
npx tsx scripts/verify-ideas.ts
npm run verify:personal-todos
npm run build
```

## 报告格式
1. 复现：操作序列 + 「修复前」失败原始输出。
2. 根因：一句话 + 文件:行号 + 证据。
3. 修法：改了什么，为什么能防住整类问题（不要只说"加了兜底"）。
4. 回归：修复后原始输出 + 上一轮脚本仍通过的证据。
5. 四项自检真实输出。
6. 做不到的地方说清原因。

## 环境纪律（上一轮踩过）
- **测试脚本一律放 `scripts/ideas-repro/`，禁止放进 `app/` 目录**（Next 的 app 目录不该有测试脚本，上一轮你放错了，我手动搬的）。
- 报告放 `docs/`，不要放 `app/`。
- dev server 与 build 不要同时跑（`SQLITE_BUSY`）。
- 不 `git commit`，不新增项目依赖。
- 测完关 dev server 与浏览器、删临时库。
