# 想法模块归档状态实施报告

> 下列原始交付记录保留作历史；2026-11-29 续交付已关闭文末混合立项请求问题并补充真实浏览器验收，详见最后一节。

## 改动范围

仅修改简报第 4 节的 8 个文件：

- `lib/db/schema.ts`：ideas.status enum 追加 archived，无迁移。
- `lib/ideas.ts`：归档/恢复状态校验；归档后保存导图、立项返回指定文案的 409；保留 listIdeas 查询形状与既有权限。
- `app/ideas/page.tsx`：已立项后新增已归档分组和标签，保留已放弃折叠区。
- `app/ideas/[id]/canvas.tsx`：permissionReadOnly 派生 readOnly；归档确认、提示、工具栏/侧栏恢复编辑；归档时隐藏草稿恢复及放弃；可见范围仍按权限允许修改。
- `app/ui-refinements.css`：归档状态色与提示条。
- `scripts/verify-ideas.ts`：追加归档来源状态、幂等、409 文案、恢复后保存、HTTP 更新/读取/保存/立项、列表、元数据、团队权限及已立项状态不可改断言。
- `docs/ideas-module-spec.md`：最小同步状态机、enum、分组及锁定/恢复说明。
- `docs/ideas-archive-report.md`：本报告。

没有启动 dev server、修改迁移/依赖/环境配置，未调用其他编码代理。

## 真实验证结果

1. `npx tsc --noEmit`：退出码 0，无输出，0 error。
2. `npm run verify:ideas`：退出码 0，全部 20 条 PASS。

   ```text
   PASS archive: all source states/idempotency, graph/promote HTTP+service 409, transition guards, restore/save, list, metadata and team permissions
   ideas verification passed (isolated migrated SQLite; no LLM requests)
   ```

   使用临时 fixture.db 并自建用户/想法；未改 data/*.db，无真实 LLM 请求。HTTP 断言直接执行路由处理器，不启动服务器。

3. `npm run build`：首次在 120 秒超时，输出 `Compiled successfully in 49s` 后停在类型检查，工具返回 143（SIGTERM）。延长到 600 秒重跑，退出码 0：

   ```text
   ✓ Compiled successfully in 3.7s
   Linting and checking validity of types ...
   ✓ Generating static pages (22/22)
   Finalizing page optimization ...
   Collecting build traces ...
   ```

   构建前检查 node 进程，未发现 Next dev server。

## 范围检查与偏离

已执行 `git diff --stat` 和 `git status --short`。整个工作区的 stat 为 `11 files changed, 487 insertions(+), 17 deletions(-)`，但包含任务开始前就存在的 `.env.example`、projects、drizzle、依赖等修改；多数想法模块文件本来也是未跟踪文件，因此普通 git diff 不展示这些文件的本次增量。

简报要求“整个 diff 仅允许文件、未跟踪文件只有报告与简报”与既有工作区状态冲突，不能在保留用户工作的前提下满足。未清理、还原或暂存这些既有内容；本次编辑工具写入范围仅上列 8 个允许文件。

## 遗留风险

- 按简报保持 data 路由和 AI 逻辑不变：promote 请求若带 documents，会先执行文档生成，再调用 promoteIdea。归档后的项目创建受 409 拦截，但 documents-only 请求不经过 promoteIdea，混合请求也可能先生成文档或返回 AI 配置错误。新增 HTTP 立项测试覆盖 project=true/documents=false；如需所有生成文档入口也拒绝归档，需另行授权修改路由/AI 服务。
- 未启动浏览器或 dev server；画布交互由现有 readOnly 守卫锁定，已通过类型检查、源码派生断言和构建，但无真实浏览器交互验收。

## 2026-11-29 续交付（当前结论）

### 修复与边界

- `lib/ideas.ts` 新增 `assertIdeaPromotable`，使用既有 `owner` / `canEditIdea` 权限规则（本人、团队可见的管理员；无权返回 404），归档返回 409「已归档的想法请先恢复再立项」。
- `app/ideas/[id]/data/route.ts`：参数校验后，仅 `project=true` 在任何文档工作前调用该检查。`promoteIdea` 事务内仍再次调用同一检查，不以预检查替代最终校验。
- `project=false` 文档路径不变；非归档仍按原顺序生成文档再立项，无凭据仍 412，不会提前创建项目。没有扩大 AI 修改范围。
- `scripts/verify-ideas.ts`：新增归档混合请求 409/精确文案/想法及导图不变、无权限 404、非归档混合请求及归档 documents-only 保持无凭据 412；设置仅测试用 secret，fetch 陷阱断言 upstream 调用为 0，finally 恢复环境。
- 新增隔离复现 `scripts/ideas-repro/archive-fixture.ts`、`scripts/ideas-repro/archive-browser.cjs`。未修改 canvas/page UI，未发现需要修复的本地归档交互问题。

### 命令和实测结果

按顺序运行（verify、build、typecheck 不并行）：

1. `npm run verify:ideas`：退出 0，21 条 PASS，最后 `ideas verification passed (isolated migrated SQLite; no LLM requests)`。新增 `PASS archive preflight: mixed archived 409 before credentials/upstream, unauthorized 404, active mixed and archived document-only retain 412`。
2. `npm run build`：退出 0，编译、lint/typecheck、22/22 静态页和 traces 完成。
3. `node scripts/ideas-repro/archive-browser.cjs`：最终退出 0，真实全局 Playwright Chromium，正常用户名/密码登录（不是 preview fixture），无新增依赖。
4. `npm run typecheck`：浏览器结束后退出 0。

浏览器成功环境：临时目录 `C:\Users\h5xwa\AppData\Local\Temp\opencode\archive-smoke-Vbuxlx`，全部迁移应用到其中 fixture.db；服务器仅 `http://127.0.0.1:55191`，Next dev PID 9552。无真实 AI 凭据，浏览器外部 URL 被阻断。截图 `archived.png`、日志 `server.log` 留于该目录。

浏览器 PASS：

- 正常登录 → 新建想法 → 归档弹窗取消，数据库未归档。
- 加节点并编辑正文；刻意挂起 graph 网络请求，在保存进行中确认归档，确认归档尚未发出；释放保存后 graph → archived 顺序成立。
- 归档后 GET 和刷新均保留 2 个节点及新增正文。
- 加节点、整理全图禁用，立项入口消失；归档提示显示。
- 列表「已归档」单独包含该想法，「在写」不包含。
- UI 恢复编辑后可加节点，刷新保持恢复状态及节点；活动想法仍有发酵罐/立项按钮。
- pageerror 为 []。

测试过程中的失败均已修正并重跑：首次 verify 新变量与既有变量重名、随后未设测试 secret 导致既有文档路径返回 503；浏览器初稿用了不符合登录校验的带连字符用户名，另将发酵按钮误写成弹窗标题。改为合法 fixture 用户名及实际按钮定位后通过；初稿生产 start 改用 dev 以保持 HTTP 正常登录 cookie 行为。所有失败运行的自建服务器亦在 finally 停止。

### 安全、工作区与未验证项

启动前用 `Get-NetTCPConnection -State Listen` 与 `Get-CimInstance Win32_Process -Filter "name = 'node.exe'"` 检查：没有既有 Next 服务；保留既有 OpenClaw 等进程。用系统分配的 localhost 空闲端口，未暴露服务器；仅停止自身创建的 server。结束后再次检查：55191 无监听，进程列表无 Next 服务。没有清理 `.next`。

本次源码写入严格限于上述三个源码文件、本报告及两个新 archive-* 脚本。`git diff --stat` 仍为既有 tracked 11 files / 487 insertions / 17 deletions；本任务多数文件原已 untracked，因此 stat 不包含其增量。未清理/覆盖/暂存无关 dirty 或 untracked 内容；未更改依赖/迁移/环境文件，未使用代理、提交或部署。验证与服务器 DB 均为临时 SQLite，未使用真实 DB 作为运行数据源。

未验证：真实 AI 文档成功生成与外部上游（按要求禁止 live AI）；跨页面并发归档发生在已开始的文档生成期间不会被此次预检查取消，但最终立项仍由事务检查阻断；移动端及全部编辑快捷键未逐项浏览器穷举。既有非归档 project-only 成功立项及权限、幂等行为继续由 verify:ideas 覆盖。
