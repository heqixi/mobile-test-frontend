# Mobile Test Frontend

从 `vitest-all-platforms-demo/opencode-mobile-console/frontend` 迁出，对接同级 **`mobile-test-backend`**。

## 与后端的关系

| UI 能力 | 后端 API |
|---------|----------|
| 选 Case / step next·retry·skip | `:4102` `/api/cases`、`/api/runs/*`（case-service） |
| 健康检查 | `:4102` `/health` + `:4100` `/api/agent/health` + `:4098` `/health` |
| 预览 / freeform | `:4098` `/preview`、`/freeform/execute` |
| 采样 | `:4098` `/aep/v0.2/sample` |

阶段一 **未迁入**（UI 保留，调用占位）：Case Context、Vitest、approve、annotate。

## 启动

```bash
# 终端 1：Case 门面（用例列表 + CaseRun 游标可视化）
cd /Users/mac/src/agents/mobile-test-backend
npm run case:serve

# 终端 2：Executor（预览 + Playground）
npm run executor:serve

# 终端 3：前端
cd /Users/mac/src/agents/mobile-test-frontend
npm run dev   # http://127.0.0.1:4101
```

环境变量：

```bash
PUBLIC_CASE_URL=http://127.0.0.1:4102
PUBLIC_AGENT_URL=http://127.0.0.1:4100
PUBLIC_EXECUTOR_URL=http://127.0.0.1:4098
```

前端会从 Executor `/health` 读取 `playground.url`（:5800）与 `scrcpy.url`（:5700）。

> Case 服务未启动时，左侧预览与 Playground「直接控机」仍可用；右侧编排 step 需 `case:serve` 就绪。
> 当前 Case 默认注入 Agent stub（步步 satisfied），便于可视化游标；接入真实 Agent 后再替换。
