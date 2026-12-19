# 项目成员互动交付记录

## 使用流程

- 项目负责人创建任务，项目成员按认领策略认领；owner / project_admin 可以分配（包括分配给 owner）。
- 任务负责人多次提交工作进展或完成反馈，并更新任务状态。所有提交保留为独立记录。
- 项目成员发表评论并选择已有评论作为回复目标；管理者可以点评、回复、标记提交已处理或重新待处理。作者可编辑自己的提交/评论，作者和管理者可隐藏评论。
- 提案模块开放时，成员（包括 owner）创建提案、参与讨论。作者可编辑或撤回自己 open 的提案；owner / project_admin 修改处理状态并填写说明，说明写入讨论记录。
- 投票模块沿用每个用户一次、截止时间校验、结果汇总及已投选择显示；已有票数后服务端禁止修改问题、选项、匿名方式和阈值。
- 项目讨论支持回复、编辑自己的内容、隐藏自己的内容；owner / project_admin 可以隐藏项目讨论内容。
- /projects 提供搜索、状态、我发起/管理/参与、招募筛选，按更新时间倒序。待处理摘要和近期动态来自数据库并按当前用户的项目权限筛选。

任务互动与活动流固定为项目成员可见，owner 始终具有成员参与资格。没有增加公开可见性开关。社区管理员身份不授予项目管理权限。

## 数据与迁移

- `0012_watery_blue_shield.sql`：新增 task_updates、task_comments、proposal_comments 及索引/外键。
- `0013_project_event_triggers.sql`：招募、加入/重新加入、公告/讨论、投票配置事件，以及活动更新项目更新时间的触发器。幂等创建兼容本次迁移整理前已存在的同名触发器。
- 两份迁移均使用 statement-breakpoint；meta journal 和 0012/0013 snapshot 已保存。
- 真实库迁移通过 SQLite backup 创建 `.pre-interactions-*.bak`；逐行校验 projects/project_members/project_tasks/votes/vote_responses/proposals，确认既有记录保持原样。
- 新事件记录到 project_history；旧历史照常读取。没有为过去未记录的互动编造活动记录。
- 编辑提交会更新原记录；多次新提交各自保留。没有另建完整的逐字修订审计表。

## 验证

严格串行通过：临时库全量 migration → typecheck → build → verify:runtime → verify:community → verify:governance → verify:interactions → verify:http。

新增 verify:interactions 覆盖负责人提交/状态、普通成员越权拒绝、管理员反馈/回复/标记处理、作者编辑、成员退出、owner 参与、任意 ID 跨项目拒绝、关闭模块拒绝、提案作者权限、每人一票/配置锁定、活动写入、筛选和摘要范围。

verify:http 在隔离数据库创建真实 session 并启动生产服务，检查 /projects、/community、项目详情，真实 POST task create / task update / task comment server action 并刷新验证持久化；同时验证社区管理员访客的项目越权拒绝。

已核实原开发服务属于此项目，构建前停止，最终在 0.0.0.0:3000 重启。重启后真实库无登录 cookie 请求 /projects、/community 为 307 登录重定向；/projects/1 为 200 项目访客概览。登录态 HTTP 验证在隔离 fixture 上完成。

## 范围与限制

- 没有增加公开查看任务提交/动态的开关（固定仅项目成员）。
- 未做浏览器截图或移动端视觉验收；复用既有响应式样式并补充任务互动换行、表单和分区导航样式。
- 没有新增后台调度器；继续沿用访问详情时评估排期。
