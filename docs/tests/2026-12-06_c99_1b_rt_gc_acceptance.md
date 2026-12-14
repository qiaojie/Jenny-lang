# C99-1b 独立验收报告：`libjenny_rt v1` 双模式 GC 引擎（`RT-08`）与黄金事件流发射器（`rt_golden`）

- **任务：** `T-20261207-c99-1b-rt-gc`（批次 `B-20261207-c99-1-runtime` 第 2 单）
- **验收线：** claude-acceptance（`opus-high`），2026-12-07
- **验收对象：** `32b5f8fb`（`orch/T-20261207-c99-1b-rt-gc`，相对 merge-base `f29723e2` 改动 20 个文件；实现提交 `8b55ce16`，对齐 develop 合并 `204a76cd`）
- **对照基线：** `/tmp/jenny_orch_export_zplK22`（merge-base 只读副本）
- **结论：** **退回返工**（1 处语义偏离 jrt 与规范 + 1 处漏锁；无健全性缺陷，`soundness_defects = 0`）

## 1. 门禁事实（主控代跑，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --only E19,E37,E43,E48` | 4 / 4 通过（E19 tsc 0 错误；E37 src 16 项登记一致；E43 25 文件 0 违规；E48 16 / 16） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S=78 F=29 T=5 R=237 W=123 K=47 G=12`（与实施日志 §3.2 最新实测一致） |
| `impact_scan` | 可比 8367 个文件，预测外变化 0 处 |
| 新种子 `fuzz` / `formal_check` | 未跑（改动未触及 `compiler/src`、`compiler/runtime`、`library`、`formal/`） |

**人工决策 Q1 补记：** PREFLIGHT 1800 s 超时根因是 develop `1df710c1` 带入的 C-4 静态 900 档深链探针（`D393`），与本单改动无关；用户已拍板 `retry`，本轮主控事实块即 retry 后的结果，无异常项。

## 2. 实施方数字核对（铁律 7）

| 自报项 | 验收线复现 | 结论 |
| :--- | :--- | :--- |
| `E48` clang 16 / 16 | 在验收 worktree 上 `node compiler/tests/c99_rt/run_tests.ts` 得 16 / 16（clang，25.4 s） | ✅ 一致 |
| `E48` gcc 16 / 16 | `JENNY_CC=gcc` 得 16 / 16 | ✅ 一致 |
| 撤回变异 `M2` 变红 `test_rt_gc.c:666 _caught == 1` | 在 `/tmp` 副本复演：同一断言变红（64/32 位、ASan 三档） | ✅ 一致 |
| 撤回变异 `M4` 变红 `test_rt_gc.c:1156` | 复演：同一断言变红 | ✅ 一致 |
| `patch_census` / `impact_scan` | 与主控事实块一致 | ✅ |

`M1`、`M3a`、`M3b` 未复演（事实块和日志写得一致，且本轮已另做 5 刀独立变异）。

## 3. 留出探针（`docs/design/archive/v0.2-acceptance-probes/2026-12-06_c99_1b_rt_gc_probes/`）

C 运行期单的“五维”按验收 SOP §3 的工具类口径，映射为**规模 / 栈深、模式档位、故障注入次序、跨域边界、输出编码**五类环境边界。每格都在单独进程里跑，栈限制为 `ulimit -s 256`（256 KiB）。夹具与类型表独立编写，不复用 `test_rt_gc.c`。

| 格 | 构造 | 档位 | clang | gcc |
| :---: | :--- | :---: | :---: | :---: |
| `H01` | 20 万节点深链 rc 归零（256 KiB 小栈） | M1 / M2 / M3 | ✅✅✅ | ✅✅✅ |
| `H02` | 20 万节点强环收集 + 20 万节点根可达线性链深标记（小栈），`marked_count == 200000`、`collected == 200000` | M3 | ✅ | ✅ |
| `H03` | 20 万节点强环 + 2 环下游挂 20 万节点非环链，在域退出第 5 步跑 Tarjan（小栈）：`cycle_component_count == 2`、残留 0、`in_teardown == 0` | M2 | ✅ | ✅ |
| `H04a` | 运行期 `collect_cycles` 清扫中，终结器 `new gc` 后立即释放 | M3 | ✅ | ✅ |
| **`H04b`** | **域退出第 5 步（已封闭）清扫 rc_only 残余环时，终结器 `new gc`** | **M2** | **❌ abort** | **❌ abort** |
| `H05a` | 清扫期首次可恢复故障：三元环全部完成原生 teardown，原故障上抛，`in_teardown` 复位 | M3（含 ASan） | ✅ | ✅ |
| `H05b` | 清扫期两个白对象各故障一次，升格 `FAULT_DURING_TEARDOWN`，`escalated_from` 为原码 | M3（含 ASan） | ✅ | ✅ |
| `H06` | 弱引用 C15：失效与失效相等、null 与失效对称相等、失效与存活不等、槽复用后旧弱引用不复活 | M1 / M2 / M3（含 ASan） | ✅ | ✅ |
| `H07` | HandleTable 持强 `gc` 形成跨界环：运行期收集白集为 0（保活），域退出第 2.1 步解环后残留 0、`claimed_full_cleanup`，M2 不误报 `GC_CYCLE_LEAK_DETECTED` | M2 / M3（含 ASan） | ✅ | ✅ |
| `H10` | 域退出第 2.1 步首次可恢复故障，`out_report == NULL` 时上抛原故障码（不误升格），`in_teardown == 0` | M2 / M3 | ✅ | ✅ |
| `H08` | 黄金流 `unit` / `site` 含 `"`、`\`、`\t\n\r\b\f`、`\x01`/`\x02`/`\x1f`、`\x7f`、中文：`serializeGoldenStream` 逐字节相等、`seq` 连续、零 `0x` 地址 | M3 golden | ✅ | ✅ |
| `H09` | 用不带 `-g` 的 `nm` 查 `rt_gc.o`：M0 目标文件 0 个符号；M1 无 tarjan / sweep / mark / shadow / comp / collect / debug_live / audit / white；M2 无 shadow / comp_link / collect_cycles / audit；M3 无 Tarjan；`GOLDEN_STREAM=0` 时 `rt_golden.o` 0 个符号 | M0–M3 | ✅ | ✅ |

合计：两种编译器下各 21 格中 20 格通过，`H08`、`H09` 通过；**`H04b` 红**。

### 3.1 `H04b` 根因与依据（本单引入，非健全性问题，偏离 jrt 判定）

- **现象：** `MODE=2` 域退出到第 5 步时，残余强环在 Tarjan 报告后进入拆边与原生 teardown。若某个白对象里不含 `gc` 的字段类型钩子分配 `gc`，`gc_alloc_impl` 在 `runtime/c99/rt_gc.c:493` 判定 `g_gc.closed || g_gc.sealed` 成立，打印 `internal error: gc alloc on closed/sealed domain` 后 `abort()`（rc=134）。
- **规范：** `R13 §4.2`（第 224 行）写明“析构循环期间置 `in_finalizer = 1`，**其中的托管分配不触发收集**”；`R13 §9` 第 6 条写明终结期用户钩子可以有副作用，“**分配受 `in_finalizer` 约束不重入触发收集**”。两处都允许终结期分配，只限制不触发收集。`R13 §10` 第 4 步和 `RT-Vol.4 §4` 第 4 步列出的封闭对象只有句柄操作、`@tls static` 和 `FiberLocal`，**不包括 `gc` 分配**。
- **jrt 判定基准：** `compiler/runtime/gc_rt.ts` 中 `gcAlloc` 只在 `domain.closed` 时报错，`sealed` 不拒；`gcShadowPush`、`gcCompLink` 也不检查 `sealed`。C 实现在这三处（`rt_gc.c:493`、`:1504`、`:1581`）都额外拦截 `sealed`，与 jrt 不一致。
- **可达性：** v0.2 合法程序在 `rc_only` Debug 模式下可以触发：泄漏的强环成员里有一个不含 `gc` 的字段类型，其 `drop` 钩子里 `new gc`。到 `C99-3` 差分时，jrt 正常结束，C99 会 abort。`cyclic` 模式下 v0.2 第 5 步白集为空（`R13 §10` 第 5 步说明残余只来自 v0.4 `@tls`），影子栈和复合根两处暂时走不到，但同属一个口径。
- **来由说明（自我更正）：** 本单第 0 步核对补充“【状态单一真值源】”一条里，验收线把“封闭后 gc 分配、根登记失败关闭”举为 `dom->sealed` 门控的例子，实施方照此实现。经本轮对照规范原文和 jrt，这个例子超出了规范：规范没有“封闭后禁止 `gc` 分配 / 根登记”这条规则。按铁律 1，以规范为准，**撤回该例子**。“句柄状态只由 `rt_handle.c` 的 `g_htab.state` 决定”这条要求不变。
- **基线对照：** merge-base 上没有 `rt_gc.c`，这个问题由本单引入。它是“失败关闭过度”，没有内存或类型健全性风险，不计入 `soundness_defects`。

### 3.2 撤回变异发现的漏锁（V5）

撤回 `__jn_gc_domain_teardown` 末尾“恢复本轮抬升的 `in_teardown`”一行（`rt_gc.c:2226`，改成空操作）后，`E48` **16 / 16 仍然全绿**。原因：现有用例只在 `--strict-gc-cycles`（无首次故障）路径断言 `in_teardown == 0`；有首次故障的 `A13-R*` 用例都传 `&rep`，不走 `out_report == NULL` 的上抛路径，下一用例开头的 `reset` 又把残留清零了。留出格 `H10` 在实现上通过；但对同一变异体，`H10` 在 M2 和 M3 都变红，报 `FATAL FAULT_DURING_TEARDOWN`，即原故障被误升格。这正是第 0 步核对补充第 3 条“最终触发拦截时 `in_teardown` 必须已经恢复为 0”要锁住的行为，`E48` 需要补这条断言。

## 4. 撤回变异（验收线独立 5 刀，`/tmp` 全仓副本，测后删除）

| 刀 | 落点与改动 | `E48` 结果 | 结论 |
| :---: | :--- | :--- | :---: |
| `V1` | `rt_gc.c:1110` `gc_sweep_detach_slot_cb`：去掉存活出边的 `thdr->rc--` | 红：`test_rt_gc.c:769 surv rc==2 期望 1`、`:897 live_g1`（M3 64/32 位） | ✅ |
| `V2` | `rt_gc.c:652` `__jn_gc_release`：去掉归零时的弱项失效 | 红：`test_rt_gc.c:610 fresh.entry_idx`（M1/M2/M3） | ✅ |
| `V3` | `rt_gc.c:1462` Tarjan：去掉单节点自环判定 | 红：`test_rt_gc.c:1156 cycle_component_count == 2u`（M2 64/32/ASan） | ✅ |
| `V4` | `rt_golden.c` `gc_release` 事件交换 `objId` / `rcAfter` 键序 | 红：`golden_verify` 逐字节不一致（M3、M2 两档） | ✅ |
| **`V5`** | `rt_gc.c:2226` 去掉域退出末尾的 `in_teardown` 复位 | **16 / 16 全绿** | ❌ **漏锁**（留出格 `H10` 变红，见 §3.2） |

## 5. 修法性质独立判定

| 改动 | 判定 | 唯一定义处 |
| :--- | :--- | :--- |
| `rt_gc.{h,c}` 公共核（rc / 弱侧表 / KA-KB / destroy_queue / P-40 哈希） | 根本 | `rt_gc.c` 公共核 API（对齐 `gc_rt.ts` `gcRetain` / `gcRelease` / `gcEnterGuard`） |
| `cyclic` 影子栈、复合根、显式工作栈、两遍清扫、7 步域退出 | 根本；**`sealed` 门控分配和根登记那一处偏离规范与 jrt（§3.1）** | `gc_run_two_pass_sweep_on_whites`、`__jn_gc_domain_teardown` |
| `rc_only` Debug 非递归 Tarjan + 延迟拦截 | 根本 | `gc_rc_only_detect_and_report_cycles` |
| `rt_golden.{h,c}` 13 类事件 | 根本（逐字节对齐 `serializeGoldenStream`） | `rt_golden.c` |
| `rt_core` `jn_step_trap_t` / `fatal_reset_hook` / `__jn_fault_minor_record` | 根本（单一入口：`__jn_fault_recoverable` 在 `in_teardown > 0` 时统一升格） | `rt_core.c` |
| `rt_handle` 逐项续点（`__jn_handle_table_destroy` 委托 `destroy_item_step`） | 根本（无平行实现） | `__jn_handle_table_destroy_item_step` |
| `__jn_gc_free_residual_obj_for_test` 等 `_for_test` 钩子 | 测试专用，只在 `JENNY_RT_TEST_FATAL_TRAP` 下编译，`prod_all` 零符号（第 0 步补充认可） | `rt_gc.c` 末段 |

`patch_census` 与基准无差异（`T=5` 不变），本单没有新增 `TEMP(Txx)`。

## 6. 台账

本单结论为退回返工，按规定**不追加**已验收轨迹。交接单写明“无前端缺陷台账”，`D332` 已在前序单关闭，本单不改台账。本轮没有发现基线既有缺陷，因此没有新登记。

## 7. 返工清单

1. **（`local_fix`）去掉 `sealed` 对 GC 侧分配和根登记的门控，与 jrt 对齐。** `rt_gc.c` 的 `gc_alloc_impl`（`:493`）、`__jn_gc_shadow_push`（`:1504`）、`__jn_gc_comp_link`（`:1581`）只在 `g_gc.closed` 时失败关闭，`sealed` 不再拒绝；`g_gc.sealed` 只保留为第 4 步状态记录。依据是 `R13 §4.2`（第 224 行）、`§9` 第 6 条、`§10` 第 4 步的封闭清单，以及 `gc_rt.ts` 中 `gcAlloc`、`gcShadowPush`、`gcCompLink` 只检查 `closed`。同步修改任务日志设计卡 `FC-1` 的措辞，注明第 0 步补充中“封闭后 gc 分配、根登记失败关闭”这个例子已由验收线撤回。
2. **（`test_gap`）在 `test_rt_gc.c` 补锁定用例：**
   - (a) `MODE=2` 残余强环的成员在第 5 步原生 teardown 里 `new gc` 后释放：域退出正常完成，残留 0，`live_allocs == 0`；`MODE=3` 用运行期收集的同构格（已有 `t1->alloc_gc_in_drop`）保留即可。
   - (b) 域退出第 2.1 步（或第 5 步）首次可恢复故障，`out_report == NULL` 时上抛**原故障码**（可恢复级，不是 `FAULT_DURING_TEARDOWN`），且返回后 `in_teardown == 0`；`MODE=2` 和 `MODE=3` 各一格。
   - 对两条各做一刀撤回变异并写入日志：恢复 `sealed` 门控时 (a) 变红；去掉 `rt_gc.c` 域退出末尾 `in_teardown` 复位时 (b) 变红。
3. 返工后重跑 `E48`（clang 与 gcc），并在日志 `## 完成情况汇总` 更新实测数字。

## 需留意事项（告知）

1. 第 0 步核对补充“【状态单一真值源】”中，验收线举的“封闭后 gc 分配、根登记失败关闭”例子与 `R13 §4.2`、`§9` 第 6 条、`§10` 第 4 步以及 jrt 不一致，本报告已撤回（§3.1）。`dom->sealed` 不再门控 GC 侧操作。
2. `E48` 的 `MODE=1` 符号门禁 `nm -g` 只能看到全局符号，禁止名单里的 `tarjan`、`sweep` 对 `static` 函数不起作用。留出格 `H09` 用不带 `-g` 的 `nm` 扫目标文件，确认当前实现确实零残留；这项覆盖面提醒留给后续单酌情把 `E48` 改为扫 `.o`。
3. Windows `i686-pc-windows-msvc` 32 位档仍待 Windows 宿主复验（实施方已告知，本轮未复验）。
4. PREFLIGHT 超时（决策 Q1）根因在 develop 侧 `D393` 静态深链探针，与本单无关。本报告的留出探针目录里没有 `.jn` 大文件，不会加重 `impact_scan` 负担。

## 流程摩擦

无。
