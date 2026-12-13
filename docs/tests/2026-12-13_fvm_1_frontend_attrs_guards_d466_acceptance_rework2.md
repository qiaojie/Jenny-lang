# 复核报告（返工轮 2）：T-20261212-fvm-1-frontend-attrs-guards-d466（`FVM-1`）

- **验收方**：`claude-acceptance`（编排批次 `B-20261212-fvm-1`，返工复核 2）
- **验收对象**：`3438d478`（返工轮 2 实现提交 `1d39e617`，其后只有任务日志、交接单与 `plan.md` 同步）；待验 worktree 起点 `625e46fd`（比验收对象只多一笔 fuzz 种子登记）
- **上一轮验收对象**：`1d12944f`（合并 develop `feb56355` 后的 Merge commit），本轮增量为 47 个文件
- **基线对照**：merge-base `feb56355` 只读导出副本 `/tmp/jenny_orch_export_ksDuwp`
- **前序报告**：首轮 [`…_acceptance.md`](./2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md)、复核 1 [`…_acceptance_rework.md`](./2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework.md)
- **用户裁定**：Q1 = B（块结尾 `}` 的语句自终结；非块语句同行无 `;` 报 `E0105`）；Q2 = A（再修一轮：先写 `spec_purity` 被调路径单源化的结构说明；N1 改为读取检查器选中的提供者，查不到就失败关闭；N2 按“trait 所在包允许的效果集非空就报 `E0801`”处理；补 2f 兜底的锁定语料）
- **留出探针**：[`2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/`](./2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md)（前两轮全部探针 + 本轮新增 `s01`–`s07`）
- **结论**：**已验收**（`PASS_WITH_NOTES`）。Q2 要求的四项都已落实，而且是根本修复：N1、N2、2f 锁定语料逐项复核通过，撤回变异 4 刀中有 3 刀被语料抓住，本单健全性缺陷 0。另发现 1 个基线既有缺陷（新登记 **`D473`**），fuzz 报出的类型缺陷与既有台账 `D364` 同根，均不阻塞本单。

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 50/50 通过（复用 PREFLIGHT 在 `1d39e617` 上的实测，其后改动不在回归输入范围；E16x `--full` 本次实跑通过）。E16 规范语料 run 3411/3411，gap 18，known 4；E19 `tsc` 0 错误；E23/E24 健全性缺陷 0（内存）/ 0（类型） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S=101 F=42 T=5 R=214 W=165 K=33 G=13`（与复核 1 的 `1d12944f` 完全相同，本轮零增长） |
| `impact_scan` | 可比文件 9582 个，预测外变化 **0** 处 |
| 新种子 fuzz | 种子 `741214003`：退出码 1；健全性缺陷 0（内存）/ **1（类型）**；GC 审计 0；R5b 0。主控在基线重放中判为**基线既有**（核查见 §6） |
| fuzz `--gc-fault` / `formal_check` | 未跑（主控判定未触及触发路径） |
| 关键分项 | E1 文法零漂移；E2 158 码；E3 18 属性；E8 35/35；E9 spin_if 31 |

**实施方数字核对**：任务日志 §14.3 记了 4 刀撤回变异和 `orchestrator verify` 的入账结果。本轮复测（§4）与之方向一致。交接单称“E0801 含正反例 27 条”，但 `E0801` 目录下实有 24 条（`N1`–`N20`、`P1`–`P4`）；我在变异 MS2 中实跑的也是 24 条。27 应该是把同批新增的其他码语料一起算进去了，不影响结论，只记在这里。

## 合并解冲突清单

本轮没有新的合并。验收对象 `3438d478` 仍建立在上一轮的 Merge commit `1d12944f` 之上（合入 develop `feb56355`）。主控要求在本报告单列该次合并，逐文件记录如下（内容与复核 1 报告 §2 一致）：

| 文件 | 冲突原因 | 取舍与依据 |
| :-- | :-- | :-- |
| `compiler/src/sema/spin_prune.ts` | 基准 `S3-Spin-2` 给 `pruneStmt` / `pruneBlock` / `pruneValueExpr` 加了必填形参 `allowGenericPred`；本单在 `ForStmt` / `WhileStmt` / `pruneFnLike` 新增了 `invariants` / `decreases` 的剪枝 | 两边语义都保留：本单的剪枝代码改用基准的新签名。循环规约与循环条件一样透传 `allowGenericPred`；函数 `decreases` 与函数契约 `contracts` 一样传 `true`。合并后 `spin_if_tests` 31/31、E9 通过 |
| `compiler/tests/spec_corpus/E0345/E0345-N456.jn` | add/add 撞号：基准 `S3-Spin-2` 的 `@spin if` 分支类型反例占用了同一个号 | 保留基准条目；本单的“`invariant` 非 `bool`”顺延为 `E0345-N460` |
| `compiler/tests/spec_corpus/E0345/E0345-N457.jn` | 同上（基准条目是缺 `else` 的反例） | 保留基准条目；本单的“`decreases` 为浮点”顺延为 `E0345-N461` |
| `compiler/tests/spec_corpus/E0345/E0345-P129.jn` | 同上（基准条目是值位置 `@spin if` 正例） | 保留基准条目；本单的循环 / 函数规约定型正例顺延为 `E0345-P130`。任务日志 FC-9、FC-10、擦除对拍表和首轮报告 M6 行中引用旧号的地方，都已补注“合并后顺延” |
| `docs/ledger/compiler.md` | 两边都在 `D467` 之后追加：基准加了 `D468`–`D470`、`D472`，本单首轮验收加了 `D471`（经 `ledger_seq` 领号，不撞号） | 总览行和详情卡片都取并集，按 `D468`、`D469`、`D470`、`D471`、`D472` 排序，内容未改一字 |

合并后实跑结果：`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 全部一致；`tsc` 0 错误；`spec_corpus --only=E0345,E0801,E0105,E0112,E0114,E0347,E0344` 844/844；解析单测 35/35；`lower_import_guard` 0 违规。本轮验收对象相对 `1d12944f` 的增量里没有再触及上述冲突文件中的合并取舍部分（`compiler.md` 只有本轮验收线追加的台账）。

## 2. Q2 各项复核

| 项 | 要求 | 实现 | 复核方法与结果 | 修法性质 |
| :-- | :-- | :-- | :-- | :-- |
| 结构说明 | 先写 `spec_purity` 全部被调路径单源化的结构说明 | 任务日志 §14.1–§14.2 逐条列出 `CallExpr`（`IdentExpr` / `FieldExpr` / 任意表达式）、`BinaryExpr`、`UnaryExpr`、`IndexExpr`、`AssignStmt` 等路径，每条路径都改为读取 `decl_check` 写入的 `inst.callee` | 对照 `spec_purity.ts` 代码逐条核对：`checkOpInst`（复核 1 时还在平行查表）已删除，改成 `checkOpCallee`，只读取 `e.inst.callee`；新代码里不再有按 `implId` 拼字符串的比对 | 根本 |
| N1 | 用户算符改为读取检查器选中的提供者，查不到就失败关闭 | `decl_check/operators.ts#opCallOf` 新增 `putOpCallee`，在选中提供者的地方直接写入：用户算符写 `fn`，trait 约束算符写 `trait_method`，类型集候选写 `fns` 或 `builtin`；用户类型上的 `<` / `<=` / `>` / `>=` 有 `cmp` 时写 `fn`，用户 struct / enum 上的 `==` 有 `eq` 时写 `fn`。`decl_check/check.ts` 对标量二元运算、移位、arena/gc 比较、负数字面量、`-` / `~`、切片 / 数组 / borrow 索引都写入 `builtin`。`spec_purity.checkOpCallee` 在 callee 缺失时报“禁止执行无法静态确认纯度的运算符”，即失败关闭 | 重放 `r05_user_operator_io.jn`，现报 `E0204+E0801`（复核 1 时只有 `E0204`）；`r05_user_operator_io_pkg` 现报 `E0801×1`（复核 1 时零诊断）。新增探针：`s03`（用户 `[]` 实现做 IO）报 `E0204+E0801`，`s04`（用户一元 `-` 做 IO）报 `E0204+E0801`，`s06`（`Ord.cmp` 实现做 IO，触发 `<`）报 `E0801`。失败关闭是否误伤正例：`s01`（各类内建纯算符全覆盖）、`s02`（纯的用户算符）、`s07`（泛型与类型集上的算符）都是零诊断 | 根本 |
| N2 | trait 所在包允许的效果集非空就报 `E0801` | `spec_purity` 对 `trait_method` 新增 `traitDeclGrantOf` 上界检查（`spec_purity.ts:228`、`:263`）。该检查复用 `LoadedPackage.grants`，与 `E0506` 同源；内建 trait 与无清单模式都视为空集；包里找不到 trait 时返回 `null`，按失败关闭处理。`sema/check.ts` 给 `checkSpecPurity` 传入 `pkg` | 重放 `r01_generic_readonly_impl_io_pkg`、`r02_dyn_readonly_impl_io_pkg`，各报 `E0801×1`（复核 1 时零诊断）。`R05 §2.2` 的文字同步写明了这条上界口径 | 根本 |
| 2f 锁定语料 | 为 `FieldExpr` 2f 失败关闭兜底补语料 | 新增 `E0801-N19.jn`（`expect: E0339, E0801`） | 撤回变异 MS1：去掉 2f 兜底后 `E0801-N19` 变红（复核 1 时的变异 MR2 全绿，这个缺口现已补上） | 根本（测试锁） |

**观察项（不退回）**：`decl_check/check.ts:1404–1415` 有一个按操作数形状判定的分支。当左操作数类型未定（`lt === null`）、且操作数是 `null` 或只含标量字面量时，直接写入 `builtin` callee。它的作用是让 `null == x`、`1 + 2` 这类左侧类型未定的表达式不被失败关闭误伤，属于局部补丁。我检查了它能否把用户算符漏标成 `builtin`：右侧类型已知时，它会用 `opCallOf(…, { probe: true })` 确认右侧提供者确实是 `builtin`，否则不写；左侧是 `null` 时，用户类型的 `==` 本来就不能与 `null` 比较。所以目前没有找到漏洞。今后这里若扩大形状范围，需要重新核对。

## 3. 前两轮探针重放

前两轮全部探针在 `625e46fd` 上重放。与复核 1 的结果相比，只有以下预期中的变化，其余全部不变：

| 探针 | 复核 1 | 本轮 |
| :-- | :-- | :-- |
| `r05_user_operator_io.jn` | `E0204×1` | `E0204×1 E0801×1` |
| `r01_generic_readonly_impl_io_pkg/case.jn` | ∅ | `E0801×1` |
| `r02_dyn_readonly_impl_io_pkg/case.jn` | ∅ | `E0801×1` |
| `r05_user_operator_io_pkg/case.jn` | ∅ | `E0801×1` |

所有预期零诊断的正例探针（`a07`、`a08`、`a11`、`b08`、`c03`、`c06`、`d07`、`f01`、`f05`、`g02`、`h01`、`r07`、`r09` 等）仍然零诊断，失败关闭没有误伤正例。

## 4. 撤回变异（`/tmp/fvm_mut3` 副本，测后已删除）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| MS1 | 去掉 `FieldExpr` 2f 失败关闭兜底 | `E0801-N19` 变红 ✅ |
| MS2 | 去掉 `checkOpCallee` 中 callee 缺失时的失败关闭（改为放行） | `E0801` 全部 24 条**仍然全绿** ⚠️ |
| MS3 | 去掉 `trait_method` 的 `traitDeclGrantOf` 上界检查 | `E0801-N17`、`N18` 变红 ✅ |
| MS4 | 把用户算符写入的 callee 改为 `builtin` | `E0801-N14`、`N15`、`N16`、`N20` 变红 ✅ |

MS2 全绿的原因：现在每条算符路径都会写入 callee，正常程序走不到兜底分支，所以没有语料能锁住它。这段兜底是防御性代码，用于防止将来新增的算符路径忘记写 callee。它目前没有语料锁定，属于测试缺口，列为告知项（§8），不退回。

## 5. 新增留出探针（`s01`–`s07`）

| 探针 | 维度 | 本轮 | 基线 `feb56355` |
| :-- | :-- | :-- | :-- |
| `s01_pure_ops_sweep_ok.jn` | 本地：内建纯算符全覆盖（算术、位运算、移位、比较、逻辑、一元 `-` / `~` / `!`、可选值与 `null` 比较、枚举比较、元组分量、切片 / 数组索引） | ∅ | `E0105×16`（基线不认识循环子句，下同） |
| `s02_user_ops_pure_ok.jn` | 本地：纯的用户算符 | ∅ | `E0105×6` |
| `s03_user_index_io.jn` | 本地：用户 `[]` 实现做 IO | `E0204×1 E0801×1` | `E0105×3` |
| `s04_user_neg_io.jn` | 本地：用户一元 `-` 实现做 IO | `E0204×1 E0801×1` | `E0105×3` |
| `s05_builtin_trait_eq_impl_io_pkg/` | 包模式：允许 IO 的包里 `impl Eq` 做 IO，泛型 `T: Eq` 的 `a == b` 放在 `invariant` 中 | ∅ | `E0105×3` |
| `s06_user_cmp_io_pkg/` | 包模式：`Ord.cmp` 实现做 IO，`<` 放在 `invariant` 中 | `E0801×1` | `E0105×3` |
| `s07_generic_typeset_ops_ok.jn` | 泛型 / 类型集约束上的内建算符 | ∅ | `E0105×10` |

**`s05` 零诊断的判断**：`R03 §1.4` 的推导集子集律规定，实现方法的效果集必须是 trait 定义包 `allow_effects` 的子集。内建 trait 定义包的允许集为空，所以 `impl Eq` 做 IO 本应报 `E0506`。`spec_purity` 按规范把内建 trait 的效果上界视为空，这一判断本身是对的；漏报的根因在 `E0506` 没有覆盖内建 trait 的实现。

基线对照：基线不认识循环子句，所以去掉含 `invariant` 的 `g`，改成 `pub fn r() -> bool { return V { x: 1 } == V { x: 1 } }`。这个对照版在基线 `feb56355` 和待验 `3438d478` 上都是零诊断。另外，把 `allow_effects` 改为空时只报 `E0204`，同样没有 `E0506`。结论：这是**基线既有**的缺陷，与本单根因独立，已新登记 **`D473`**，不计入 `soundness_defects`。

## 6. fuzz 类型缺陷核查（种子 `741214003`）

- **缺陷**：fuzz 把种子 `E0106-P32` 做“增加实参”变异，得到 `util.take(mut x, mut x)`；被调方 `util.take` 只有 1 个形参。fuzz 包装后检查器放行了这个调用，`jrt` 运行时报“调用实参 2 个，形参 1 个”，于是被记为类型缺陷。主控基线重放结果：两侧都复现，判为基线既有。
- **真实入口对照**：把最小化程序和 `util` 模块放进带 `Tapestry.toml` 的临时包，用真实 CLI `jenny check` 检查，基线与待验两侧都报 `E0346_ARG_COUNT_MISMATCH`。也就是说，真实编译器会拒绝这个程序，缺陷是测试工具造成的假阳性。
- **根因**：fuzz 的 `checkerVerdict` 在没有包上下文的情况下运行（`fuzz.ts` 的 `evaluate` 附近注释也写明“变异体不带依赖包”），检查器看不到被导入的兄弟模块 `case.util`，于是放行。这与台账 **`D364`** 同根：`D364` 的原案例是 `std.mem` 导入，这次是包内兄弟模块。
- **处置**：不重复登记，只在 `D364` 状态轨迹末尾追加本次实例，并把关闭条件扩为“fuzz 保留种子所在包的上下文”。不计入 `soundness_defects`。

## 7. 健全性与修法性质汇总

- **本单健全性缺陷：0**。复核 1 的 N1、N2 都已修好，2f 也已有语料锁定。
- **修法性质**：本轮全部改动属于根本修复，即把被调信息的来源统一为单一真值源（`inst.callee`），并在查不到时失败关闭。`patch_census` 合计零增长。`check.ts:1404–1415` 的字面量形状分支属于局部补丁，作为观察项记录（§2）。
- **本单关闭的台账**：`D466` → 已验收（根本）。

## 8. 需留意事项（告知）

1. **新台账 `D473`**（🟡 Minor，基线既有）：`E0506` 没有覆盖内建 trait 的实现。在允许 IO 的包里 `impl Eq` 做 IO 时零诊断，连带泛型 `T: Eq` 的 `a == b` 放在 `invariant` 中时不报 `E0801`。探针 `s05_builtin_trait_eq_impl_io_pkg/`。
2. **`D364` 新增同根实例**：fuzz 种子 `741214003` 的类型缺陷，属于包内兄弟模块导入被无包上下文的检查器放行，已追加到状态轨迹，条目仍开放。
3. **测试缺口**：`spec_purity.checkOpCallee` 在 callee 缺失时的失败关闭兜底没有语料锁定（变异 MS2 全绿）。目前所有算符路径都会写 callee，正常程序走不到这里；建议后续在 `spec_purity` 单测中构造一个缺 callee 的 AST 来锁定它。
4. **`D471` 仍开放**（首轮登记，基线既有）：条件位内加圆括号的构造表达式仍报 `E0105`，与本单无关。
5. **首轮告知项仍在（未登记）**：`@verify` 挂在 trait 方法声明上会被接受（探针 `f04`，本轮仍零诊断）。`P-41` 只写了 Phase 1 附着于 `FnDecl` / `StructDecl`，trait 方法声明在语法上也算 `FnDecl`，是否允许、是否传给实现都没写明。建议 `FVM-2` 起求解核时一并定口径。
6. 交接单写的“E0801 含正反例 27 条”与 `E0801` 目录实有的 24 条不一致（§1），只是口径差异，不影响结论。

## 9. 流程摩擦

无。

## 10. 台账与提案收尾

- `D466`：状态轨迹追加“→ **已验收（根本，报告 2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md）**”，总览行状态改为“已验收”。
- `D473`：新增总览行与详情卡片（经 `node tools/ledger_seq.ts alloc D 1` 领号）。
- `D364`：状态轨迹追加本次同根实例，仍开放。
- `P-41`：本单只落地 Phase 1 的 `FVM-1`。提案卷首最新状态行末尾和 `proposal/README.md` 中 P-41 行状态栏末尾，各追加“ → **本单部分已验收（报告 2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md）**”。
- `docs/plan/todo.md`：没有本单专属的 `- [ ]` 行（第 20 行是整条 FVM 线 `FVM-1`～`FVM-4` 的总项，第 21 行是缩进说明，不是独立待办），不改。
