# AI 布局与关系纠偏报告

## 结果与范围

按 `ideas-ai-layout-relations-correction.md` 实施，仅改白名单文件与专属测试证据目录。未安装依赖、提交、迁移 schema、修改生产数据或调用其他 coding agent。全局 typecheck/build/verify 留给父级；没有将专项通过宣称为全局通过。

### 需求映射

- 右栏常显 **AI 整理布局**，默认全图，可选当前分支；未选节点的分支按钮禁用并说明。保留工具栏本地 dagre 整理，右栏明确说明区别。Chromium 捕获了真实 `action=layout, scope=all` POST。
- layout prompt 明示 `rootId/theme` 和围绕主题组织层级关系要求。服务端检查覆盖节点数、唯一 ID、合法 ID、有限坐标，再将所有点统一平移 `原锚点 - AI 锚点`；平移后再次检查有限值。全图以 root 为锚，分支以所选节点为锚。前端沿用 ID 映射，并在全图预览/应用调用真实 viewport 居中。统一平移不改变 AI 相对布局。分支请求/响应仅含分支，应用不改外部节点。
- 保留预览、按住对比、取消、应用、撤销；未应用时不写图。真实浏览器验证主题中心在视区宽高 ±15%、取消 GET 不变、应用后根坐标稳定、撤销恢复、分支外坐标不变。按住对比的键盘路径已执行且 GET 不变，但没有对比截图像素断言。
- 恢复 **展开节点 / 发散想法**，从画布所选节点取得目标上下文；发散也传所选 nodeId，未选时用全图。保留可选类型/关系词选项。
- **完善关系** 显式发送 `relationMode=complete`：可加合法新 link；只对当前空串/纯空白边按原 edgeId 补词。拒绝删除和修改已填写边。
- **判断关系** 显式发送 `relationMode=judge`：只允许现有已填写边 keep/relabel/remove；不新增、不补空白、不改节点。无 mode 的旧请求仍走旧混合契约。
- 服务端以真实图的 `trim(label)` 决定资格，过滤恶意输出；前端建议带 mode，接受前再次检查。complete 旧建议不能覆盖用户后来填写的词；judge 还要求当前词等于生成时 oldLabel。边删除后不重建，过期建议提示跳过。沿用原预览编辑、逐条/批量接受和忽略；删除只有明确接受才执行。
- mode 写入 AI run request，前端建议与原接受审计记录一同保留 mode；未增加数据库字段或新的刷新恢复机制。
- 空结果分别显示“没有待补充关系”/“没有可判断的已填写关系”。
- Phase4 文档生成/历史/立项契约代码未改；独立 Phase4 专项通过。浏览器实际生成并显示项目书、介绍书分组。

## Phase3 回退的准确边界

已撤回：
1. 只有“发散/完善”两个入口的限制及对应模式说明。
2. expand 返回 parent 不等于触发节点就整包拒绝的前端检查。
3. 前端重复的 60 字/Markdown/换行节点内容 gate 与整包拒绝。
4. 发散请求忽略所选目标上下文的问题。

仍沿用：
- 服务端 Phase2d 防文档串场校验（含整包检查）、节点数范围、合法 parent/kind 校验、原短节点输出 prompt。
- 可选类型/关系词、建议正文编辑、ghost 预览、逐条审查及批量选择、AI 撤销。没有宣称回滚这些原能力。
- measured 拖拽、草稿、版本冲突、28px 热区、拖空白创建、聚焦、发酵罐相关代码没有改动。本次未重跑这些完整历史交互套件。

## 测试与证据

证据目录：`scripts/ideas-repro/layout-relations-correction/`。

| 命令 | 最终退出码 | 输出 |
|---|---:|---|
| `npx --no-install tsx scripts/ideas-repro/layout-relations-correction/verify.ts` | 0 | `test-output.txt` |
| `npx --no-install tsx scripts/ideas-repro/phase3-suggestions.ts` | 0 | `suggestions-output.txt` |
| `npx --no-install tsx scripts/ideas-repro/phase4-verify.ts` | 0 | `phase4-output.txt` |

新增专项使用临时迁移 SQLite、`UI_PREVIEW_USER_ID=1`、全局 Playwright 的真实 Chromium、本地 HTTP mock 上游。验证新边、空白边、已填写边交叉输出、重复/self/错误端点/错误 edgeId/空白词/越权删除；前端用户改词及删边后的接受；错误布局拒绝；真实浏览器请求、布局、关系边界、明确接受后删除、展开预览/接受/AI 撤销、发散预览/批量忽略、生成文档分组。截图 `browser.png`，dev 输出 `dev.log`。

首次浏览器尝试服务端及布局通过，随后因测试把动态按钮“接受选中 N”误写成精确“接受选中”而超时（退出 1）；改用现有“全部接受”后重跑成功，最终日志为最后一次完整运行。没有修改产品来迎合测试。

运行前独占探测 3115；仅关闭本次创建的进程和 mock，临时 DB 已清理；最后端口检查未发现监听。未清理 `.next`，未与构建并行。

### 限制

- mock 证明契约与接线，不证明真实模型布局质量。未读取/复制现有凭据，未进行真实付费上游调用；最小真实 layout 未实测。
- 本轮没有运行全局检查或旧完整 `verify-ai-ui.ts`；该旧脚本仍有 Phase3 之前的“建议连线/整理布局”及混合关系假设，不能作为本轮分离契约的通过证据。新专项替代验证本轮用户路径。
- Phase3 browser 仅更新受影响入口名称与 parent 断言说明，未重跑完整套件；原不相关断言保留。
- 尚未覆盖浏览器重载后的建议恢复、真实上游失败重试、各设备尺寸、多用户并发及全部历史拖拽安全交互。既有历史机制未扩展。

## 修改清单与散列证明

产品：`app/ideas/[id]/canvas.tsx`、`app/ideas/suggestions.ts`、`lib/ai-actions.ts`。

旧测试对齐：`scripts/verify-ai-actions.ts`（锚点平移后的预期）、`scripts/ideas-repro/phase3-browser.cjs`、`scripts/ideas-repro/phase3-suggestions.ts`。

新增：本报告及专属证据目录。未修改 CSS、Phase4 文件、schema、lib/ideas.ts、auth、依赖或其他页面。

`baseline.json` 是编辑前 404 个 Git 跟踪及未忽略未跟踪文件的字节数/SHA256 快照，包含原本未提交的实现，不依赖 git diff。忽略的 node_modules/.next/数据不纳入源码基线，也未主动编辑生产数据。`changed-baseline-files.json` 列出基线比较中有变化的文件及最终 SHA256，其余基线文件逐字节散列相同，无删除。`final-hashes.json` 记录交付文件散列（排除它自身），新增文件列表在 `new-files.json`。全部变更均在白名单内。

## 父级独立验收

2026-11-19，父级读取实现和专项浏览器日志，核对 404 个源码基线文件：仅上述 6 个允许文件变化，白名单外变化 0；交付清单散列不匹配 0。

在独立迁移临时库中顺序运行：`verify-ideas`、`verify-ai-actions`、`verify:personal-todos`、生产 `build`，最后 `typecheck`；每项真实退出码均为 0。临时库已清理，3115 无测试服务监听。父级输出位于 `D:\Ts home\tmp\ideas-layout-relations-parent-verification\results.json` 及同目录命令日志。

父级另在 `ideas-backlog-20261119.md` 顶部补充最新需求取代说明，避免后续再次按旧的“只保留两个主按钮”要求误删入口。

浏览器专项由子任务执行，父级核对原始日志与文件散列；父级未重复运行浏览器专项。AI 上游为本地模拟，真实模型的布局质量尚未实测。
