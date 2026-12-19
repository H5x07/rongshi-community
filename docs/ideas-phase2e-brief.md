# Phase 2e：后端契约扩展（connect 评审已有关系 / expand 可选类型与关系词）

对象仓库：`D:\my work\代码\rongshi-community`
只改后端，不碰界面（界面是 2f）。
允许改：`lib/ai-actions.ts`、`scripts/verify-ai-actions.ts`。
**严禁改**：`app/ideas/**`、`app/notebook.css`、`app/ui-refinements.css`、`app/layout.tsx`、`app/community/**`、`app/projects/**`、`lib/db/schema.ts`、`app/ideas/[id]/data/route.ts`、`app/api/**`。

## 一、`connect` 增加「评审已有关系」

### 请求
```json
{ "action": "connect", "nodeIds": ["3","7"] }   // nodeIds 可省略
```
行为不变；新增产出 `reviews`。

### 响应（新增字段，其余不变）
```json
{
  "runId": 12,
  "suggestions": [{ "id":"uuid", "source":"3", "target":"7", "label":"支持", "reason":"…", "confidence":0.8 }],
  "reviews": [{ "edgeId":"9", "verdict":"keep", "label":"依赖", "reason":"…" }]
}
```

- `edgeId`：**当前图里真实存在的边 id**（与 `GET /ideas/<id>/data` 里的 edge id 一致）。
- `verdict` 枚举：`keep`（关系成立，保留）/ `relabel`（关系成立但关系词不准，建议换词）/ `remove`（关系不成立，建议删）。
- `relabel` 时 `label` 必填且 ≤6 字、非空；`keep`/`remove` 时 `label` 忽略。
- 条数上限 **20**，按 model 返回顺序截断。

### prompt
在 `connect` 的 instructions 里加：
> 另外评审图中已有关系：关系成立给 keep；关系成立但关系词不准给 relabel 并给出更准的关系词；关系不成立给 remove。每条给一句依据（≤40 字）。返回示例 `{"edges":[…],"reviews":[{"edgeId":"已有边id","verdict":"keep|relabel|remove","label":"关系词","reason":"依据"}]}`。

### 服务端校验（逐条丢弃，不整单报错）
1. `edgeId` 不在当前图 → 丢弃该条。
2. `verdict` 不在枚举 → 丢弃该条。
3. `relabel` 但 `label` 为空或超 6 字 → 截断到 6 字；仍为空则**降级为丢弃该条**。
4. `reason` 超 80 字 → 丢弃该条。
5. 最多 20 条。
6. 同一条边重复出现 → 只保留第一条。

## 二、`expand` / `brainstorm` 支持指定类型与关系词，并给每条带 `label`

### 请求
```json
{ "action": "expand", "nodeId": "3", "kind": "task", "label": "依赖" }
{ "action": "brainstorm", "nodeId": "3", "kind": "question" }   // label 可省略
```
- `kind` 可选，取值 `idea|question|risk|resource|task|note`，非法值 → 400「节点类型无效」。
- `label` 可选，≤6 字；超长 → 截断到 6 字（不报错）。

### 响应
```json
{ "runId": 13, "suggestions": [{ "id":"uuid", "kind":"task", "body":"梳理现有层级", "parent":"3", "reason":"…", "label":"依赖" }] }
```
`suggestions[].label` 是**该新节点与 parent 之间的关系词**，≤6 字，允许为空字符串。

### 语义
- 传了 `kind`：**所有产出节点的 kind 强制为该值**（模型给了别的也覆盖成用户选的，不要因为它给了 `idea` 就丢弃）。
- 传了 `label`：作为该批建议的**缺省关系词**。模型给每条更具体的 `label` 时优先用模型的；模型没给则用用户的；两者都没有则空串。
- 未传 `kind`：模型自行决定（现有行为）。

### prompt 补充
> 每个节点额外给出 `label`：该节点与 parent 之间的关系词，≤6 字（如：导致、依赖、替代、前置、风险点）。若用户指定了关系词，优先沿用。
> 若用户指定了节点类型，全部产出必须使用该类型。

## 三、格式闸门（2d 已实现，本轮保持）
`expand`/`brainstorm` 的 `body` 命中换行、`#`、`**`、```` ``` ````、>60 字 → 整单 422「AI 返回的是文档而不是节点，请重试」。**新增的 `label` 字段不参与这条闸门**（label 本来就短）。

## 四、必须补的断言（`scripts/verify-ai-actions.ts`）
1. `connect` 返回 `reviews`：合法 edgeId 保留；不存在的 edgeId 被丢弃；`verdict` 非法被丢弃。
2. `relabel` 的 `label` 超 6 字被截断；`label` 为空时该条被丢弃。
3. `reviews` 超过 20 条被截断；同一条边重复只留第一条。
4. `expand` 传 `kind:"task"` → 所有 `suggestions[].kind === "task"`（即使 mock 返回 `idea`）。
5. `expand` 传 `label:"依赖"` → 每条都有非空 `label`；mock 给更具体 label 时用 mock 的。
6. `brainstorm` 传 `kind:"question"` 同上；不传 `kind` 时保留模型原值。
7. `kind` 传非法值 → 400「节点类型无效」。
8. `label` 传超 6 字 → 截断后仍 200，不报错。
9. 2d 的格式闸门断言全部仍然通过（不许回归）。
10. `document` / `feasibility` / `layout` 的响应结构不变。

## 五、自检并贴真实输出
```
npm run typecheck
npx tsx scripts/verify-ai-actions.ts
npx tsx scripts/verify-ideas.ts
npm run build
```

## 六、报告格式
1. 改了什么（文件:行号）
2. 十条断言真实输出
3. 四项自检真实输出
4. 与契约有出入的地方（说明理由）