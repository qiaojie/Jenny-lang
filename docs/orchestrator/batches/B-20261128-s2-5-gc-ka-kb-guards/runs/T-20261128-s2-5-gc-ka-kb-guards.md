# T-20261128-s2-5-gc-ka-kb-guards 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261128-s2-5-gc-ka-kb-guards
- 工作分支：orch/T-20261128-s2-5-gc-ka-kb-guards；最新提交：922c701a
- 当前阶段：MERGED（已并入 develop）；返工 1 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 2h10m（Agent 1h49m + 测试 20m28s）；消耗：agy 1.85M · claude 20.42M ($9.85)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-29 00:41:35 +09:00 | — | PENDING | 从 plan.md 执行状态重建：待开工（开工前由脚本+异常智能体检核对） |
| 2026-11-29 00:41:37 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-29 00:41:37 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261128-s2-5-gc-ka-kb-guards 与独立 worktree，先做第 0 步 |
| 2026-11-29 01:00:28 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 00b3a634 并推送 |
| 2026-11-29 01:05:34 +09:00 | STEP0_REVIEW | STEP0_IMPL | 第 0 步核对 MINOR_FIX，退回重写（第 1 次） |
| 2026-11-29 01:11:04 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 faa18cd0 并推送 |
| 2026-11-29 01:13:03 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-29 01:56:17 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 b27ed7fe |
| 2026-11-29 01:59:42 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-s2-5-gc-ka-kb-guards |
| 2026-11-29 02:16:21 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回（含健全性缺陷 1 个，自主返工） |
| 2026-11-29 02:38:17 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 ec1ab21d |
| 2026-11-29 02:41:42 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261128-s2-5-gc-ka-kb-guards |
| 2026-11-29 02:52:33 +09:00 | ACCEPTING | READY_TO_MERGE | 独立验收通过（PASS_WITH_NOTES），终态已推送 orch/T-20261128-s2-5-gc-ka-kb-guards |
| 2026-11-29 02:53:01 +09:00 | READY_TO_MERGE | MERGED | status 核对已合入 origin/develop，已自动清理 worktree 与锁 |

## 主控实测

- preflight：退出码 0；regress 42/42；catalog 一致
- formal：验收：未触及 formal/ 触发路径，跳过
- regress --full --with-cli：42/42
- patch_census：| 合计 | 57（+3） | 23（+1） | 7 | 281（-1） | 114（+1） | 39 | 9 |
- impact_scan：可比 6606 个，预测外 0 处
- fuzz：种子 343377003，健全性缺陷 0/0

## 任务告知与需留意事项

- 用户可见整对象粒度行为（已配反例锁死）：① 经 gc 路径可空窄化后写同对象他字段（if g.opt != null { g.n = 1 }）报 RUNTIME_BORROW_VIOLATION；② 同一 gc 对象在一次调用借两字段（同绑定名 mem.swap(mut g.a, mut g.b) / f(mut g.a, g.b) 由静态 E0106 拦截，经别名 g1/g2 过检后由运行期报 RUNTIME_BORROW_VIOLATION）；③ 默认只读标量实参同样登记读守卫，别名写法 g1.set_val(g2.x) 报 RUNTIME_BORROW_VIOLATION。
- 顺手同源修复：gen.ts 常规 forStmt 原把 lp.inner 设为 lp.outer + 1，导致循环体 continue 时 rt.unwindTo 未退出本轮 rt.enter() 作用域；本单改为 lp.outer，确保 continue 正确释放本轮绑定与 <gc for guard>。
- next/08 BORROW_COUNT_OVERFLOW 行按用户选 A 补 next/03 §8.6 与 gc 访问侧表措辞后，diag-sync 输出幂等（registry.gen.ts 无需写入），四个 *-check 零漂移。
- 范围边界：fuzz.ts 暂不加 gc 算子；T17 留待 S2.7 退役未动；docs_audit 失效链接 0，退出码 1 仅因基线既有 MEMORY.md §1 8.2 KB > 8.0 KB（本单未改动 MEMORY.md）。
- D-1 行为口径：经 gc 路径的 for 遍历按 next/03 §8.4 脱糖每轮从稳定根重新走过 gc 边路径并重锚定当轮 O 与容器位置（非位置根与静态下标仅在循环外求值一次）；循环体替换上游 gc 边后，当轮 UniqueMove 旧宿主凭当轮 KA 保活至轮末析构，后续各轮遍历新容器（复制型 H15 s == 221 与基线一致）。
- D-2 & T-1 完整收口：除区间 for 与 @safe arena 切片 for 外，同步将 forOwn 的 continue 内层深度改为 lp.outer（gen.ts 清零 outer + 1）；gc 借用 for 简单位置根免外围空作用域，确保验收变异 A-4 在单次 continue（H06 p_gcfor_continue）即变红。
- 首轮告知项续记：用户可见整对象粒度冲突（窄化他字段、同对象多字段别名借用、默认只读标量实参）、next/08 措辞同步幂等、T17 留待 S2.7、fuzz.ts 暂未加 gc 算子。
- for own 循环的 continue 深度一致化改动没有测试锁住：验收线把它改回去后 exec_tests 仍是 123 passed，留出探针 R07 / R09 也照样 pass；这处改动暂无可观察效果，属非阻塞提醒。
- D-1 行为口径：经 gc 路径的 for 每轮从稳定根重读路径；循环体替换上游 gc 边后，本轮元素的旧宿主靠本轮 KA 活到本轮结束，后续各轮遍历新容器；调用结果等非位置根只求值一次并持有到循环结束。
- 门禁覆盖面提醒：语料和 fuzz 生成器都还没有“循环体内替换上游 gc 边”的写法（fuzz 的 gc 算子已列为后续排期），这类路径目前靠 exec_tests #122 与留出探针守住。
- 台账 T16 状态列已追加“已验收（根本，报告 2026-11-28_s2_5_gc_ka_kb_guards_acceptance_rework.md）”；本轮无新登记条目。
