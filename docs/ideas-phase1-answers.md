四个问题全部批准，按以下口径继续施工：

1. 七张表可以，userAiCredentials 一并追加到 schema 末尾。
2. Workspace 可以补 PageHeading 对应标题项与 Section 成员，改动仅限该文件。
3. 允许修改 package-lock.json，正常 npm install。
4. 允许在 lib/ideas.ts 内用事务创建项目、owner 成员、project_history 与 project_stages，状态 draft、来源 member。硬约束：不得修改 lib/projects.ts 及既有项目 action；不得改变既有项目列表/权限行为。若既有 helper 可复用就复用，不能复用就在 lib/ideas.ts 内自持，不要复制粘贴出一份会分叉的权限判断。

补充两条：

- 测试连接、生成文档只做禁用按钮 + TODO phase2，不发真实请求，这点保持。
- 立项后回填 ideas.projectId，并把 idea 状态置 promoted；只勾文档时不置 promoted（规格 4.3 最后一条）。

继续做完 Phase 1，按简报的报告格式输出。