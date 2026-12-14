# 返工复核报告：`T-20261205-slice-c-3-single-pass-inst`（切片 C-3：单趟实例化、退役 `D41` 四张归并表）

- **验收线：** `claude-acceptance`（返工复核，第 1 轮返工后）
- **日期：** 2026-12-07（报告名沿用编排提示词指定的 `2026-12-06_…_rework.md`）
- **待验提交：** `ef599791`（编译器末次改动 `3b11b41f`；相对 merge-base `e5a752f3` 改动 90 个文件，其中本轮相对首轮验收提交 `0c70ca3e` 的编译器增量为 13 个文件）
- **首轮报告：** [`2026-12-06_slice_c_3_single_pass_inst_acceptance.md`](./2026-12-06_slice_c_3_single_pass_inst_acceptance.md)
- **留出探针：** 首轮 54 个（[`2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-06_slice_c_3_single_pass_inst_acceptance_probes/)）+ 本轮新增 8 个（`rework/r01`–`r08`）
- **结论：** **已验收**（`PASS_WITH_NOTES`）：首轮 3 项返工全部落实并被测试锁住；本单健全性缺陷 0；另登记基线既有 `D392`（见 §5）

---

## 1. 事实层（直接采用主控实测事实块，未重跑）

| 指标 | 主控实测（`ef599791`） |
| :--- | :--- |
| `regress --full --fast` | 47 / 47 通过（`E16` 3127/3127，`E47` 44 项，`E36` 冲突 0，`E38` 3 个探针都在阈值内） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S 78 / F 29 / T 5（-4） / R 243（-19） / W 127 / K 47 / G 12`（返工零新增） |
| `impact_scan` | 可比文件 8279 个，预测外变化 0 |
| 新种子 fuzz | 种子 `464971008`，健全性缺陷 0（内存）/ 0（类型），GC 审计 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

核对实施方自报（日志 §7.3）：`regress` 47/47、`E16` 3127/3127、`E47` 44/44、`impact_scan` 0、`patch_census` 与事实块一致。`git grep -nE 'isForeignPlaceholder|hasForeignPlaceholder' compiler/src/` 本线复核 **0** 处；`D41` 门禁检索仍为 0。

## 2. 返工项逐项核对

| 首轮返工项 | 实施方修法（提交） | 复核 | 性质 |
| :-- | :-- | :-- | :-- |
| 1. `D347` 同名形参漏网（`c12`） | `de5e3827`：删除按名字判断的 `isForeignPlaceholder`/`hasForeignPlaceholder`（含 `operators.ts` 内联版与 `instantiateSig` 两处过滤），改由 `instantiateSig` 返回的 `undet` 掩码经 `context.ts` `retUsesUndet` / `isBareUndetParam` 在 `call_sig.ts`、`operators.ts` `memberCallSig` 各泛型分支产出 `SigResult.retHasUndet`，`synth.ts`、`check.ts`（`leafCompat`、`checkBinaryCompat` `isUndetCall`/`peerCallTy`、`CallExpr` 提交 `e.ty`）统一按掩码拦截 | `c12` 由 0 诊断改为 1 条 `E0345`；`c14`/`c16` 不再误报 `E0339`、只报 `E0345`；`c13`/`c15` 对照不变；合法对照 `c07`/`c17`/`c19` 实跑 pass | **根本**（按设计卡 `FC-5` 以未定掩码判定，去掉名字特判） |
| 2. 泛型函数作值分支漏测 | 新增 `E0345-N438`（语句位 `gid`）、`N439`（`val g = gid`）、`N440`（`std.mem.replace` 语句位）、`P125`（`std.mem.replace` 进 fn 期望位实跑） | 撤回变异 ME1/ME2 精准变红（§3） | 补锁 |
| 3. `null == id(null)` 顺序级联 `E0312` | `check.ts` 比较分支 `lOperand`：右侧为未定泛型调用时左侧字面量同样免报 | `c01` 由 `E0312`×1 + `E0345`×2 改为 `E0345`×2；新增 `E0345-N441` 与 `E47` #44 锁住 | 根本 |
| 附带 `bd30abe1` | `BumpArena` 泛型方法分支恢复为首轮写法（不产出 `retHasUndet`） | 与 merge-base 一致（该分支基线也不记未定），修 `impact_scan` 检出的 `h02_slice`/`h06_arena` 回归 | 回退到基线口径，非新补丁 |
| 附带 `9d84a6fb` + `3b11b41f` | `BinaryExpr` 规则检查整块抽成 `checkBinaryExprRules`，`checkRules` 在 `shellOf(e) === null` 时直分派（`checkRulesAt` 内 `case "BinaryExpr"` 同样转调） | 逐行对照首轮 `case "BinaryExpr"` 块：除本轮 `isUndetCall`/`lOperand` 改动外文本一致；`checkRulesAt` 在 `switch` 前只有 `okWant` + `shellOf` 两步，直分派已带 `okWant` 与 `shellOf` 守卫，等价；`E38` 左深 500 层通过，探针 `rework/r05`（16 层左深 + `??` 壳）实跑 pass | 根本（降栈帧，不改语义） |

## 3. 撤回变异（`/tmp` 全仓副本，逐刀单改，测完已删除）

| 编号 | 撤回内容 | 运行 | 结果 |
| :-: | :-- | :-- | :-- |
| MR1 | `context.ts` `retUsesUndet` 恒返回 `false` | `spec_corpus --only=E0345` + `E47` | ✅ 变红：`E0345-N433`～`N436`、`N441` 缺 `E0345`，`N437` 缺 `E0345` 多 `E0339`；`E47` 失败 |
| ME1 | `check.ts` `IdentExpr` 泛型函数作值 `E0345` 注释 | `spec_corpus --only=E0345` | ✅ 变红：`N438` 缺 `E0345`、`N439` 只剩 `E0311` |
| ME2 | `check.ts` `FieldExpr` `modFnOf` 分支 `E0345` 注释 | 同上 | ✅ 变红：`N440` 缺 `E0345` |
| MR3 | `check.ts` `lOperand` 去掉对称免报 | `spec_corpus --only=E0345-N441` + `E47` | ✅ 变红：`N441` 多 `E0312`；`E47` #44 失败 |

首轮已精准变红的 MA（`NewExpr` 下推）/ MC（`E0518`）/ MD（`TypeSetLit`）所在代码本轮未改，不重做。与首轮对比：首轮 `D347` 的名字防线单撤全绿，本轮单撤掩码即变红，说明判定已收敛到唯一的掩码入口。

## 4. 留出探针（两树对照：待验树 vs merge-base `e5a752f3`）

首轮 54 个探针全部复跑，结论变化如下（其余与首轮报告 §3 相同）：

| 探针 | 首轮 `0c70ca3e` | 本轮 `ef599791` | 判定 |
| :-- | :-- | :-- | :-- |
| `c01` `null == id(null)` | `E0312`×1 + `E0345`×2 | `E0345`×2 | ✅ |
| `c12` 调用方同名 `T`，`wrap(null) == null` | 0 诊断（误收） | `E0345`×1 | ✅ |
| `c12r` 同上实跑 | 实跑 pass | check 拒绝 | ✅ |
| `c14` 调用方同名 `T`，`wrap(null) == wrap(null)` | `E0339`（理由错） | `E0345`×2 | ✅ |
| `c16` `f1`–`f3` 包进 `g<T>` | `E0339`×2 + `E0345`×4 | `E0345`×3（各函数 1 条，`f2`/`f3` 附 `NULL_ARG_FIX` 提示） | ✅ |
| `c05`/`c06`/`c21` | `E0345`×2 | `E0345`×1（去掉级联） | ✅ 仍拒绝 |
| `c11` `Opt.N == Opt.N` | 0 诊断 | 0 诊断 | 基线既有，首轮已登 `D391`，仍开放 |

本轮新增 `rework/`：

| 探针 | 待验树 | 基线 | 判定 |
| :-- | :-- | :-- | :-- |
| `r01` 未定调用作方法接收者 `mk(null).len()`（含同名 `T` 调用方） | `E0345`×2 | 同 | ✅ `synth` 具名头 `OPAQUE` 占位不致放行 |
| `r02` 未定调用作 `for` 迭代源（同名 `T`） | `E0345` | 同 | ✅ |
| `r03` 未定调用取泛型 / 非泛型字段 | `E0345`×2 | 同 | ✅ |
| `r05` 16 层左深二元链 + `??` 壳 | 0 诊断，实跑 pass | 同 | ✅ |
| `r04` / `r06` `mk(own a)`（`a: K` 进 `T?` 形参） | `E0345` | `E0345` | 基线既有，并入 `D392` |
| **`r07`** 非可空实参进 `T?` 形参、无期望（`wrap(q) == null`、`wrap(q) ?? 0`、`if wrap(q) == null`、`wrap(a) == null` 于 `g<K>`） | `E0345`×3 + `E0348`×3 | **0 诊断** | ⚠️ 误拒，见 §5（首轮 `0c70ca3e` 已报 `E0345`×4） |
| **`r08`** 同形，被调体用 `sizeof<T>()` | `E0345` | 0 诊断、**运行期 `unrunnable`“类型字典 T 求不出 size”** | 证明基线放行靠的是占位字典 |

## 5. 新登记 `D392`（基线既有推断缺口，本单起显形为失败关闭的误拒）

- **现象**：`fn wrap<T>(x: T?) -> T?`，`q: i64`；无期望时 `wrap(q) == null`、`if wrap(q) == null`、`fn fk2<K>(a: K) -> bool { return wrap(a) == null }` 报 `E0345`，`wrap(q) ?? 0`、`(wrap(q) ?? 1) + 1` 报 `E0348`。有期望（`val r: i64? = wrap(q)`）或实参本身可空（`q: i64?`）时正常。
- **根因**：`operators.ts` `instantiateSig` 第 3 步按实参合一时，非可空实参 `i64` 对形参模式 `T?` 不按值提升合一，`T` 留空。merge-base 上这些调用靠与 `D347` 同一个“占位自绑定”（`T := T`）通过检查，`e.inst.call` 带的是占位字典：被调体用到 `T` 的字典即运行期 `unrunnable`（`r08` 实测）。`mk(own a)`（`r06`）在 merge-base 上本就报 `E0345`，说明推断缺口早已存在。
- **与本单关系**：本单按用户 `Q1=A` 关 `D347`、去掉自绑定后，这些写法从“检查放行、运行期失败关闭”变为“编译期拒绝”。方向符合失败关闭；真正的修法是补 `instantiateSig` 可空形参的实参合一，属另一项推断能力，不在本单 `D41`/`D282`/`D308`/`D331`/`D347` 清单内。
- **处置**：领号登记 `D392`（🟡 Minor，开放），不计入本单 `soundness_defects`；`impact_scan` 在 8279 个可比文件（含 `library/`、`benchmarks/`）上预测外变化为 0，现有代码未用到这种写法。`docs/plan/todo.md` 已新增后续待办。

## 6. 台账与待办收尾

- `D41`、`D282`、`D308`、`D331`、`D347`：总览表状态更新为“已验收”，详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 `2026-12-06_slice_c_3_single_pass_inst_acceptance_rework.md`）**”。核对实施方本轮对 `D347` 只追加了“返工补强，待独立验收”一条，未改写既有内容。
- 新登 `D392`（本报告 §5）；`D391` 仍开放（`c11` 复测不变）。
- `docs/plan/todo.md`：本单没有单独的 `- [ ]` 待办行（第 50 行为整个批次，`C-4` 未完成，不勾选）；新增 1 条后续待办（`D391` / `D392`）。
- 本单不落地提案，无提案状态收尾。

## 需留意事项（告知）

1. **新登记 `D392`**：非可空实参进泛型 `T?` 形参、无期望时绑不出 `T`。本单起 `wrap(q) == null` 一类写法由“放行但运行期可能 `unrunnable`”变为编译期 `E0345`/`E0348`，现有代码未受影响（`impact_scan` 预测外 0），建议随切片 C-4 或后续单补 `instantiateSig` 可空形参的实参合一。
2. `D391`（`Opt.N == Opt.N` 零诊断）仍开放，未在本单处理。
3. `BinaryExpr` 规则检查抽成独立函数 `checkBinaryExprRules`（为避开 `E38` 左深 500 层的栈溢出），经逐行对照语义不变；后续改比较 / 算术规则须改这个函数，`checkRulesAt` 中只剩一行转调。
4. `BumpArena` 泛型方法分支仍不产出未定掩码（与 merge-base 一致），该分支的未定 `T` 不走 `D347` 防线，暂无探针命中。
5. 首轮告知项仍有效：模块限定泛型函数名无期望作值（`std.mem.replace` 语句位）、载荷不含 `T` 的泛型元组变体两侧无来源比较（`SlotPut.Placed(0) == SlotPut.Placed(0)`）本单起报 `E0345`。

## 流程摩擦

无。
