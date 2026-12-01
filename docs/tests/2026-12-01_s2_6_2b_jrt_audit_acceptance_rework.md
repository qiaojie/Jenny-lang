# `T-20261201-s2-6-2b-jrt-audit` 返工复核报告（决策 Q1 选 A：根治 `D329` + 锁死机制 4 标记）

- **验收线：** `claude-acceptance`（编排模式 `ACCEPTING` 复核轮，批次 `B-20261201-s2-6-2b-jrt-audit`）
- **验收对象：** `c1788dbd`（返工实现 `a8ff6574` + 文档 `2c8f45dd` + 编排器 `plan.md` 同步两笔），相对 merge-base `29e9a665` 改动 32 个文件；相对上一轮验收对象 `88249138`，编译器侧只改 `compiler/runtime/jrt.ts`（+9 / −1）与 `compiler/tests/runtime/jrt_tests.ts`（+370）
- **首轮报告：** [`2026-12-01_s2_6_2b_jrt_audit_acceptance.md`](./2026-12-01_s2_6_2b_jrt_audit_acceptance.md)；**用户决策：** `docs/orchestrator/batches/B-20261201-s2-6-2b-jrt-audit/decisions/T-20261201-s2-6-2b-jrt-audit_Q1.md`（选 A）
- **结论：** **已验收**。首轮 5 格回归全部消除，`D329` 根本解决；新增单测锁住了根治修法与机制 4 的 `enum` / `res` 标记。另登记驱动侧缺口 `D330`（归 `S2.6-3`，默认模式零影响）。

---

## 1. 门禁实测（主控事实块，验收线未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 44/44 通过（42 项复用 `PREFLIGHT` 在 `e7710c1b` 的实测，`E16x` 本次实跑 2795 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `E18` / `E20` / `E21` / `E22` | 121 / 129 / 15 / 17 passed（`E18` 比首轮多 2 个测试块，与任务日志一致） |
| `E23` | 接受且干净 544；健全性缺陷 0 / 0（计数与首轮、基线相同） |
| `E24` | 接受 116（干净 85）；健全性缺陷 0 / 0 |
| `E37` / `E43` | 15 项一致 / 24 个文件 0 违规 |
| `patch_census` | 合计 `57 / 23 / 7 / 277 / 112 / 39 / 9`，与首轮相同（首轮已核对对 merge-base 增量 0） |
| `impact_scan` | 未跑（未触及受影响目录） |
| 新种子 `fuzz` | 种子 `217861003`，退出码 0，健全性缺陷 0 / 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`） |

## 2. 返工改动审阅与修法性质

| 改动 | 审阅 | 修法性质 |
| :--- | :--- | :--- |
| `jrt.ts` `copy()` 新增 `res` 分支：产出新包装，未移出时递归 `copy` 载荷，已移出时保留 `mv: true` 不复制 | 与首轮验收线原型一致；`ResV` 只有 `k` / `ok` / `v` / `mv` 四个字段，显式构造不丢字段 | 根本（`D329` 唯一定义处） |
| `jrt.ts` `storage()` 对 `res` 改为按载荷判定，已移出时 `trivial` | 使 `heap` / 带钩子 `struct` 载荷的 `Result` 走移交、`gc` / `String` 载荷走计数，而不是按位复制后两处各析构一次 | 根本 |
| `jrt_tests.ts` #120：8 个 `D329` 探针（`checkerVerdict` 零诊断前置、`gcTruthCheckOnly`、断言返回值）+ `storage` / `copy` API 断言 | 覆盖 `int` / `enum` / `struct` / `gc` / `heap` 载荷与复制、`Vec`、`own` 移交 | 测试 |
| `jrt_tests.ts` #121：`h03` 多载荷 `enum`、`h04` `Result` 载荷钩子、`res` 标记直测（含钩子抛 `Fault` 的异常路径） | 见 §3 MUT-B / MUT-C | 测试 |

**行为变化说明：** `storage(res)` 改判会影响 `take` / `dropCell` / `bindPayload` 等所有按存储类分流的路径。这是用户选 A 时已知并接受的“基线误报变正确”的方向；`E16` / `E20` / `E23` / `E24` 计数与基线逐项相同，下文 §4 的错误通道探针也没有发现新增差异。

## 3. 撤回变异（`/tmp` 副本，测完已删）

| 刀 | 撤回内容 | `jrt_tests` 实测 |
| :--- | :--- | :--- |
| M1 | 删 `copy()` 的 `res` 分支 | 红：`D329 探针红格 7/8` |
| M2 | `storage()` 对 `res` 改回恒 `trivial` | 红：`D329 探针红格 1/8: p13_res_box_own … [DOUBLE_DROP] 堆块 Node … 被重复释放` |
| M3（首轮 MUT-B） | 撤回 `enum` 分支 `finally` 的 `mv` 标记 | 红：`GC_AUDIT_TRUTH_INCONSISTENT: 对象 Node#1（分配于 h03_enum_multi.jn:11:23）rc=2 != TrueTotalInDeg=3 [重记/移出标记滞后]` |
| M4（首轮 MUT-C） | 撤回 `res` 分支 `finally` 的 `v.mv = true` | 红：#120 的 `rg.mv === true` 断言先失败（`undefined` ≠ `true`）。验收线另用独立脚本在同一变异下直调 `gcAuditNow`，确认守恒校验也报 `rc=1 != TrueTotalInDeg=2 [重记]`，#121 第 3 段的注释成立 |

首轮报告指出的测试缺口（MUT-B、MUT-C 撤回后仍全过）已补上。

## 4. 留出探针

探针目录：[`2026-12-01_s2_6_2b_jrt_audit_probes/`](./2026-12-01_s2_6_2b_jrt_audit_probes/)，`run_probes.sh <待验树> <基线树>` 一键重放；`retval.ts` 在守恒校验入口下打印 `main` 的返回值。

**4.1 首轮探针重放**（基线 `/tmp/jenny_orch_export_sO47E7` = merge-base `29e9a665`）：

| 探针 | 基线 | 待验 `c1788dbd` |
| :--- | :--- | :--- |
| `p02` / `p04` / `p07` / `p08` / `p10`（首轮本单回归） | `pass` | `pass`（回归消除） |
| `p09` / `p11` / `p13`（`D329` 基线误报） | `READ_MOVED` / `UAF` / `DOUBLE_DROP` | `pass` |
| `p01` / `p03` | `pass` | `pass` |
| `h01`～`h07`（钩子安全点） | `pass` | `pass`；守恒校验入口 0 失配 |

**4.2 复核轮新增：错误通道与 `Result` 移交维度**（`storage(res)` 改判的影响面；值都由 `retval.ts` 核对并手算确认）：

| 探针 | 构造 | 基线 | 待验 | 返回值 |
| :--- | :--- | :--- | :--- | :--- |
| `q01_prop_string_err` | `?` 传播 + `catch` + 带 `String` 的错误载荷 | `pass` | `pass` | 210 ✓ |
| `q02_res_string_share` | `String ! E` 复制后两处读 | `pass` | `pass` | 55 ✓ |
| `q03_res_box_return` | `heap Node ! E` 绑定后 `return r` 转交 | `UAF` | `pass` | 4 ✓ |
| `q04_res_string_vec` | `String ! E` 复制、`push(own …)`、`truncate`、`clear` | `pass` | `pass` | 3 ✓ |
| `q05_drop_res` | `drop q`（`String ! E`）后读另一个 | `pass` | `pass` | 8 ✓ |
| `q06_own_bind` | `r is ok(own b)` 消费绑定 | `pass` | `pass` | 5 ✓ |
| `q07_gc_prop` | `gc Node ! E` 的 `?` 传播、复制后两处读 | `DOUBLE_DROP` | `pass` | 19 ✓ |
| `q08_hook_res_own` | 带钩子载荷 `Tick ! E` 的 `own` 移交（钩子内 `new gc`） | `DOUBLE_DROP` | `pass` | 3 ✓ |
| `q09_err_parent` | `catch` 内 `raise` 新错误、复制后读两处 | `pass` | `pass` | 33 ✓ |

零新增差异；`q03` / `q07` / `q08` 是 `D329` 同一根因的另外三种基线误报，一并修好。模块导入 / 限定路径 / 同名遮蔽 / `.jni` 配对维度与本单值级修法无关，未单独构造。

**4.3 驱动侧缺口复现（`D330`，新登记）：** 实施方返工日志“需留意事项”第 5 条报告，`run.ts` 自动驱动构造形参样本时，在建容器里的 `gc` 对象只存在 JS 局部变量，不在 `rt` 五处登记处。验收线用 `r01_driver_vec_gc.jn`（`fn f(xs: Vec<gc Node>)`，`--fn f`）独立复现：默认模式与基线都 `pass`，`JENNY_JRT_TRUTH_CHECK_ONLY=1` 下报 `GC_AUDIT_TRUTH_INCONSISTENT: 对象 Node#1（分配于 <自动驱动>）rc=1 != TrueTotalInDeg=0 [漏记]`。`run.ts` 属本单交接单 §3 禁改范围；默认 `gcAuditMode = "off"` 时零影响，不计入本单缺陷；实施方没有在 `jrt.ts` 按站点特判绕过，做法正确。已登记 `D330` 交 `S2.6-3`。

## 5. 实施方数字核对

- `E18` 121、`E20` 129、`E21` 15、`E22` 17、`E23` 544 / 0、`regress` 44/44、`--catalog` 一致：与主控事实块一致。
- 返工种子 `217861002` 已登记进批次 `fuzz_seeds.json`；其 670 变异体等数字验收线未复跑，主控新种子 `217861003` 为 0 / 0。
- 返工撤回变异 4 刀：验收线独立重做 4 刀，结论与日志一致。
- 调用点表已补 `gen.ts:2343`、`run.ts:421/430`（#28～#30），首轮返工清单第 4 条完成。

## 6. 台账收尾

- `D329`：总览状态改为“已验收”，状态轨迹追加“→ **已验收（根本，报告 2026-12-01_s2_6_2b_jrt_audit_acceptance_rework.md）**”。实施方对该卡片只做了追加（总览短状态与轨迹两行），合规。
- `D330`：新增总览行与详情卡片（领号 `node tools/ledger_seq.ts alloc D 1`），状态“开放”，排期 `S2.6-3`。

## 7. 结论

**已验收**（`PASS_WITH_NOTES`）。本单引入的健全性缺陷 0；`D329` 根本解决；新增范围外台账 `D330`。

## 需留意事项（告知）

1. **`D329` 已根治（根本）**：`jrt` 的 `Result` 复制与存储类按载荷处理后，除首轮 3 格外还修好了 `q03`（返回 `heap` 载荷）、`q07`（`gc` 载荷 `?` 传播后复制）、`q08`（带钩子载荷 `own` 移交）三种基线误报；这些是有意的基线行为变化（误报变 `pass`），现有语料计数不变。
2. **新登记 `D330`（🟡 Minor，归 `S2.6-3`）**：`run.ts` 自动驱动构参时在建容器的 `gc` 对象不在 `rt` 登记处，守恒校验或审计开启时报假的 `GC_AUDIT_TRUTH_INCONSISTENT [漏记]`；`S2.6-3` 翻转 `gcAuditMode` 默认值前必须先处理，否则 `E23` / `fuzz` 自动驱动会大面积误报。
3. **门禁覆盖面**：`D329` 的 8 个探针已进 `jrt_tests.ts`（`E18`），但 `q*` 错误通道探针只在验收探针目录，未进门禁。
4. 交接单完成标准第 3 条要求的守恒模式 `fuzz`：首轮种子 `217861000` 0 失配；据实施方返工日志，返工种子 `217861002` 在守恒模式下命中的失配来自 `D330`（驱动侧）。验收线未复跑该种子，只用 `r01` 复现了同一机理。

## 流程摩擦

无。
