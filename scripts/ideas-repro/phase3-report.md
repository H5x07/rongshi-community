# Phase 3 首期优化报告

## 1. 动手前现状盘点

已先读取 `docs/ideas-backlog-20261119.md`（尤其第十节）与 `docs/ideas-module-spec.md`，并在修改业务代码前向用户输出六问：

1. 连线由 `connect(connection, previous?)` 处理，分别接 `onConnect` / `onReconnect`；关系词有入口但需再点按钮，原长度 100，Escape 会失焦保存。
2. 四个 Handle id 为 top/right/bottom/left，全部 source，Loose 连接；原 8×8px，默认透明度 .35，hover/选中 1。
3. 工具栏直接 dagre 写图；右栏 `runAi("layout")` 走布局预览。均无 scope。
4. 助手区四按钮：建议连线、AI 整理布局、展开节点、发散想法；另有评估可行性与生成文档。
5. `Suggestion = EdgeSuggestion | NodeSuggestion | ReviewSuggestion`；节点建议含 id/runId/kind/body/parent/reason/label?；Ghost 增加 x/y；LayoutPreview 为 runId/positions。现有逐条、关系评审、ghost、批量和撤销均保留。
6. root 已有主题标签和 2px 描边，但无独立形状标记。

## 2. 实现定位

| 范围 | 实现 |
| --- | --- |
| P0-1 | `app/ideas/[id]/canvas.tsx:41` root ◆；`:63` tree 实线、link 虚线且较弱；`:294` 按测量尺寸布局，root 优先插入，全图居中，分支锚定且不修改分支外坐标；`app/ideas/ideas-ai.css:53` 双线主题描边。 |
| P0-2 | `app/ideas/[id]/canvas.tsx:429` 节点+边单次 publish；`:561` 空白释放判定、触摸坐标、上限提示、Escape 中断；`:576` 释放位置编辑预览，取消不写图，确认后继续编辑节点。沿用草稿、全图保存与重试。 |
| P0-3 | `app/ideas/[id]/canvas.tsx:46` 集中关系词编辑状态；`:63` 自动聚焦、6 字、Enter 确认、Escape 清空保留边；`:391` 新建连线后立即编辑。CSS 提高标签层级，避免边命中层遮挡。 |
| P0-4 | `app/ideas/ideas-ai.css:50` 28px 热区、8px 视觉点；hover/选中/focus 显示，连接过程中保持；触摸设备常显，避免无 hover 时无法发现。 |
| P0-5 | `app/ideas/[id]/canvas.tsx:473` 选中节点一跳集合；其余真实节点/边与边标签降透明度，聚焦开关默认关，不改变 graph/hidden 或 AI 请求。 |
| P1-1 | `app/ideas/[id]/canvas.tsx:313` 发散不发送选中 nodeId，仍读全图；`:614` 助手仅发散/完善两个主按钮。 |
| P1-2 | `app/ideas/[id]/canvas.tsx:313` 完善校验建议 parent 为触发节点；`app/ideas/suggestions.ts:40` 前端短节点 gate；卡片补来源文字；`:367` 同次 AI 连续接受累计撤销快照及普通撤销事务。 |
| scope | `lib/ai-actions.ts:176` 仅扩展 layout scope 校验和 branch 上下文/返回范围；原六动作及响应契约不变。布局 AI 入口移到工具栏折叠的“布局预览”，保留预览、对比、取消及应用。 |

## 3. 回归脚本与证据

- `phase3-browser.cjs`：真实 Chromium，不注入图数据、不直接调用页面 handler。P0-2 取消/离线重试/原子保存；P0-3 新边自动聚焦、Escape 清词、Enter 保存；P0-4 四边 ±10px 起拖；P0-5 节点/边 DOM 数不变且权重下降；P0-1 主题视区 ±15%、分支外数据不变、灰度线型；两个 AI 模式逐条接受与一次累计撤销。
- `phase3-fixture.ts`：临时迁移数据库。真实模式只读用户 1 的既有默认凭据，解密后重新加密至临时库，不打印 Key、不修改源库。
- `phase3-suggestions.ts`：短节点 gate、父节点有效性、ghost 不写真实图、接受后父级/关系词；改前真实断言 `1 !== 0`，改后 PASS。
- `scripts/verify-ai-actions.ts` 只追加 scope 非法值、缺节点、branch 隔离、all 兼容和不落库断言。
- `phase3-before.json`：保留初始原始输出。P0-4/P0-5 是有效缺功能失败；P0-2/P0-3 是首次编译导航超时，**不能当作功能失败证据**，未伪造补齐。
- `phase3-real-after.json`：真实上游浏览器验收结果；本次发散 8 条、完善 6 条。
- `phase3-after.json`：本地 mock 上游的确定性全套回归。
- `phase3-grayscale.png`：三层树与两条跨枝关系的灰度截图。
- `phase3-checks.txt`：五项自检完整命令、真实输出及退出码。

确定性 Chromium 复跑真实输出（退出码 0，含自动清理）：

```text
PASS 发散: 6 ghosts, unchanged GET before acceptance, per-item persisted, one AI undo restores all
PASS 完善: 4 ghosts, unchanged GET before acceptance, per-item persisted, one AI undo restores all
P0-2 blank drag preview/cancel/atomic save/offline retry PASS
P0-3 existing-node connection auto relation Enter/Escape PASS
P0-4 handle ±10px hit zone PASS
P0-5 focus only changes visual weight PASS
P0-1 root anchor, branch isolation, grayscale tree/link PASS
P1-1/P1-2 suggestions + per-item cumulative undo (MOCK upstream) PASS
```

## 4. 真实上游输出

五项自检均退出码 0；原始完整输出见 `phase3-checks.txt`：

```text
$ npm run typecheck
> tsc --noEmit
EXIT 0
$ npx tsx scripts/verify-ideas.ts
ideas verification passed (isolated migrated SQLite; no LLM requests)
EXIT 0
$ npx tsx scripts/verify-ai-actions.ts
PASS phase3 layout scope all/branch validated; branch context isolated; preview leaves persisted graph unchanged
AI actions verification passed (isolated migrated SQLite; local HTTP mock; no real model requests)
EXIT 0
$ npm run verify:personal-todos
personal todo verification passed: ownership, title validation, completion/reopen, delete
EXIT 0
$ npm run build
✓ Compiled successfully in 6.8s
✓ Generating static pages (22/22)
EXIT 0
```

```text
PASS 发散: 8 ghosts, unchanged GET before acceptance, per-item persisted, one AI undo restores all
PASS 完善: 6 ghosts, unchanged GET before acceptance, per-item persisted, one AI undo restores all
P0-2 PASS
P0-3 PASS
P0-4 PASS
P0-5 PASS
P0-1 PASS
P1-1/P1-2 (REAL upstream) PASS
```

该次所有功能通过，但脚本收尾首次遭遇 Windows 临时目录 EPERM，因此该轮进程退出码为 1；随后已手动清理该临时目录并给脚本增加 Windows 清理兜底，不把它标作“整轮退出码 0”。

## 5. 差异与边界

- 简报“释放立即创建”与“取消不创建”冲突，已在动手前报告，按权威 backlog 采用“释放显示编辑预览、Enter 原子创建”；取消后 GET 不变。
- 保留 AI ghost、逐条接受/忽略、关系评审组件、布局预览与文档能力，没有用直写替代建议层。按首期范围移除右栏旧 connect/layout 触发主按钮，layout 在工具栏保留；关系评审类型和处理逻辑保留。
- 可行性本轮不新增评估能力，移除评估触发入口，保留历史展示及底层后端。
- 触摸设备没有 hover，连接点采用常显例外；真实手机触摸拖线尚未验收，不把桌面 Chromium 鼠标测试等同手机测试。
- 未完整取得 P0-2/P0-3 的有效“改前功能失败”浏览器证据，已保留超时实况；不回退既有代码重新制造失败。
- 未改禁止文件、未新增依赖、未 commit；保留其他会话全部既有工作。
