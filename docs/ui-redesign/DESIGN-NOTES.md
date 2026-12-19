# 设计说明：工作台笔记本（Notebook）

更新：2026-11-01
适用项目：`rongshi-community`（我爱溶蚀战队 · 社区工作台）

## 1. 方向与理由

**方向 B：工作台笔记本（workshop notebook）。**

这是一个小规模、私密、以中文阅读为主的共创团队工作台。产品里比重最大的是"读"——论坛帖、社区建议、项目讨论、提案正文；比重第二的是"判断当前进度"。所以视觉身份围绕两件事建立：**纸上书写的手感**（暖纸底、墨色正文、衬线标题、细线分隔）和**印章式的定位**（朱红只标记"当前位置"和"需要你处理"）。

选它而不是另外两个方向：

- **A（Ledger 式高密度清单）**：效率高，但会让这个产品看起来像任何一个 Linear 风格工具，和"一群做硬件的人自己的笔记本"没有关系。它的行式密度被保留下来，只用在项目详情内部这类工作密集区。
- **C（喀斯特岩层意象）**：从"溶蚀"取名而来，最有辨识度，但意象只适配项目阶段，套到论坛和社区上会过度设计。

刻意避开的失败模式：暖色 ≠ 低对比的米糊。正文对比度按 `--ink #1f1b16` 压住，次要信息最低只到 `--muted #6b6255`，不再出现 11px 浅灰。"暖"只体现在底色和纸张层次上，不体现在文字上。

## 2. 设计 token

全部定义在 `app/notebook.css` 的 `:root`。**新样式一律引用 token，不写颜色字面量。**

### 颜色

| Token | 值 | 用途 |
| --- | --- | --- |
| `--paper` | `#f4f0e7` | 页面画布 |
| `--paper-deep` | `#ebe5d8` | 次级底色、侧栏分隔、标签底 |
| `--sheet` | `#fffdf8` | 纸面（表单、重复对象） |
| `--sheet-2` | `#faf7f0` | 卡片内部的浅一层 |
| `--line` | `#e2dccf` | 常规分隔线（1px 行式分隔） |
| `--line-strong` | `#cbc2b0` | 输入框、强调分隔 |
| `--rule` | `#2a2520` | 章节标题下的墨线（1.5px） |
| `--ink` | `#1f1b16` | 正文、主按钮底 |
| `--ink-2` | `#4a433a` | 次级正文 |
| `--muted` | `#6b6255` | 时间、注释、辅助说明（最低一档） |
| `--on-ink` | `#fffdf8` | 深底上的文字 |
| `--seal` | `#b8432f` | 朱红：当前位置、需要处理、品牌印章 |
| `--seal-ink` | `#9a3524` | 朱红文字的深一档 |
| `--seal-wash` | `#f6e4dd` | 朱红的浅底 |
| `--leaf` | `#3d6b4f` | 已完成 |
| `--leaf-wash` | `#e5ece2` | 已完成浅底 |
| `--ochre` | `#a86d1f` | 待办 / 招募中 |
| `--ochre-ink` | `#8a5716` | 赭黄文字 |
| `--ochre-wash` | `#f5ead6` | 赭黄浅底 |
| `--ochre-line` | `#e0c79e` | 赭黄描边 |
| `--slate` | `#4b6274` | 信息型标签 |
| `--slate-wash` | `#e6ebee` | 信息型浅底 |
| `--danger` | `#a4372a` | 逾期、破坏性操作 |
| `--danger-line` | `#e2b5ab` | 危险描边 |
| `--danger-wash` | `#f8e6e1` | 危险浅底 |
| `--focus-ring` | `rgba(184,67,47,.28)` | 键盘焦点环 |

兼容别名仍保留（`--panel` `--surface` `--moss` `--rust` `--soft-green` `--soft-orange`），因为部分组件 CSS 还在引用旧名。

### 字体

```css
--font-sans: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", system-ui, sans-serif;
--font-serif: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", var(--font-sans);
```

- 衬线只给：页面标题、章节标题、对象标题（项目名、帖子标题、提案标题）
- 其余全部无衬线
- 不加载任何 web font；没有 CJK 衬线的机器回退到无衬线
- 正文基准 15px / 行高 1.65；辅助信息下限 12px（时间戳 13px）

### 形状与动效

| Token | 值 | 用途 |
| --- | --- | --- |
| `--r-control` | `4px` | 按钮、输入框 |
| `--r-sheet` | `6px` | 纸面 / 弹层 |
| `--dur-quick` | `160ms` | 悬停、焦点、状态反馈 |
| `--dur-move` | `220ms` | 面板展开、导航切换 |
| `--ease` | `cubic-bezier(.2,.7,.2,1)` | 统一缓动 |
| `--shadow-pop` | `0 14px 36px rgba(31,27,22,.14)` | 仅弹层 |

页面内容进入：淡入 + 上移 6px，带轻微 stagger；弹层 pop；箭头 hover 微移。全部在 `prefers-reduced-motion: reduce` 下关闭。

## 3. 布局骨架

- **外壳**：浅纸色侧栏（不再是深色）+ 顶部窄栏；移动端侧栏收成抽屉，顶栏保留通知与退出。
- **章节**：衬线标题压 1.5px 墨线，下面直接是内容，**不再是一堆白卡片**。
- **重复对象**：细线分隔的行（成员、任务、投票选项、申请、回复），行内右侧放操作。
- **纸面（`--sheet`）只留给**：表单、弹层、以及确实需要"一张纸"的独立对象。
- **空状态**：一行安静的说明，不渲染空盒子。
- **项目详情**：8 个标签页（概览 / 工作流 / 任务 / 成员 / 提案投票 / 讨论 / 项目动态 / 设置），`?view=` 驱动，移动端两行排布；标签内容用行式密度。

## 4. 逐页改动

| 页面 | 改动 |
| --- | --- |
| 外壳 + 首页 `/` | 重写侧栏/顶栏/首页；品牌改为"溶"字印章；首页改为两栏：左侧"当前工作区"+"分配给我的任务"行列表，右侧待办与未来排期；项目行整体可点 |
| `/projects` | 去掉装饰英文标签，计数并入标题，卡片改为行式列表 |
| `/projects/past` | 沿用列表语言（CSS 覆盖） |
| `/projects/new` | 三步构建器去掉 `WORKFLOW BUILDER` / `PROJECT SETUP` / `04 · PREVIEW`，改为「步骤 1–3」 |
| `/projects/[id]` | 8 标签页结构；当前协作区作为主角；活动记录把模块 JSON 换成人名/模块名；删除待开始模块按钮只在未开始时出现 |
| `/projects/[id]/workflow` | 阶段头改为「第 N 阶段」+ 阶段名，移动按钮并入同一行；模块改细线行，状态用中文标签；工具栏合并 |
| `runtime.tsx` | 招募申请行、提案行、投票选项行（细比例条）、分工槽位行、任务行（状态标签/负责人/截止，逾期标红）；进展与评论以缩进行嵌套，不套盒子 |
| `project-controls.tsx` | 成员行 + 角色徽章；讨论行 + 类型标签 + 13px 时间；生命周期控件分组，破坏性操作分离 |
| `discussion-item.tsx` / `task-record-controls.tsx` / `proposal-interaction.tsx` | 去掉裸 `<details>/<summary>` 与 12px 小字，改为行内展开 |
| `/forum` | 去掉英文标签，计数并入标题，空状态上移 |
| `/forum/[id]` | 阅读优先：衬线标题、舒适行宽、标签行、细线回复、可用的编辑/回复/审核表单 |
| `/community` | 去掉引导块与英文标签，`MODERATION` → 「管理员处理」 |
| `/notifications` | 去掉 `INBOX`；面板同步换语言 |
| `/admin` | 补上此前缺失的布局样式，标题与返回链接分层 |
| `/login` `/register` | `PRIVATE WORKSHOP` 换成"溶"印章 + 站名 |
| 个人待办 | `panel` → `side-block`，增加未完成计数 |

### 删掉的文字与元素（需产品确认）

- 侧栏「工作区设置」（无路由的死入口）
- 页面标题区的「实时数据 · 日期」chip
- 首页上方跳动的完整时间戳
- 社区引导块：「把使用过程中的想法交给社区 / 建议与支持数会保存在数据库，并在成员间共享。」
- 全部装饰性英文大写标签（`UP NEXT` `MY WORK` `PRIVATE WORKSHOP` `NEW DISCUSSION` `INBOX` `COMMUNITY PROJECTS` 等）

## 5. CSS 分层

| 文件 | 职责 |
| --- | --- |
| `app/globals.css` | 布局与结构，颜色全部为 token 引用（硬编码色值已清零） |
| `app/builder.css` | 项目构建器与部分旧组件布局 |
| `app/notebook.css` | **唯一主题层**，最后导入（`app/layout.tsx`）；token 定义 + 可读性覆盖 + 新组件样式 |

新样式规则：**先加在 `notebook.css` 末尾**；只有在布局本身需要改时才动 `globals.css` / `builder.css`。

## 6. 验证

本次实跑（2026-11-01 21:5x）：

```text
npm run typecheck                通过
npm run verify:runtime           passed
npm run verify:community         passed
npm run verify:governance        passed
npm run verify:migration         passed
npm run verify:interactions      passed
npm run verify:schedule          passed
npm run verify:validation        passed
npm run verify:personal-todos    passed
```

截图证据：`.oil-ui/notebook-redesign/`

- `baseline/` 改版前
- `r1/` `r3/` `r6/` `r7/` `r8/` 各轮改造后
- `detail-tabs/` `detail-tabs-final/` 详情页 8 个标签页，1440 与 390
- `final/` 全站 12 张
- 检查结论：无控制台错误、无横向溢出、无加载失败图片

## 7. 已知缺口

1. 任务与投票的**有数据**状态未在真实数据下验证（项目 4 只有进行中的招募模块）。需要一条带逾期任务的模块和一个有票的投票，才能确认行高、比例条与逾期红的具体观感。
2. 无 CJK 衬线字体的机器上，标题会回退到无衬线；未实测。
3. 论坛与社区尚无长文真实内容，阅读宽度的实际表现未见。
4. `npm run verify:http` 未跑（需要先构建）。
5. 28 条 2026-10-27 遗留的预览会话仍在 `sessions` 表中，待清理（见 `AUDIT.md` 第 3 节）。
