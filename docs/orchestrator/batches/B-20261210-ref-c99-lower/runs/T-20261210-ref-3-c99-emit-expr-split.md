# T-20261210-ref-3-c99-emit-expr-split 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261210-ref-3-c99-emit-expr-split.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261210-ref-c99-lower
- 工作分支：orch/T-20261210-ref-3-c99-emit-expr-split；最新提交：6a0ed028
- 当前阶段：MERGED（已并入 develop）；返工 0 次；预检重试 0 次；第 0 步退回 0 次
- 耗时拆解：总 59m38s（Agent 51m3s + 测试 8m35s）；消耗：agy 530.1k · claude 11.87M ($5.92)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-12-10 20:27:34 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-12-10 20:27:36 +09:00 | PENDING | PREPARE | 依赖已进入 develop，交接单就位 |
| 2026-12-10 20:27:37 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261210-ref-3-c99-emit-expr-split 与独立 worktree，先做第 0 步 |
| 2026-12-10 20:37:39 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 c98625d6 并推送 |
| 2026-12-10 20:39:58 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-12-10 21:01:50 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 16452776 |
| 2026-12-10 21:02:10 +09:00 | PREFLIGHT | ACCEPTING | preflight 通过（复用上一轮全量 regress 结果），已推送 orch/T-20261210-ref-3-c99-emit-expr-split |
| 2026-12-10 22:33:29 +09:00 | ACCEPTING | MERGED | 独立验收通过（PASS_WITH_NOTES），已合入本地 develop（7329633e，未推送） |

## 主控实测

- 自检分步耗时：preflight 2m31s · regress 4m46s · regress --catalog 0s；合计 7m17s
- verify：通过 @3b0c6fe2（第 1 次，437.2s；regress 50/50）
- 预检分步耗时：preflight 13s · regress --catalog 0s；合计 13s
- preflight：退出码 0；regress 50/50（复用 3b0c6fe2）；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- 验收事实分步耗时：导出待验树 1s · E16x 交叉校验（--full --fast） 42s · regress --catalog 0s · 导出基准树 1s · patch_census 0s · fuzz 22s；合计 1m5s
- regress --full --fast：50/50（全量复用 PREFLIGHT 在 3b0c6fe2 上的实测；E16x --full --fast 本次实跑通过）
- patch_census：| 合计 | 98 | 41 | 5 | 214 | 161 | 32 | 13 |
- impact_scan：可比 9011 个，预测外 0 处
- fuzz：种子 246930001，健全性缺陷 0/0

## 任务告知与需留意事项

- 按第 0 步核对补充落实 C99EmitOps 逐字签名对齐（emitExpr 7 参、emitExprWithArenaParent 5 参与结构化返回值），原样保留无调用方的 findMonoMethod 并未新增入库单测文件。
- 现有 E43、E49 T14、patch_census 与 E37 四项守卫均已自动按目录全量覆盖 4 个新建 backend/c99 子模块（E43 扫描文件 44→48、0 违规），全程未触碰任何并行禁区目录。
- 同步刷新架构图纸 §1、§2.7 与 §5 坑 9，并顺带清理了 §5 坑 9 中已于 Std-Found-2a 退役的 TEMP(T21) 过期备注。
- 门禁覆盖面提醒：“backend/c99/ 0 值循环”目前只有 docs/tests/2026-12-10_ref3_c99_audit/audit.ts 守着。撤回变异 V1 实测，加回反向值导入后生成产物不变，regress 50 项都抓不到；建议在后续可改 tools/ 的单里把它并入常驻门禁（比如扩展 E43）。
- 门禁覆盖面提醒（基线既有）：compiler/tests/c99/ 下 7 个套件共 176 例不在 regress 里。本单提交态实跑全过；实施方的变异 M1/M2 靠这些套件变红，验收线另做的 V2/V3/V5 证明 E50 也能抓到同类破坏。
- 任务日志 §9.1 把 audit.ts 行数写成 288 行，3b0c6fe2 实测是 347 行。只是文档笔误，不影响门禁。
- todo.md 里只有批 C 整批一行（Ref-3 + 还没做的 Ref-4b），没有只对应本单的待办行，所以不勾选，留到批次收官。
- 全仓 C99 对拍时要注意：生成的 #line 会带标准库绝对路径，跨仓库比较前要先换掉路径。验收线的 scripts/emit_hash.ts 已处理这一点，Ref-4b 等纯结构单可以直接复用。
