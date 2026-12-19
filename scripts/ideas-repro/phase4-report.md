# Phase 4 实施报告

## 结论

已实现立项建议改名、项目书/介绍书分组、四篇原子落库、独立版本递增、介绍书校验及立项流程四篇生成。新增后端验证和真实 Chromium 验证通过。**五项必跑检查中四项通过，旧 AI 验证脚本因过时 fixture 失败，不能标记为全绿。**

本次只编辑简报白名单文件；原有未提交工作未回退。没有新增依赖、执行迁移或 git commit。

## 1. db:generate 实际结果

执行 `npm run db:generate`，退出码 0，输出末尾：

```text
idea_documents 9 columns 0 indexes 1 fks
...
No schema changes, nothing to migrate 😴
```

唯一 schema 改动在 `lib/db/schema.ts:321`：枚举追加 `intro`。SQLite text enum 是 TypeScript 类型信息，没有新 CHECK/列/表，因此无迁移文件，也没有空迁移需要删除。已有 `drizzle/0016_*` 和 journal 改动在任务开始前就存在，未编辑。

## 2. 提示词前后关键句

位置：`lib/ai-actions.ts:59`，只修改 document 提示词。

修改前：

```text
返回 {"charter":{"title":"立项书","bodyMd":"Markdown"},"prd":{"title":"产品需求","bodyMd":"Markdown"},"suggestion":"相关建议Markdown"}。
文档用中文Markdown，每份均含背景/目标/范围/里程碑/风险/待确认六节，缺失信息写待确认。
```

修改后：

```text
返回 {"charter":{"title":"立项书","bodyMd":"Markdown"},"prd":{"title":"产品需求","bodyMd":"Markdown"},"suggestion":"立项建议Markdown","intro":{"title":"介绍书","bodyMd":"Markdown"}}。
项目书的 charter/prd/suggestion 保持原有内容，用中文Markdown，每份均含背景/目标/范围/里程碑/风险/待确认六节，缺失信息写待确认。
intro 是独立的介绍书：只对整个思维导图做客观总结，说明这份想法在讲什么、有哪些分支、关键结论是什么；不进行任何建议、评估或改进意见。
```

另明确禁止全部指定词，要求“总述 + 按主干分支分节复述 + 事实性小结”、不得编造、信息不足写“待补充”，并写明 200/10000 字限制。commonPrompt 和其他 action 提示词未改。

## 3. 解析、校验、落库、前端改法

| 项目 | 文件:行号 | 改法 |
| --- | --- | --- |
| 文档组装 | `lib/ai-actions.ts:129-144` | 文档类型加 intro；原 charter/prd 校验及截断代码不变，suggestion 校验不变，仅固定标题改成“立项建议”。 |
| intro 校验 | `lib/ai-actions.ts:137-144` | 对象及字符串检查、trim 非空、Unicode 码点计数上限 200/10000；超长拒绝而非截断。 |
| 词拦截 | `lib/ai-actions.ts:142` | 拦截建议/推荐/应当/应该/可以考虑/改进/风险提示/下一步/优先级/可行性，HTTP 400，精确文案“介绍书不能包含建议内容，请重试”。 |
| 历史回读 | `lib/ai-actions.ts:155` | 最新文档查询种类追加 intro，保证刷新及立项后仍能读回第四篇。 |
| 落库 | `lib/ai-actions.ts:280-289` | 仅扩展结果类型；沿用原事务与逐 kind 查询最大版本 +1 的代码。全部解析成功后才开始写文档，失败保留 failed 审计，不写任何文档。 |
| 前端类型 | `app/ideas/suggestions.ts:14` | 联合类型加 intro；增加可选 createdAt 用于展示生成时间，不改后端返回字段。 |
| 生成即时展示 | `app/ideas/[id]/canvas.tsx:347` | 用已有 generatedAt 填充本地 createdAt；刷新使用已有历史 createdAt。 |
| 两类分组 | `app/ideas/[id]/canvas.tsx:616-622` | 固定项目书下 charter/prd/suggestion、介绍书下 intro；h4 + 墨线 + 行式列表，无嵌套卡片；保留复制、版本，支持条目展开/收起和时间显示。 |
| 立项说明 | `app/ideas/[id]/canvas.tsx:638` | 保留“生成项目文档”复选框，补充“同时生成介绍书”。原路由动态保存返回 documents，无需修改禁改路由。 |
| 样式 | `app/ideas/ideas-ai.css:22-26` | 使用既有 token 定义组标题墨线、行分隔和 13px 时间，无新颜色字面量。 |

全仓 `app/ideas/**` 的“建议”已核对：文档类别改为“立项建议”；AI 待审建议、可行性评估的建议、发酵提示等保持原义，不进行误替换。旧历史 suggestion 标题在界面上也显示为“立项建议”，不重写旧数据。

## 4. 新增断言与真实输出

`scripts/verify-ai-actions.ts:113-117` 仅追加 Phase 4 断言入口，未修改任何旧 fixture/断言。断言实现放在 `scripts/ideas-repro/phase4-assertions.ts`，独立运行入口为 `scripts/ideas-repro/phase4-verify.ts`。

独立验证实际输出（退出码 0）：

```text
PASS phase4 four kinds; 立项建议 title; original fields; persisted versions 1 -> 2 per kind; GET includes intro
PASS phase4 all 10 prohibited intro terms -> HTTP 400 exact message; no document writes; failed audit
PASS phase4 missing/empty/whitespace/oversized intro -> HTTP 400; no document writes
PASS phase4 legacy missing/empty fields remain 422; charter/prd titles clip=200 and all legacy bodies clip=10000; intro exact Unicode limits accepted
PASS phase4 promote documents-only and project+documents both persist all four kinds
Phase4 verification passed (isolated migrated SQLite; local mock; no real model)
```

这些断言同时检查了：返回 document 的原字段集合、旧内容保留、四类各自版本 1→2、GET 返回 intro、拒绝前后数据库行完全一致、failed 审计、Unicode 边界、仅生成文档/项目加文档两条立项路径。

真实 Chromium：`node scripts/ideas-repro/phase4-browser.cjs`，退出码 0：

```text
PASS Chromium: generate returns four; 项目书/介绍书 groups in order; 立项建议 visible; intro expands/collapses
PASS Chromium: reload restores all four documents, versions and generation times
PASS Chromium: promote checkbox unchanged; 同时生成介绍书 explanation; all four saved at version 2; exactly two local mock calls
```

实际截图：`scripts/ideas-repro/phase4-documents.png`，已读取检查。原始输出：`phase4-browser.txt`。

## 5. 五项自检真实输出

由 `node scripts/ideas-repro/phase4-checks.cjs` 顺序执行；每项完整输出保存在同目录对应 txt 文件。下面为真实输出摘录，不是模拟结果。

### npm run typecheck — EXIT 0

```text
> rongshi-community@0.1.0 typecheck
> tsc --noEmit
```

完整输出：`phase4-typecheck.txt`。

### npx tsx scripts/verify-ideas.ts — EXIT 0

```text
PASS private graph HTTP 404 and cross-origin mutation HTTP 403
ideas verification passed (isolated migrated SQLite; no LLM requests)
```

完整输出（全部原有 PASS）：`phase4-ideas.txt`。

### npx tsx scripts/verify-ai-actions.ts — EXIT 1

前述五条 Phase 4 PASS 均真实输出，随后失败：

```text
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:

400 !== 200

    at main (D:\my work\代码\rongshi-community\scripts\verify-ai-actions.ts:121:65)
```

完整输出：`phase4-ai-actions.txt`。

### npm run verify:personal-todos — EXIT 0

```text
> rongshi-community@0.1.0 verify:personal-todos
> tsx scripts/verify-personal-todos.ts

personal todo verification passed: ownership, title validation, completion/reopen, delete
```

完整输出：`phase4-personal-todos.txt`。

### npm run build — EXIT 0

```text
> rongshi-community@0.1.0 build
> next build

   ▲ Next.js 15.5.28
   - Environments: .env.local

   Creating an optimized production build ...
 ✓ Compiled successfully in 3.5s
   Linting and checking validity of types ...
   Collecting page data ...
   Generating static pages (0/22) ...
   Generating static pages (5/22) ...
   Generating static pages (10/22) ...
   Generating static pages (16/22) ...
 ✓ Generating static pages (22/22)
   Finalizing page optimization ...
   Collecting build traces ...
```

完整输出（含路由表）：`phase4-build.txt`。

## 6. 冲突、限制与环境收尾

1. **“只追加断言”与“旧测试全通过”冲突**：旧 `scripts/verify-ai-actions.ts:119` fixture 只有三项，缺失 intro；按新要求必须返回 400，但旧 `:121` 明确断言 200。后面还存在三条版本、三项 kind、立项生成数等三篇预期。因此严格遵循所有权限制，保留原测试，记录失败；未篡改结果或绕过旧断言。若允许最小适配旧 document fixture 与 3→4 预期，才可继续完成该脚本全绿。新增断言已通过，不能据此宣称整个旧脚本通过。
2. **invalid() 状态码冲突**：原全局 invalid() 返回 422；为保持 charter/prd/suggestion 的校验一字不动，不改该函数。intro 独立 invalidIntro() 返回规定的 400。其他 action 状态码不变。失败仍会写 failed 审计，“不落库”指四篇文档均不写入，不是删除审计。
3. 首次类型检查发现的 intro 类型收窄与 fixture 时间字段问题，以及中间轮次的局部函数命名问题已修复并重新跑全部检查；上节保存的是最终轮次真实结果。
4. 动手前确认 3107/3111/3112/3113/3114 均无监听；测试脚本也会检查这些端口。浏览器只用 3114。
5. 所有测试使用临时 SQLite，`UI_PREVIEW_USER_ID=1`（旧脚本为用户隔离测试会临时切换身份），AI 仅调用本地 mock，没有真实模型请求。构建也使用临时 fixture 库。
6. build 完成后才启动 dev server，无并发运行；未删除 `.next`。浏览器测试结束已关闭 Chromium、本地 mock 和 dev 进程树，并删除本次临时库目录。最终端口检查无监听，临时目录检查无本次 phase4/ai-actions 遗留。
7. 未修改禁改目录文件，也未修改已有迁移；所有新增脚本、日志、截图、报告均在 `scripts/ideas-repro/`。
