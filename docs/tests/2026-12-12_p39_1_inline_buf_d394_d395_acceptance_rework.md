# 返工复核报告：T-20261211-p39-1-inline-buf-d394-d395（P39-1 `InlineBuf<T, const N>` + `D394` + `D395`）

- **验收方**：`claude-acceptance`（2026-12-12，返工复核轮）
- **验收对象**：`orch/T-20261211-p39-1-inline-buf-d394-d395` @ `a5da7b3b`（相对 merge-base `eaad6d92` 改动 159 个文件；本轮代码修复提交 `bac071b7`；验收 worktree 起点 `7a6bc889` 只多主控登记 fuzz 种子的一笔文档提交）
- **首轮报告**：[`2026-12-12_p39_1_inline_buf_d394_d395_acceptance.md`](./2026-12-12_p39_1_inline_buf_d394_d395_acceptance.md)（退回返工，F1～F5）
- **基线副本**：`/tmp/jenny_orch_export_oMqs9u`（merge-base，只读）
- **结论**：**已验收**

---

## 1. 门禁事实（主控在导出副本上实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | 通过 50 / 50（复用 PREFLIGHT `bac071b7` 实测；`E16x` 本次实跑：3332 条 × 2 遍 + CLI 壳 16 条差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `S=100 F=42 T=5 R=214 W=163 K=33(+1) G=13`（与首轮相同，返工零新增补丁指标） |
| `impact_scan` | 可比文件 9398 个，预测外变化 0 处 |
| 新种子 fuzz | `805380003`：健全性缺陷 0 / 0、GC 审计缺陷 0、R5b 0；`805380004`（`--gc-fault`）：同上全 0 |
| `formal_check` | 复用 `bac071b7`：`--mode lean` X1–X5 ✅ |
| 关键分项 | `E9` 通过（含新增 `flow_summary_tests` T68）；`E18` 149 passed；`E49` 19 / 19（新增 T19 = `p39_inline_buf_tests` 9 项）；`E50` `runtimeDiffPassed=77, failed=0` + GCC 档通过；`E42` `formal_lags=0` |

**实施方数字核对**：交接单“完成情况汇总（返工）”与任务日志 §13 所报 `regress 50/50`、`patch_census`、`impact_scan 0`、`E49` T19 9/9、`jrt_tests` 149 与事实块一致；`p39_inline_buf_tests` 9 / 9 本轮在导出副本独立实跑复现。

## 2. 首轮发现逐项复核

| 首轮项 | 返工改动 | 复核实测 | 结论 |
| :--- | :--- | :--- | :--- |
| **F1** truncate 分歧 | `emit_builtin.ts` `_truncate`：`new_len < 0` 报 `BAD_LENGTH`，`new_len >= len` 返回；`R05 §7.5` 与 Skill 同句改为“`new_len < 0` 报 `BAD_LENGTH`，`new_len >= len` 为无操作”；`p39_inline_buf_tests` F1 与 `c99_diff` G5 加 `truncate(10)` | 首轮探针 `h05` 双后端一致返回 10（64 / 32 位）；新增 `rework/r01_truncate_heap.jn`（heap / String 元素）jrt pass、C99 64 / 32 位与 ASan/UBSan/LSan 均 `7120`、存活分配 0；撤回 C99 改动 → `p39_inline_buf_tests` `F1_truncate_gt_len_noop` 失败、`c99_diff --filter P39` `failed=1` | ✅ 根本（三处口径与 `slots.jni`、jrt、`R05 §7.1` `Vec.truncate` 一致） |
| **F2** C99 故障路径无锁 | 新增 `compiler/tests/c99/p39_inline_buf_tests.ts`（接入 `E49` T19）：jrt 与 C99 双跑、开 `auditAlloc`，锁满容 `insert`/`try_insert(len+1)` → `INDEX_OUT_OF_BOUNDS`、满容 `push` → `BAD_LENGTH`、`truncate(-1)` → `BAD_LENGTH`、`b[1]` / `b[0..2]` / `b[0..=1]` 越过活长度 → `INDEX_OUT_OF_BOUNDS` | 反转 C99 `_insert` 检查顺序 → `F2_full_insert_oob_before_full` 失败；反转 `_try_insert`（先判满返回 `Full`）→ `F2_full_try_insert_oob_before_full` 失败 | ✅ 锁住 |
| **F3** D394 标签分支无锁 | `jrt_tests` #149 加 `d394_d03_tag_path`；`p39_inline_buf_tests` F3 与 `c99_diff` G5 加同形态 | 撤回 `jrt.ts:2020` 标签分支豁免 → `jrt_tests` 报 `EXCLUSIVE_VIOLATION`（父独占标签…重叠读访问）失败，`p39_inline_buf_tests` F3 失败 | ✅ 锁住 |
| **F4** borrow_cfg 归一化无锁 | `flow_summary_tests` 新增 T68：`selectMethodSig` 与 `builtinSig` 对 `CB<i64, K>`、`(2 + 2)`、`Lim.SZ`、跨模块 `m.K` 命中 `impl<T> CB<T, 4>.mut_touch(mut self)`，`CB<i64, 5>` 返回 `null`；`E0202-N159` 注释改为如实说明基线亦报 `E0202`、对齐由 T68 锁 | 撤回 `borrow_cfg/build.ts:67` `evalConstInt` 归约 → T68 失败（`flow_summary_tests` 退出码 1）；未变异时 T68 通过 | ✅ 锁住 |
| **F5** 故障名 | `R05 §2.2` 改为“不触发 jrt 参考执行预言机故障 `EXCLUSIVE_VIOLATION`” | 条文核对 | ✅ |

## 3. 撤回变异（本轮，`/tmp` 临时副本，测完删除）

| 刀 | 撤回内容 | 跑什么 | 结果 |
| :--- | :--- | :--- | :--- |
| RA | `borrow_cfg/build.ts` `constExprKey` 的 `evalConstInt` 归约 | `tests/sema/flow_summary_tests.ts` | ✅ 变红（T68 FAIL） |
| RB | C99 `_insert` 先判满再判下标 | `tests/c99/p39_inline_buf_tests.ts` | ✅ 变红（8 / 9，`F2_full_insert_oob_before_full`） |
| RC | C99 `_try_insert` 先判满返回 `SlotPut.Full` | 同上 | ✅ 变红（8 / 9，`F2_full_try_insert_oob_before_full`） |
| RD | C99 `_truncate` 恢复 `new_len > len` 报 `BAD_LENGTH` | 同上 + `c99_diff --filter P39` | ✅ 变红（8 / 9 `F1_truncate_gt_len_noop`；`c99_diff` `failed=1`） |
| RE | `jrt.ts:2020` 标签分支契约只读豁免 | `tests/runtime/jrt_tests.ts` + `p39_inline_buf_tests.ts` | ✅ 变红（`d394_d03_tag_path` 报 `EXCLUSIVE_VIOLATION`；`F3_d394_tag_path_split_at_mut` 失败） |

首轮已变红的 MA（宿主载体分支豁免）、MB（`raiseExit` 包裹）、MD（`impl_pat` 归约）对应代码本轮未改动，不重复。

## 4. 留出探针回放（首轮探针在本轮树上重跑）

| 探针 | jrt | C99 64 位 | C99 32 位 |
| :--- | :--- | :--- | :--- |
| `h01_basic` | pass | 11001225 | 11001225 |
| `h03_gc_drop` | pass | 10350 | 10350 |
| `h04_elem_kinds` | pass | 49723496 | 49723496 |
| `h05_truncate_gt_len` | pass | **10**（首轮 `BAD_LENGTH`） | 10 |
| `h06_method_matrix` | pass | 360257911 | 360257911 |
| `h07_gc_hosts_c99` | pass | 150 | 150 |
| `d01_contract_obs` | pass | 51 | 51 |
| `d03_tag_path` | pass | 5 | 5 |
| `k/k01_dispatch` | pass | 906 | 906 |
| `k/k14_eval_forms` | pass | 31 | 31 |
| `k/k09_modules`（`good`） | — | 132 | — |
| `h02` `insert_oob_when_full` / `zero_push` | — | `INDEX_OUT_OF_BOUNDS` / `BAD_LENGTH` | — |
| `rework/r01_truncate_heap`（新增） | pass | 7120（ASan/UBSan/LSan 同；存活分配 0） | 7120 |

五维覆盖与首轮相同（① 本地、② 成员导入与别名 `k09`、③ 模块限定 `m.K`、④ 同名遮蔽成对 `k04`/`k05`、⑤ 配对 `.jni`/`.jn` 与双后端），本轮无新的不一致。

## 5. 修法性质独立判定

| 修复 | 判定 | 依据 |
| :--- | :--- | :--- |
| `P39-1` `InlineBuf` 全栈（含 F1 修正） | **根本** | 内建真值源 `slots.jni` → `builtin-sync`；C99 `_truncate` 与 jrt、`R05 §7.1`/`§7.5`、Skill 口径统一；故障路径由 `E49` T19 双后端锁 |
| `D394` 出口契约纯只读观察豁免 | **根本** | `R05 §2.2` 写明规则（故障名已更正）；jrt 独立计数器 `contractReadDepth`，宿主载体分支与标签分支两处豁免均有锁（`E0106-P33` / `jrt_tests` #149） |
| `D395` 常量泛型实参统一求值 | **根本** | `impl_pat` / `decl_index` / `call_sig` / `solver` / `post_inst` / `gc_cycle_graph` / `borrow_cfg` / `gen` 统一经 `typeQueryContext.evalConstInt`；`decl_check` 侧由语料锁，`borrow_cfg` 侧由 T68 白盒锁 |
| 返工 F2～F5 | 测试 / 文字补正 | 无新增实现分支、无 `TEMP(`、`patch_census` 不变 |

## 6. 台账与提案收尾

- `docs/ledger/compiler.md`：`D394`、`D395` 总览状态改为“已验收”，详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-12_p39_1_inline_buf_d394_d395_acceptance_rework.md）**”。
- `P-39`：本单只落地 `P39-1`（`P39-3` 已于 `FFI-1` 验收，`P39-2` 留待 Wave 2B），在提案卷首最新状态行与提案总表 `P-39` 行末尾追加“→ **本单部分已验收（报告 2026-12-12_p39_1_inline_buf_d394_d395_acceptance_rework.md）**”。
- `docs/plan/todo.md`：相关待办“红牌清零单验收遗留”含 ①`D394`、②`D395` 与本单无关的 ③ `checkRefCtorInnerBoxable` 去重回归锁，③ 未完成，不勾选该行。

## 需留意事项（告知）

1. **`D439` 被本单顺带修好，台账仍开放**：`decl_rules.ts:typeConstExpr` 补 `CastExpr` 后 `D439` 两条探针由内部错误转为接受；`D439` 不在本单点名范围，状态未动，待后续单或波次出口核对关单。
2. **`todo.md` 待办“红牌清零单验收遗留”未勾选**：其中 ①②（`D394` / `D395`）已由本单验收，③ `checkRefCtorInnerBoxable` 同行去重回归锁仍待做。
3. **C99 `InlineBuf` 的 `[0, len)` 前缀扫描在观察上不可区分**：C99 腾空槽一律清零，trace / detach 扫满容量与只扫前缀结果相同（首轮 ME 变异全绿）；“绝不接触未初始化尾部”目前靠清零不变量保证。
4. **D394 豁免范围**：契约求值期间豁免覆盖所有活跃独占标签的只读冲突（含契约里调用的辅助函数体），与第 0 步放行口径一致，只影响 `--unchecked` 非法程序在契约内的运行期检出。
5. 本轮未发现基线既有新缺陷，未新增台账。

## 流程摩擦

无。
