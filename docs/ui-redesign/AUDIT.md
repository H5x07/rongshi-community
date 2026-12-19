# UI 改版审计（2026-11-01）

审计对象：`2026-11-01` 全天的「工作台笔记本」视觉改版。
对照基线：`D:\Ts-archive\backups\rongshi-app-before-notebook-20261101\app`（改版前的完整 `app\` 副本，39 个文件）。
审计方式：逐文件与备份做标记行比对、全量 mojibake 扫描、数据库残留检查、8 个 verify 脚本实跑。

## 结论

| 项目 | 结果 |
| --- | --- |
| 业务逻辑漂移 | 未发现（3 个文件有差异，全部是标记与类名层面） |
| 中文完整性 | 0 处乱码，0 处 `???` |
| 数据库残留 | 临时预览帖子与评论已清除；有 28 条历史预览会话待清理 |
| verify 脚本 | 8/8 通过 |
| typecheck | 通过 |
| 未验证状态 | 任务/投票的「有数据」状态仍未在真实数据下看过 |

没有阻断级问题。

## 1. 业务逻辑漂移

比对方法：抽取含 `db.select(` / `db.insert(` / `db.update(` / `db.delete(` / `tx.*` / `requireProjectManager` / `canManageProject` / `revalidatePath(` / `redirect(` / `throw new Error(` / `getCurrentUser(` 等标记的行，逐行比对备份与当前文件。

差异只出现在 3 个文件，全部为展示层：

- **`app/components/content-forms.tsx`**（应修级别：无）
  - 移除：`<span className="section-eyebrow">NEW DISCUSSION</span>`（装饰性英文标签）
  - 新增：`notebook-reply-form`、`notebook-moderation` 两个类名
  - `publishPost` / `publishComment` / `moderateForum` 三个 action 的调用与参数完全一致

- **`app/components/workspace.tsx`**（应修级别：无）
  - 新增 `BrandSeal` 组件：`<span className={"brand-seal brand-seal-" + size} aria-hidden="true">溶</span>`
  - 纯展示组件，无数据访问

- **`app/projects/[id]/page.tsx`**（应修级别：无）
  - 新增「提案 / 投票」视图标题块（`detail-view-heading` + `view-eyebrow`）
  - `proposalComments` 查询逐字符比对：`query identical: true`

其余登记在案的改动文件（`globals.css`、`builder.css`、`notebook.css`、`layout.tsx`、`forum/page.tsx`、`community/page.tsx`、`notifications/page.tsx`、`projects/page.tsx`、`projects/new/builder.tsx`、`admin/page.tsx`、`auth-form.tsx`、`personal-todo-list.tsx`、`forum/[id]/page.tsx`、`runtime.tsx`、`project-controls.tsx`、`workflow-editor.tsx`、`discussion-item.tsx`、`task-record-controls.tsx`、`proposal-interaction.tsx`）未检出逻辑标记差异。

## 2. 中文完整性

扫描范围：`app/**/*.tsx`、`app/**/*.ts`、`app/*.css`。
扫描模式：连续 3 个以上 `?`，以及 `锛 鐨 鏄 浣 鐢 鍒 鏂 閿 鎵 璁 绯 缁 馃 鈥 锟斤拷` 等 GBK/UTF-8 误码特征。

结果：**0 处命中**。

说明：在终端里用 `Select-String` 或 `Get-Content` 打印中文时看到的 `鍙戝竷` 之类是 **PowerShell 控制台按 GBK 解码 UTF-8 输出**造成的显示问题，文件本身是正常 UTF-8。判断依据是同一段文本用 Node 以 UTF-8 读取后能正常解析、且上面的扫描为 0。

## 3. 数据库与临时数据

| 项 | 现状 | 处理 |
| --- | --- | --- |
| `forum_posts` | 0 条 | 临时预览帖「【临时预览】PCB 打样前的检查清单」已被删除，无需处理 |
| `forum_comments` | 0 条 | 同上 |
| `projects` | 1 条（id 4「为我」） | 未改动 |
| `sessions` | 已清理，当前 0 条 | **已处理**（2026-11-01 22:50 删除 28 条 10-27 遗留会话） |

已完成的清理：

```powershell
# 删除 28 条 2026-10-27 遗留预览会话
node tmp/clean-sessions.cjs   # before 29 → deleted 28 → after 1
# 收尾时连截图用的那条一起删除，当前 sessions = 0
```

## 4. 临时脚本与产物

**已处理（2026-11-01 22:53）**：`tmp/` 下的 9 个辅助文件已移到 `D:\Ts-archive\workspace-history\ui-redesign-tmp-20261101\`，`tmp/` 已清空。需要重跑截图或审计时从归档目录取回即可。

归档内容：`snap.mjs`（截图）、`map-tokens.mjs`（颜色替换，**不要重复 `--apply`**，不幂等）、`preview-session.cjs`、`db-peek.cjs`、`audit.cjs`、`seed-preview.cjs`、`clean-sessions.cjs`、`cleanup-preview.cjs`、`workflow-editor.tsx.bak`。

`.oil-ui/notebook-redesign/` 下的截图保留作为改版证据。

## 5. 环境事故与已修复项

| 事故 | 原因 | 处理 |
| --- | --- | --- |
| `/projects/4` 返回 500，`Cannot find module './vendor-chunks/drizzle-orm.js'` | `npm run build` 与 dev server 同时写 `.next`，构建产物覆盖了 dev 的增量 chunk | 停 dev → 删 `.next` → 以 `UI_PREVIEW_USER_ID=1` 重启；恢复后 `/`、`/projects`、`/projects/4` 均 200 |
| 一次「fresh session」运行收到提示词后直接停止 | 提示词首行以 `STOP` 开头，被模型当成停止指令 | 改写措辞后正常 |

## 6. 仍未验证的部分

以下两项已在 2026-11-01 22:50 补齐：

- **任务 / 投票的有数据状态**：临时创建了项目「【临时预览】任务与投票」（3 个任务：1 个已逾期、1 个进行中、1 个已完成；1 个投票：3 个选项、3 票），截图见 `.oil-ui/notebook-redesign/populated/`，验证后已整体删除，数据库回到 1 个项目。
- **逾期标记**：验证中发现逾期任务的截止时间没有视觉区分，已修复（`runtime.tsx` 增加 `isOverdue`，`notebook.css` 增加 `.notebook-timestamp.is-overdue { color: var(--danger) }` 与「已逾期」补语），复截图确认生效。

仍未验证：

1. **非本机字体环境**：标题依赖 `Noto Serif SC` 等 CJK 衬线字体，本机装有 `NotoSerifSC-VF.ttf`；未装衬线的机器会回退到无衬线，观感未验证。
2. **长内容**：论坛帖与社区建议目前无真实长文，阅读宽度的实际表现未见。
3. **`npm run verify:http`**：需要先构建，本次未跑。

## 7. 复跑命令

```powershell
npm run typecheck
npm run build
npm run verify:runtime
npm run verify:community
npm run verify:governance
npm run verify:migration
npm run verify:interactions
npm run verify:schedule
npm run verify:validation
npm run verify:personal-todos
```

本次实跑结果见 `DESIGN-NOTES.md` 的「验证」一节。
