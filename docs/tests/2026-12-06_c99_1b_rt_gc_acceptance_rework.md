# C99-1b 返工复核报告：`libjenny_rt v1` 双模式 GC 引擎（`RT-08`）与黄金事件流发射器（`rt_golden`）

- **任务：** `T-20261207-c99-1b-rt-gc`（批次 `B-20261207-c99-1-runtime` 第 2 单），返工第 1 轮复核
- **验收线：** claude-acceptance（`opus-high`），2026-12-07
- **复核对象：** `82f02185`（返工实现提交 `3daa68b6`，日志 `387168db`；相对首轮验收对象 `32b5f8fb`）
- **首轮报告：** [`2026-12-06_c99_1b_rt_gc_acceptance.md`](./2026-12-06_c99_1b_rt_gc_acceptance.md)（退回返工：`sealed` 门控偏离 jrt 与规范 + 域退出 `in_teardown` 复位漏锁）
- **结论：** **已验收**（`soundness_defects = 0`）

## 1. 门禁事实

| 项 | 来源 | 结果 |
| :--- | :--- | :--- |
| `regress --only E19,E37,E43,E48`、`--catalog`、`patch_census`（`S=78 F=29 T=5 R=237 W=123 K=47 G=12`）、`impact_scan`（预测外 0） | 主控事实块（复用 `32b5f8fb` 的结果） | 4/4、一致 |
| **`E48`（复核对象 `82f02185` 重新实测）** | 验收线在验收 worktree 实跑 | **clang 16 / 16、gcc 16 / 16** |
| 新种子 `fuzz` / `formal_check` | 主控 | 未跑（未触及 `compiler/src`、`compiler/runtime`、`library`、`formal/`） |

**事实块口径更正：** 主控事实块写“相对上一轮验收提交源码零改动”，并直接复用 `32b5f8fb` 的 `E48` 数字。实际上，返工提交 `3daa68b6` 改了 `runtime/c99/rt_gc.c`（14 行）和 `runtime/c99/tests/test_rt_gc.c`（127 行）。主控的分类器没有把仓顶 `runtime/c99/` 算作源码。因此本轮对 `82f02185` 重新实测了 `E48`（数字见上表）。`E19`、`E37`、`E43` 不读 `runtime/c99/`，复用结果有效。实施日志 §5.2 记载，主控在 `3daa68b6` 上的 `verify` 通过（61.5 s，4/4）。

**人工决策 Q1：** 用户选 `retry`。超时根因在 develop 侧的 `D393` 静态深链探针，与本单无关。复核轮没有新的异常。

## 2. 返工项逐项核对

| 首轮返工项 | 返工落点 | 复核 | 修法性质 |
| :--- | :--- | :--- | :--- |
| 1. `sealed` 不再门控 GC 侧分配和根登记 | `rt_gc.c` 中 `gc_alloc_impl`、`__jn_gc_shadow_push`、`__jn_gc_comp_link` 三处只判 `g_gc.closed` | ✅ 与 jrt 的 `gcAlloc`、`gcShadowPush`、`gcCompLink`（只拒 `closed`）一致，也与 `R13 §4.2`、`§9` 第 6 条、`§10` 第 4 步的封闭清单一致；终结期不重入收集仍由 `gc_is_quiescent()`（`in_finalizer`、`td_phase == IDLE`）保证 | 根本（删去规范外的门控，没有新增平行判断） |
| 1'. 设计卡 `FC-1` 措辞 | 任务日志 §0.5、§1.3 第 9 条、§2.1 | ✅ 已注明验收线撤回第 0 步补充里的对应举例 | 文档 |
| 2(a). `MODE=2` 第 5 步终结期 `new gc` 锁定 | `test_gc_rc_only_debug_alloc_in_step5_teardown`，另加 `MODE=3` 同源格 `test_gc_cyclic_step5_sealed_alloc_and_roots`（第 5 步中 `new gc`、`shadow_push`、`comp_link` 都放行） | ✅ 见 §3 变异 | 测试锁 |
| 2(b). 域退出首次故障在 `out_report == NULL` 时上抛原码，`in_teardown == 0` | `test_gc_domain_teardown_s21_fault_rethrow_null_report`（`MODE=2/3`） | ✅ 见 §3 变异 | 测试锁 |
| 3. 双编译器重跑 `E48`，更新日志 | 日志 §5.2 | ✅ 与验收线复测一致（16/16 ×2） | — |

## 3. 撤回变异（`/tmp` 全仓副本，测后删除）

| 刀 | 改动 | `E48`（clang）结果 | 结论 |
| :---: | :--- | :--- | :---: |
| `MR1` 复演 | `gc_alloc_impl` 恢复 `closed \|\| sealed` 门控 | `MODE=2`、`MODE=3` 用例在 `test:alloc_in_native_teardown` 处 `abort`（`internal error: gc alloc on closed domain`；报错文案未随变异改动） | ✅ 红 |
| `MR2` 复演（即首轮 `V5`） | 去掉 `__jn_gc_domain_teardown` 末尾的 `in_teardown = teardown_before` | `MODE=2/3` 报 `FATAL FAULT_DURING_TEARDOWN at test:h_drop`（原可恢复故障被误升格） | ✅ 红（首轮漏锁已补上） |
| `V6`（新） | 只给 `__jn_gc_shadow_push` 恢复 `sealed` 门控 | 13 / 16：`gc64_m3_golden`、`gc32_m3`、`gc64_m3_ASan` 红 | ✅ 红 |
| `V7`（新） | 只给 `__jn_gc_comp_link` 恢复 `sealed` 门控 | 13 / 16：同上三档红 | ✅ 红 |

三处门控都分别被锁住。实施日志 §5.3 中 `MR1`、`MR2` 的红法与复演结果一致。

## 4. 留出探针重放（`docs/design/archive/v0.2-acceptance-probes/2026-12-06_c99_1b_rt_gc_probes/`）

首轮探针原样重放，`run_probes.sh` 未改：

| 编译器 | 结果 |
| :--- | :--- |
| clang | **21 / 21 格通过**（首轮红的 `H04b [m2]` 转绿）；`H08` 黄金流转义逐字节相等、`seq` 连续、零 `0x`；`H09` M0 0 个符号，M1、M2、M3 和 `GOLDEN_STREAM=0` 零残留 |
| gcc | **21 / 21 格通过**；`H08`、`H09` 同上 |

`H01`～`H03` 的 20 万节点深链和大环在 256 KiB 小栈下仍然通过；`H05`、`H07`、`H10` 的故障续做、跨界环和上抛语义没有回退。

## 5. 修法性质汇总

返工只删了 3 处规范外门控，另补 3 个测试函数（4 个档位格），**全部为根本修复，没有临时补丁**，`patch_census` 不变（`T=5`）。首轮报告 §5 对其余实现“根本”的判定维持不变。

## 6. 台账、提案与待办收尾

- **台账：** 交接单写明“无前端缺陷台账”，`D332` 已在前序单关闭，本单不追加。复核轮没有发现基线既有缺陷，也没有新登记。
- **提案：** 交接单点名的 `P-12 v2.1`（运行期总纲）和 `P-04` 第 3 步，本单只落地 `RT-08`、`rt_golden` 这一部分运行期。`C99-0`、`C99-2a`、`C99-2b`、`C99-3` 仍待后续单，因此**不在** `P-12`、`P-04` 的状态行或总表行追加“已验收”，留到整案落地时收尾。这与 `C99-1a` 复核报告的处理口径一致。
- **待办：** `docs/plan/todo.md` 第 27 行是整个 `M0.2.3` 里程碑，不是本单专属待办行，不勾选。

## 需留意事项（告知）

1. 第 0 步核对补充“【状态单一真值源】”中“封闭后 gc 分配、根登记失败关闭”的举例，已在首轮撤回并由返工落实：`g_gc.sealed` 现在只记录第 4 步状态，不再拒绝 GC 侧操作。句柄侧仍只由 `g_htab.state` 决定。
2. 主控复核事实块把 `runtime/c99/` 的改动判为“源码零改动”，并复用了上一轮的 `E48` 数字。本轮已对复核对象重新实测 `E48`（clang、gcc 均 16/16）。
3. 首轮告知的 `E48` 中 `MODE=1` 用 `nm -g` 查禁止符号、看不到 `static` 函数的覆盖面问题仍在。留出格 `H09` 已证实当前零残留，建议后续把 `E48` 改成扫 `.o`。
4. Windows `i686-pc-windows-msvc` 32 位档仍待 Windows 宿主复验。
5. 本单只部分落地 `P-12`、`P-04`，提案状态留整案落地时收尾（§6）。

## 流程摩擦

1. 编排器复核事实块按“源码 / 语料 / 库 / 规范”分类判断增量，没有把仓顶 `runtime/c99/`（纯 C 运行时及其单测）计入。返工改了 `rt_gc.c` 和 `test_rt_gc.c`，事实块仍写“源码零改动”，并复用了上一轮的 `E48` 数字。验收线只能自己对复核对象重跑 `E48`（clang、gcc），以此为准。
