# 切片 C-4（显式工作栈根治 `D139`、性能/补丁指标实测与切片 C 收官）独立验收报告

- **任务**：`T-20261205-slice-c-4-explicit-stack-perf`（批次 `B-20261205-slice-c-solver` 第 4 / 4 单）
- **验收线**：`claude-acceptance`（2026-12-07）
- **验收对象**：`85e73021`（相对 merge-base `2b3969a7` 改动 18 个文件；最终代码提交 `3c7dd440`，其后只有日志、交接单与编排文档）
- **基线副本**：`/tmp/jenny_orch_export_2r48dI`（merge-base `2b3969a7`，只读）
- **交接单**：[`T-20261205-slice-c-4-explicit-stack-perf.md`](../handoff/T-20261205-slice-c-4-explicit-stack-perf.md)；**任务日志**：[`T-20261205-slice-c-4-explicit-stack-perf.md`](../log/tasks/T-20261205-slice-c-4-explicit-stack-perf.md)
- **留出探针**：[`2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/)
- **结论**：**已验收**（附 1 条新登记结构债 `D393`，非本单范围、不阻塞 `D139` 关闭）

---

## 1. 门禁事实（主控代跑，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | 47/47 通过（`E47` 46 项、`E36` `typeOf` 297,687 次 / 写入冲突 0 / 不稳定 4,831、`E38` 3/3、`E16` 3,127/3,127、`E16x` 差异 0） |
| `regress --catalog` | 一致 |
| `patch_census`（对 merge-base） | S 78 / F 29 / T 5 / R 237（-6） / W 123（-4） / K 47 / G 12 |
| `impact_scan` | 可比文件 8,354 个，预测外变化 0 处 |
| 新种子 `fuzz` | 种子 `464971010`：健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未触发（未触及 `formal/` 触发路径） |
| `probes_script` | 无 |

## 2. 实测核对（铁律 7）

| 实施方所报 | 验收线复核 | 结论 |
| :--- | :--- | :--- |
| `decl_check` 经 `coreOf` 可检上限 2,905 项，2,906 项爆于 `core/lower.ts:59` | 自建 `decl_only.ts` 实测：`add_2905` 0 诊断（297ms），`add_2906` `RangeError` 于 `core/lower.ts:59:20` | ✅ 精确复现 |
| 端到端 CLI 上限 946 项，947 项爆于下游 `ownership_checker.ts` | `cli_946` 零诊断通过，`cli_947` `RangeError` | ✅ 精确复现 |
| `patch_census` 终值 S 78 / F 29 / T 5 / R 237 / W 123 / K 47 / G 12 | 与主控事实块逐列一致 | ✅ |
| `E47` 46/46、`E36` 297,687 / 4,831 / 冲突 0 | 与主控事实块一致 | ✅ |
| `E38` 本单下降（B.7 表） | 本机单次抽跑：本单 `opt16`/`add500`/`meth400` CPU 1.06s / 1.28s / 1.36s；merge-base（`C-3` 终态）1.11s / 1.98s / 3.47s。方向与日志一致（日志对照的是切片 C 前 `be348aa6`，绝对值不同口径） | ✅ 方向一致 |
| `spec_corpus --strict` 与 `ty_audit` 墙钟 / 峰值 RSS（B.7 (b)(c)） | 未复跑（耗时大、属实施方双导出副本实测；与主控 `E16`/`E36` 计数一致） | 采信，未独立复核 |
| `solver_diff` 13,071 单元 0 差异、`M4-1`/`M4-2` 变红 | 未复跑 `solver_diff`；撤回变异另做 4 刀（§4） | 采信 + 独立变异 |

## 3. 修法性质独立判定

| 修复 | 规则唯一定义处 | 判定 |
| :--- | :--- | :--- |
| `check.ts` `runCheckStack` + `checkBinaryExprRules`/`checkRulesAt` 的 `rules`/`check`/`post` 三类工作帧 | 规则仍只在 `checkBinaryExprRules`/`checkRulesAt`/`checkNodeStep` 一处；原先“先递归左右、后做后置校验”的顺序改成“压 post 帧 → 压右 → 压左”，LIFO 保持原深度优先次序；`check` 帧的 `wrapPending` 复刻了 `checkWithDiscard` 的 `pendingUnprovable` 分层结算 | **根本** |
| `solver.ts` `collectIter`（去 `depth > 24`） | 左脊沿 `work` 栈下降、`binary_left`/`binary_right` 帧自底向上合流 | **根本** |
| `synth.ts` `synthSettled` 左脊自底向上 + `inSettleExtent` 生命周期 `synthMemo` + 单脊 `probeSpineMemo` | 求值仍在 `synthRaw` 唯一处；记忆只是缓存，生命周期限于单次 `inSettleExtent`，探阶段不写 `synthMemo`；`E37` 未新增模块级状态（字段挂在 `dc.state`） | **根本**（附观察 §6 第 2 条） |
| `settleOptChains` / `isDeferrableLitExpr` / `bindCond` / `litFits` / `literalOnly` / `scalarLiteralOnly` / `literalValued` / `walkTypes` / `walkInstAndOps` / `placeKey` / `probeRef` 显式栈 | 逐个对照基线：遍历顺序与短路语义等价（`literalValued` 先判字面量后拆壳与原 `scalarLiteralOnly` 先判一致） | **根本** |
| `decl_index.ts` 删除无调用方 `resolveAssocBinding` | — | 清理 |

- 新增 `TEMP(Txx)`：0；新增平行旁注表：0；按语法形状特判：0（`synthSpineChild` 是按节点种类取“`synthRaw` 首个求值的直接子节点”，与 `synthRaw` 各分支一一对应，用于预热，不改判定）。
- `patch_census` 对 merge-base：R -6、W -4，其余持平，无补丁增长。

## 4. 撤回变异（`/tmp` 副本，测完已删）

| 刀 | 撤回内容（每刀只动一处） | 结果 |
| :-: | :--- | :--- |
| V1 | `runCheckStack` 调 `checkBinaryExprRules` 时不传工作栈（退回 `checkRules` 递归） | ✅ `E47` #45 变红：`RangeError: Maximum call stack size exceeded`（#44 及以前全绿） |
| V2 | `synthSettled` 关闭左脊迭代（`spine.length >= 2` 分支置假，退回 `synthRaw` 递归） | ✅ `E47` #45 变红：`RangeError` |
| V3 | `literalOnly` 重新加 50 步截断 | ⚪ 存活。补做 10 种可观测形态（`u64 == 60 项字面量链`、反向比较、`u8 <`、`val`/实参/`if` 臂定型、`*(…)`、`o ?? (…)`、`(…) ?? 3`、元组分量）——变异与本单结果全同。原因：基线的 `E0348` 误报来自 `collectExprInfer` 的 `depth > 24`，`literalOnly` 的调用点在截断时都有求解器兜底。判为**等价变异**，不算漏测 |
| V4 | `synthMemo` / 左脊记忆命中时不比 env 身份与尺寸 | ⚪ 存活（`E47`、`spec_corpus` 3,127/3,127、M 组探针全同）。分析：Jenny 禁止遮蔽（`E0316`/`E0317`），窄化只写后续节点可见的 env，同一节点在同一 `inSettleExtent` 内换 env 再求值时类型不变，因此 env 身份检查目前是纵深防御、无可观测行为。判为**近似等价变异**，记观察 §6 第 2 条 |
| V5（作废） | `collectIter` 在压 `binary_left` 前额外递归收集左子树（仿设计卡 `M4-1`） | 指数级重复收集导致 OOM（`E47` #45 进程崩溃），不是精准变红，不计；设计卡 `M4-1`/`M4-2` 以实施方日志 §4.2 与本表 V1/V2 为准 |

## 5. 五维留出探针

探针目录：[`2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_4_explicit_stack_perf_acceptance_probes/)。`gen_probes.mjs` 生成深链两档（`N=300` 基线 CLI 可跑；`N=900` 超过基线 CLI 上限 544）；`run_probes.sh <待验根> <基线根>` 走 CLI 两侧对照；`decl_only.ts <树根> <文件…>` 只跑 `checkDeclRules`，把 `decl_check` 与下游递归分开。

> 计数口径：`run_probes.sh` 按“码集合 + 汇总行条数”输出——超长源码行渲染时下划线行被截断，按行数码会失真（`d06` 曾显示本单 35 条、基线 20 条，实际两侧都是 300 条且位置逐条一致）。
>
> 运行耗时提醒：`d02`/`d03`/`d17` 的 900 档在本单上各需 3～16 分钟（见 §6 第 1 条 `D393`），全量重跑约 25 分钟。

### 5.1 深链（CLI 两侧对照 + `decl_only`）

| 探针 | 维度 | 期望 | 本单（CLI） | 基线（CLI） | `decl_only` 本单 / 基线（900 档） |
| :--- | :-: | :--- | :--- | :--- | :--- |
| `d01_add_str_leaf` 300/900 | 1 | 拒绝 | `E0345` / `E0345` | `E0345` / `RangeError` | `E0345` / `E0345` |
| `d02_lit_float_in_i32` 300/900 | 1 | 拒绝 | `E0313` / `E0313` | `E0313` / `RangeError` | `E0313`（227s）/ `E0313`（3.8s） |
| `d03_lit_u8_overflow` 300/900 | 1 | 拒绝 `E0313` | `E0313` / `E0313` | `E0313` / `RangeError` | `E0313`（191s）/ `E0313`（3.8s） |
| `d04_and_narrow_ok` 300/900 | 1 | 接受 | 0 / `RangeError`（下游 `ownership_checker.ts:5347`） | 0 / `RangeError` | 0 / `RangeError`（基线 `synth.ts:466`） |
| `d05_and_narrow_wrong` 300/900 | 1 | 拒绝 | `E0339` / `RangeError`（下游） | `E0339` / `RangeError` | `E0339` / `RangeError`（基线 `synth.ts`） |
| `d06_or_no_narrow` 300/900 | 1 | 拒绝 | `E0339`×300 / `RangeError`（下游） | `E0339`×300（300 个位置逐条一致） / `RangeError` | `E0339`×900 / `E0339`×900 |
| `d07_shift_overflow` 300/900 | 1 | 拒绝 `E0313` | `E0313` / `E0313` | `E0313` / `RangeError` | `E0313` / `E0313` |
| `d08_unary_not` 300/900 | 1 | 拒绝 | `E0345` / `E0345` | `E0345` / `RangeError` | `E0345` / `RangeError`（基线 `synth.ts`） |
| `d09_neg_deref_mix` 300/900 | 1 | 接受 | 0 / 0 | 0 / `RangeError` | 0 / 0 |
| `d10_member_import_ok` 300/900 | 2、3 | 接受 | 0 / 0 | 0 / `RangeError` | — |
| `d11_member_import_bad` 300/900 | 2、3 | 拒绝 | `E0347` / `E0347` | `E0347` / `RangeError` | — |
| `d12_module_qual_ok` 300/900 | 3 | 接受 | 0 / 0 | 0 / `RangeError` | — |
| `d13_module_qual_bad` 300/900 | 3 | 拒绝 | `E0347` / `E0347` | `E0347` / `RangeError` | — |
| `d14_shadow_param` 300/900 | 4 | 与 `d15` 同构 | `E0316`（形参遮蔽同名函数，语言禁遮蔽） / `E0316` | `E0316` / `RangeError` | 0 / 0（`E0316` 由下游报） |
| `d15_renamed_param` 300/900 | 4 | 接受 | 0 / 0 | 0 / `RangeError` | 0 / 0 |
| `d16_field_chain_narrowed` 300/900 | 4 | 接受（`hasNarrowedPath` 不得跳过窄化键） | 0 / 0 | 0 / `RangeError` | 0 / 0 |
| `d17_field_chain_unnarrowed` 300/900 | 4 | 拒绝 | `E0345` / `E0345` | `E0345` / `RangeError` | `E0345`×900（951s）/ `E0345`×900（127s） |
| `p_pair` 300/900（`.jni`+`.jn` 方法链） | 5 | 接受 | 0 / `RangeError`（下游 `borrow_cfg/types.ts`） | 0 / `RangeError` | — |
| `p_pairbad` 300/900（链尾未声明方法） | 5 | 拒绝 | `E0339` / `RangeError`（下游） | `E0339` / `RangeError` | — |

结论：300 档两侧逐条一致；900 档本单 `decl_check` 全部不爆栈且判定与 300 档一致，剩余 `RangeError` 均在下游 `ownership_checker.ts` / `borrow_cfg`（交接单 §2 第 1 条明确不改，日志已如实记录）。

### 5.2 记忆缓存对抗（`synthMemo` / `probeSpineMemo`）

| 探针 | 构造 | 期望 | 本单 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| `m01` | 方法链首个实参是两臂不同型 `if` | 拒绝 | `E0345` | `E0345` |
| `m02` | 方法链实参 `o ?? "x"` | 拒绝 | `E0345` | `E0345` |
| `m03` | 泛型方法链（实参先探后定）实参两臂不同型 | 拒绝 | `E0345` | `E0345` |
| `m04` | 泛型方法链实参 `o ?? "x"` | 拒绝 | `E0345` | `E0345` |
| `m05` | 加法左脊上泛型调用实参 `o ?? "x"` | 拒绝 | `E0345` | `E0345` |
| `m06` | `guard` 原位窄化同一块 env（尺寸不变）（实跑） | 接受，返回 5 | 0 诊断，`jrt` pass | 同 |
| `m07` | `guard` 之前的使用不得被窄化倒灌 | 拒绝 | `E0339` | `E0339` |
| `m08` / `m09` | 同块遮蔽改型 / 不改型 | 语言禁遮蔽 | `E0317`(+`E0339`) / `E0317` | 同 |
| `m10` | `if` 臂内 `guard` 后块尾（实跑） | 接受，返回 7 | 0 诊断，`jrt` pass | 同 |
| `m11` | `&&` 链字段路径窄化（实跑） | 接受，返回 1 | 0 诊断，`jrt` pass | 同 |
| `m12` | `while` 条件窄化只在体内可见 | 拒绝 | `E0339` | `E0339` |
| `m13` | 40 项混合链期望 `u8` 末位 256 | 拒绝 `E0313` | `E0313` | `E0313` |

另：基线 `depth > 24` 截断导致的误报在本单已消除（`val x: u64 = <60 项字面量链>`、实参位、`if` 臂、`o ?? (<60 项>)`、元组分量：基线 `E0348`，本单 0 诊断）。

## 6. 需留意事项（告知）

1. **新登记 [`D393`](../ledger/compiler.md#d393)（⚪ 结构债，开放）：纯字面量深链与带错深链检查耗时超线性。** 左深链每一层二元节点各自新开求解并重新收集整棵左子树，收集叶子时对推不出 / 已报错的子树不进 `synthMemo`，整体约三次方。实测（只跑 `checkDeclRules`）：`d03` 900 项 191s（merge-base 3.8s），`d02` 900 项 227s（3.8s）；不带错的纯字面量链 200 项 1.6s；带错字段链 `d17` 900 项 951s（基线 127s，基线本身已超线性）。判断：逐层重解是 C-2/C-3 既有结构；纯字面量链在基线被 `depth > 24` 截断掩盖（快但误报 `E0348`），本单按交接单去截断后显形。结论均与基线一致，不是健全性问题，不影响 `D139` 关闭（交接单目标 `a + … + a` ≥ 2,000 项、`E38` 下降均达成）。日志里“消除 $O(N^2)$ 重复求值”只对合法的变量链、方法链、字段链成立，不覆盖这两类。建议在推导引擎后续单按设计卡 §3.7“按语句一次求解”的原意收敛，并补纯字面量深链、带错深链两条 `E38` 型耗时探针。
2. **记忆缓存命中只靠 env 身份 + 尺寸判有效（观察，不登记）**：`synthMemo` 在同一 `inSettleExtent` 内跨语句存活；若将来引入“同一 env 原位改写已有键后再对同一节点求值”的路径（例如放开遮蔽或在原 env 上撤销窄化），尺寸不变的改写会命中旧值。现行语言禁遮蔽、窄化只作用于后续节点，撤回变异 V4 证实当前无可观测影响。改动 `bindCond`/遮蔽规则时需复核。
3. **端到端 CLI 深度上限仍受下游约束**：`&&` 链 900 项、方法链 900 层在 `ownership_checker.ts` / `borrow_cfg/types.ts` 爆栈（基线同），`decl_check` 自身不爆；交接单 §2 第 1 条明确不在本单范围，日志已记录。
4. **门禁覆盖面**：`E38` 三个探针都是合法程序，覆盖不到第 1 条的纯字面量链与报错路径。
5. **台账与待办收尾**：`D139` 追加“已验收（根本）”，总览改“已验收”；切片 C 9 条台账（`D41`/`D139`/`D282`/`D308`/`D327`/`D331`/`D347`/`D348`/`D349`）均已验收；`docs/plan/todo.md` 勾选切片 C 三处对应待办（并行代码轨摘要行、§3 主条目、串行批次行）。

## 7. 流程摩擦

无。

## 8. 结论

- **结论：已验收。** `D139` 根本修复（显式堆工作栈，`decl_check` 不再依赖 JS 调用栈深度），撤回变异 V1/V2 精准变红，五维探针 300 档两侧一致、900 档 `decl_check` 全部不爆栈，实施方核心数字精确复现，零补丁增长、零 `TEMP`。范围外新登记 `D393`（性能结构债）不阻塞。
- `metrics.soundness_defects = 0`。
