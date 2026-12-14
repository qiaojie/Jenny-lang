# S2.4-2 `gc_policy` 三档策略独立验收报告

- **任务：** `T-20261128-s2-4-2-gc-policy`（批次 `B-20261128-s2-4-2-gc-policy`；交接单 [docs/handoff/T-20261128-s2-4-2-gc-policy.md](../handoff/T-20261128-s2-4-2-gc-policy.md)；任务日志 [docs/log/tasks/T-20261128-s2-4-2-gc-policy.md](../log/tasks/T-20261128-s2-4-2-gc-policy.md)）
- **验收线：** claude-acceptance，2026-11-28
- **验收对象：** 主控实测提交 `465a5c4e`（合入 `origin/develop` `18a108a5` 后的 Merge commit）；本验收 worktree 起点 `9d3db401`，它在 `465a5c4e` 之后只多了主控登记 fuzz 种子这一笔提交，代码与 `465a5c4e` 相同。实施核心提交是 `17d75959`。
- **结论：** **退回返工**。只有一项缺陷：以 `.jn` 为入口检查时，落在配对 `.jni` 里的 `E0520` / `W0308` 行号算错，而且正确的那条会被去重吞掉（F1）。这不是健全性缺陷（该报的错误和警告都报了，退出码也对），根因清楚，修复范围在本单内，所以给自动返工。

## 1. 门禁实测（主控在导出副本上实测 `465a5c4e`，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 42/42 通过（`E16` 2750 条，run 2728/2728、gap 18、known 4；`E16x` 2750 条 × 6 遍差异 0；`E23` / `E24` 健全性缺陷 0 / 0；`E37` 15 项登记一致；`E40` 0 处绕过） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | S 54 / F 22 / T 7 / R 282 / W 113 / K 39 / G 9 |
| `impact_scan` | 可比文件 6425 个；预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `395464001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |
| `formal_check`（X1–X6） | 未跑（改动没有触及 `formal/` 触发路径） |
| 探针脚本（`probes_script`） | 主控没有配置；本报告的留出探针见 §4 |

## 2. 合并解冲突清单

| 文件 | 冲突原因 | 取舍与依据 |
| :--- | :--- | :--- |
| `docs/design/specs/tests/regression_catalog.md` | 本单与基准 `D298`（`T-20261128-d298-typeset-sig-spec`）在同一天、同一格追加了 `E2` 诊断登记行和 `E16` 规范语料行的记录 | **E2：** 两条记录都保留，按时间倒序并列：本单是 `E0520` / `W0308` 转 `vnext`，`D298` 是 `E0345` 出处补 `next/01 §3.3`。码数仍为 144，两边都没有新增码。**E16：** 合并后在验收 worktree 实测 `spec_corpus --strict`：2750 条，run 2728/2728，gap 18，known 4，覆盖 128 / 128 码。这正好是本单新增 48 条加 `D298` 新增 10 条，两边编号不重叠。本格写入这组合并后实测数字，两边原来的历史数字都保留。与主控事实块的 `E16` 数字一致 |

合并后在本地实测：`diag-check`、`grammar-check`、`attr-check`、`builtin-check` 四项都通过，诊断测试 23/23，`tsc` 0 错误。Merge commit 是 `465a5c4e`，只有这一笔。

## 3. 实施方数字核对（铁律 7）

| 实施方自报（`17d75959`，合并前） | 主控 / 验收实测 | 判定 |
| :--- | :--- | :--- |
| `regress` 42/42，`E16` 2740 条，run 2718/2718 | 合并后 42/42，`E16` 2750 / 2728（2740 加 `D298` 的 10 条） | 一致 |
| `--catalog` 309/309 一致 | 一致 | 一致 |
| `patch_census` S 54 / F 22 / T 7 / R 282 / W 113 / K 39 / G 9，全部 +0 | 合计 54 / 22 / 7 / 282 / 113 / 39 / 9 | 一致 |
| `impact_scan` 可对比 6394 份，预测外 0 | 合并后可比 6425 个，预测外 0（多出的文件来自合入的 `D298` 探针与语料） | 一致 |
| 批次 fuzz `395464000` 0/0 | 主控新种子 `395464001` 0/0 | 一致 |
| 撤回变异 8/8 KILLED | 验收线另做 4 刀，全部变红（§5） | 可信 |
| 新增 48 条语料先红后绿 | `--only=E0514,E0520,W0308` 实测 55/55 通过（含 `E0514` 原有 7 条） | 一致 |

## 4. 五维留出探针

探针目录：[`2026-11-28_s2_4_2_gc_policy_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-28_s2_4_2_gc_policy_acceptance_probes/README.md)，一键脚本 `run_probes.sh`。实测提交 `9d3db401`：25 格，22 格 PASS，3 格 FAIL。

| 编号 | 维度 | 构造 | 期望 | 实测 |
| :--- | :--- | :--- | :--- | :--- |
| H01 | ① 本地 + 泛型函数单态化 | `Cell<T>` 只在泛型函数体内出现，经 `mk(5)` 实例化 | `rc_only` 级别 2 `W0308` ×1 | ✅ |
| H01b | ① 对照 | 泛型函数未调用 | 零诊断 | ✅ |
| H02 | ② 成员导入 + `type` 别名 | `type HB = HNode<Boxed>`，跨包 `handle(own)` | 默认 `cyclic` 跨界 `W0308` ×1 | ✅ |
| H03 | ③ 模块限定 + `enum` 载荷 | `S { e: lib.Slot<gc S> }` | `rc_only` 级别 1 ×1 | ✅ |
| H04a / H04b | ④ 同名异源成对 | 本包 `Peer` 和 `lib.Peer` 同名；改名对照 | 两者都零诊断 | ✅ / ✅ |
| H05-root / H05-jni | ⑤ 配对 + 入口无关 | 依赖包配对 `.jni/.jn` 里的跨界环，从根包入口、从 `.jni` 入口检查 | `lib/mod.jni:3:20` | ✅ / ✅ |
| **H05-jn** | ⑤ 配对 + 入口无关 | 同上，从 `lib/mod.jn` 入口检查 | `lib/mod.jni:3:20` | ❌ 实得 `lib/mod.jni:2:20`，渲染出来的是 `module lib` 那一行 |
| **H05-both** | ⑤ 配对 + 多文件去重 | `check lib/mod.jn lib/mod.jni` | 只报一次，在 `3:20` | ❌ 报了两次（`2:20` 和 `3:20`） |
| **H06-jn** | ⑤ 配对（`forbid`） | `gc` 只在 `.jni` 第 4 行，从 `.jn` 入口检查 | `m.jn:4:13`、`m.jni:4:13` | ❌ `.jni` 那条实得 `m.jni:3:13`（指到 `pub struct S` 行），`4:13` 被去重吞掉 |
| H06-jni | ⑤ 配对（`forbid`），`.jni` 入口 | 同上 | `m.jni:4:13` | ✅ |
| E01 / E01-cli | 清单 | 行尾 `#` 注释、静默开关、`--allow-gc-self-cycles` | 不报 `E0514`，静默生效 | ✅ / ✅ |
| E02 ×4 | CLI 覆盖 | `--gc-policy=forbid`、`--gc-policy rc_only`（放在文件前或后）、不带参数 | `E0520` / `W0308` / `W0308` / 零 | ✅ |
| E03 ×4 | 单文件 CLI | 无清单；`forbid`、`tracing`、缺取值 | `E0520` ×2 / 退出码 1 / 退出码 1 | ✅ |
| E04 | `forbid` 类型位置 | 6 处不同位置 | `E0520` ×6 | ✅ |
| E05 ×2 | `forbid` 不叠报 | 跨界环在 `forbid` 下与 `cyclic` 下 | 只报 `E0520` / 只报 `W0308` | ✅ |

另外核对了 `run --gc-policy rc_only <file>`：取值没有被当成文件名，前置 check 正常放行，退出码 0。

## 5. 撤回变异（在 `/tmp` 副本中，每刀只动一处；测完已删除）

| 刀 | 撤回内容 | 跑的范围 | 结果 |
| :--- | :--- | :--- | :--- |
| M1 | `handle(own)` 穿透时不再标记 `viaHandleOwn`（`gc_cycle_graph.ts` 的 `extractTypeEdges`） | `--only=E0514,E0520,W0308` | 变红：`W0308-N2`、`W0308-N14` 缺 `W0308`（默认 `cyclic` 跨界环失报） |
| M2 | 擦除点只认 `ToHeapDyn`，不认 `ToDyn`（`gc dyn` 擦除边不入图） | 同上 | 变红：`W0308-N5` 缺 `W0308` |
| M3 | 白盒容器不穿透（只保留 `STRUCTURAL_BUILTIN`） | 同上 | 变红：`W0308-N4`、`N8`、`N10`、`N13` 缺 `W0308` |
| M4 | `forbid` 扫描不检查 `new gc` 表达式 | 同上 | 变红：`E0520-N5` 缺 `E0520` |

4 刀都精准变红，与实施方自报的 8 刀互不重复。核心分支的测试锁是实的。

## 6. 发现

### F1：从 `.jn` 入口检查时，落在配对 `.jni` 的 `E0520` / `W0308` 行号错，正确的那条被去重吞掉（本单引入，退回）

- **现象：** 见 H05-jn、H05-both、H06-jn。行号偏差等于 `.jni` 围栏开头那几行（段内行号被当成了文件行号），渲染出来的源码行是错的；联合检查 `x.jn x.jni` 时同一条诊断会报两次。从根包入口或 `.jni` 入口检查时都正确。
- **根因：** `sema/check.ts` 中新增的两个检查都会在蓝图 AST 上报诊断：`checkGcForbidPolicy` 扫描 `coreBps`；`checkGcStrongCycles` 的环链落点可能选在蓝图声明上。以 `.jn` 为入口时，`check_file.ts` 的 `frontendRun` 第一轮把配对 `.jni` 的蓝图段 AST（段内坐标）作为 `localBlueprints` 传进去。返回的跨文件诊断走“跨文件落点”通道时没有经过 `toFileSpan` 映射，于是先以错误坐标进入 `seen`。第二轮直接检查 `.jni` 各段时，映射后的正确坐标本来能报，但 `rawKey`（段内坐标）已经在 `seen` 里，`continue` 把它跳过了。基线的既有检查都不会在 `localBlueprints` 上落点，所以这条通道以前没有暴露问题（实测基线 `E0203` 同构探针在三种入口下都正确）。本单新增的两个码是第一批走到这条通道的诊断，因此算本单引入。
- **与交接单的关系：** 第 0 步核对补充第 6 条要求“`W0308` 落点要与入口无关……保证多入口检查按 span 去重一致”。实施方在图内选落点的做法已经是确定性的，但从 `.jn` 入口进来时坐标系不一致，这条要求没有达成。
- **性质：** 诊断落点错误，不影响接受 / 拒绝结论（`E0520` 仍然报出、退出码 1；`W0308` 仍然报出）。不是健全性缺陷，不计入 `soundness_defects`。根因清楚，修复范围在本单触点（`check_file.ts` / `sema/check.ts` / `verify/gc/`）内。

## 7. 修法性质独立判定

| 改动 | 实施方自报 | 验收判定 | 规则唯一定义处 |
| :--- | :--- | :--- | :--- |
| `package.ts` `[build]` 封闭键集与 `buildByPkg` | 根本 | **根本**。接入 `parseToml` 原有的表 / 键校验框架，没有旁路 | `ALLOWED_BUILD_KEYS`、`isValidGcPolicy` |
| CLI `--gc-policy` / `--allow-gc-self-cycles` 与透传 | 根本 | **根本**。纯参数 `GcPolicyOptions` 一路透传，没有模块级状态；`cmdFrontend` / `cmdRun` 的文件参数判定同步跳过被消费的下标 | `jenny.ts` `parseGcPolicyCliArgs` |
| `gc_policy.ts`：有效策略与 `E0520` | 根本 | **根本（有缺口，见 F1）**。按 AST 节点种类（`TypeRef.ctor === "gc"` / `NewExpr`）统一扫描，不按语法形状特判；情形 B 按依赖包自身清单判定 | `resolveEffectiveGcPolicy`、`checkGcForbidPolicy` |
| `gc_cycle_graph.ts`：$G_S$、Tarjan、`W0308` | 根本 | **根本（有缺口，见 F1）**。边分类与 next/03 §13.3 一一对应；复用 `WHITE_BOX` / `STRUCTURAL_BUILTIN` / `resolveAssocChain` / `POST_INST_MAX_DEPTH`，没有平行表；`@safe` 不可消由 `safe_attr.ts` 的封闭集保证（`W0308` 不在集合里） | `checkGcStrongCycles` |
| `compat.ts` 写入 `ToHeapDyn` | 根本 | **根本**。激活既有 `Coercion` 变体；`impact_scan` 与 `heap dyn` 全仓零差异，由主控实测证实 | `compatCo` |
| `flow_summary.ts` 缓存键 | 根本 | **根本**。字段和比较都原生纳入（注意：生产代码目前没有调用 `buildSummaries` 的地方，见告知第 2 条） | `sigKey`、`summaryBuildKeyMatches` |

没有新增 `TEMP(`。

## 8. 必改清单（退回返工）

1. **修 F1（根本修法）：** 以 `.jn` 为入口时，凡落在配对 `.jni` 蓝图段 AST 上的诊断（目前是 `E0520` 与 `W0308`），先按所属蓝图段映射成文件坐标，再进入去重键和渲染，与直接检查 `.jni`、从根包入口检查的坐标一致。建议在 `check_file.ts` `frontendRun` 第一轮的“跨文件落点”通道统一映射（对所有码生效，不按诊断码特判），也可以选等价的单一入口方案，但不要在 `verify/gc/` 里按码单独打补丁。修完后：H05 四种入口都报 `lib/mod.jni:3:20` 且只报一次；H06 从 `.jn` 入口报 `m.jn:4:13` 与 `m.jni:4:13`，从 `.jni` 入口报 `m.jni:4:13`；`check x.jn x.jni` 联合检查不重复。
2. **补测试锁：** 把 H05 / H06 两类场景（`.jn` 入口、`.jni` 入口、联合入口，`W0308` 与 `E0520` 各一组）写成断言具体 `行:列` 的单测或 CLI 测试（`spec_corpus` 只断言码不断言落点，锁不住这个问题）。撤回映射这一刀必须变红。
3. 按交接单完成标准重跑 `regress` / `--catalog` / `preflight`，任务日志补写本轮修法性质与实测数字，交接单补写返工汇总。

## 需留意事项（告知）

1. **F1（本单引入，已退回）：** 从 `.jn` 入口检查时，配对 `.jni` 里的 `E0520` / `W0308` 落点行号错、正确的那条被去重吞掉。不影响接受 / 拒绝结论，不是健全性缺陷。
2. **`.jnsum` 缓存键目前只接到了库函数这一层：** `flow_summary.ts` 已经把 `(gcPolicy, buildProfile)` 纳入摘要文件与 `sigKey`，但全仓生产代码（`src/`、`tools/`）没有调用 `buildSummaries` / `diffSummaries` 的地方，只有单测调用。等到真正落盘 `.jnsum` 的环节建立时，要把实际有效策略传进去，不能继续用缺省值 `cyclic` / `debug`。
3. **`E0520` 在根包有效策略为 `forbid` 时按源码节点扫描：** 根包有效策略为 `forbid` 时扫描入口、配对蓝图和全部可达依赖模块里的 `gc` 类型头与 `new gc`；在 `cyclic` / `rc_only` 根包里，用 `gc S` 实例化 `forbid` 依赖包的泛型容器不报（`E0520-P2`，第 0 步核对已放行）。
4. 实施方列出的 `backend/js/gen.ts:4562` 旧注释留给 `S2.4-3`，以及多态递归截断附注，本轮复核无异议。
5. 本单没有点名台账条目；结论是退回，所以本轮没有改台账和 P-04 提案状态。

## 流程摩擦

1. 本单首次正式验收会话没有产出可解析的回执，编排器挂起为决策 Q1（运行异常）。用户选 A 让验收线续跑，本会话从头重做了验收。另外，提示词指向的决策文件 `docs/orchestrator/batches/B-20261128-s2-4-2-gc-policy/decisions/T-20261128-s2-4-2-gc-policy_Q1.md` 在验收 worktree 里不存在，只能按提示词里的摘要执行。
