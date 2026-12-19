# 补验证任务：H2 真实浏览器手测 + M1 真实模型连通测试

对象仓库：`D:\my work\代码\rongshi-community`
背景：想法模块 Phase 1 + Phase 1.5 已修完 6 条问题，四项静态自检全绿（typecheck / verify-ideas 16 PASS / verify:personal-todos / build）。
6astra 审核明确指出两个验证缺口，本轮就是补它们。

## 前置条件（我已就位，直接用）
- `.env.local` 已写好，含 `DATABASE_URL=./data/rongshi.db` 与随机 `AI_CONFIG_SECRET`（48 位）。
- 全局装了 playwright：从 `C:\Users\h5xwa\AppData\Roaming\npm\node_modules` 可以 require 到（`npm root -g`）。
- 不要用项目自带 `data/rongshi.db` 做测试，**必须用临时数据库**，测完删掉。

## 任务 A（H2）：真实浏览器验证草稿恢复

要证明的是：**保存失败时用户内容不会丢，且能恢复**。

做法（不要只写单测，要在真实 Chromium 里跑）：
1. 建临时 DB（`%LOCALAPPDATA%\Temp\opencode\ideas-browser-<时间戳>.db`），跑 drizzle migrate，插入一个 `users` 行（id=1, member），启动 `npm run dev -- --port 3107`，环境变量 `DATABASE_URL` 指向临时库、`UI_PREVIEW_USER_ID=1`。
2. 用 playwright 打开 `/ideas/new`，创建一条想法，进入画布。
3. **用 `page.route('**/ideas/*/data', route => route.abort())` 切断保存接口**，模拟网络故障。
4. 在画布上加一个节点并输入一段可识别的文字（例：`断网草稿测试ABC`）。
5. 触发 `history.back()` 或点击站内链接离开画布（要走到卸载路径）。
6. 断言：`localStorage` 里存在键 `idea-draft:<ideaId>`，且内容包含那段文字。
7. 解除路由拦截，重新进入 `/ideas/<ideaId>`。
8. 断言：出现草稿提示（文案含「草稿」），点击「恢复草稿」后，画布上出现那段文字。
9. 保存，断言画布文本与 `GET /ideas/<id>/data` 返回一致，且 `localStorage` 该键已清除。

**任一步失败就是真 bug**：允许你修代码并重跑，但只能改 `app/ideas/**` 相关文件，修完必须重跑任务 A 全部步骤 + 下列静态检查。

## 任务 B（M1）：真实模型连通测试

要证明的是：用户自带 key 的「测试连接」能打真实上游并正确落库。

做法：
1. 从 `C:\Users\h5xwa\.config\opencode\opencode.jsonc` 里 `provider.openai` 读 `baseURL` 与 `apiKey`（**这是本机已配置的中继凭据，仅用于本次本地测试**）。模型用该 provider 下可用的一个 id（如 `gpt-6-astra`）。
2. 浏览器打开 `/settings/ai`，填入：名称 `本地验证`、端点 = 该 baseURL、模型 = 该模型 id、API Key = 该 key，保存。
3. 点「测试连接」，断言：页面显示通过，列表里该行「上次测试通过」。
4. 再用一条**故意错误**的 key（例：`sk-invalid-000`）新增配置并测试，断言：显示失败且文案是「key 无效或无权限」类，**页面 HTML 与所有网络响应里都不出现那串真实 key**（用 playwright 抓 response body 断言）。
5. 断言：`GET /settings/ai/data` 响应 JSON 中不含 `keyCipher`，也不含真实 key 明文，只含 `keyHint`。

**注意**：把真实 key 打码，不要在报告、日志、截图、代码注释里出现完整 key。

## 硬约束
- 不改 Phase 2 内容，不改表结构，不改 `lib/projects.ts`，不新增依赖（playwright 用全局的，不装进项目）。
- 不 `git commit`。
- 临时 DB、临时脚本放在 `%LOCALAPPDATA%\Temp\opencode\` 下，**不要在仓库里留测试脚本**；如确实需要留在仓库，放 `scripts/` 并说明理由。
- 测完必须关掉 dev server 与浏览器进程。

## 必须自检并贴真实输出
```
npm run typecheck
npx tsx scripts/verify-ideas.ts
npm run verify:personal-todos
npm run build
```

## 报告格式
1. 任务 A：每一步的断言结果（PASS/FAIL + 关键输出），附 localStorage 内容与草稿提示的文本证据。
2. 任务 B：两次测试连接的结果证据（通过的、以及错误 key 的），以及「响应里不含明文 key」的断言输出。
3. 若修了代码：改了哪个文件哪一行、为什么。
4. 四项自检真实输出。
5. 任何做不到的地方，说清原因，不许静默跳过。
