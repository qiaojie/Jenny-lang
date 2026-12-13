# 复核报告（返工轮 1）：T-20261212-fvm-1-frontend-attrs-guards-d466（`FVM-1`）

- **验收方**：`claude-acceptance`（编排批次 `B-20261212-fvm-1`，返工复核）
- **验收对象**：`1d12944f`（合并 develop `feb56355` 后的 Merge commit；返工实现提交 `e65dd0c5`，返工前首轮验收对象 `187630ae`）；待验 worktree 起点 `fd094b0f`（只多一笔 fuzz 种子登记）
- **基线对照**：merge-base `feb56355` 只读导出副本 `/tmp/jenny_orch_export_niuu0V`
- **首轮报告**：[`2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md`](./2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance.md)
- **留出探针**：[`2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/`](./2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md)（首轮 63 个 + 本轮新增 `r01`–`r09` 和 3 个包模式探针）
- **结论**：**待用户裁定**（`NEED_HUMAN`，`REWORK_LIMIT`）。首轮返工项 R1–R3 都已按要求修好；但复核时在**用户算符**路径上发现与 R1 同一根因的 `E0801` 漏报。这是同类问题连续两轮复发，按铁律 5 停下，交用户决定后续处置。

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 50/50 通过（E16 3403/3403；E16x `--full` 3425 条 × 5 遍 + CLI 抽检 16 条差异 0，267.9 s） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S=101 F=42 T=5 R=214 W=165 K=33 G=13`（相对首轮 `100/42/5/214/163/33/13`：`S` +1、`W` +2，其中含合并基准带入的改动） |
| `impact_scan` | 可比文件 9582 个，预测外变化 2 处（核查见 §3） |
| 新种子 fuzz | 种子 `741214002`：退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计 0，R5b 0 |
| fuzz `--gc-fault` / `formal_check` | 未跑（未触及触发路径；主控判定） |
| 关键分项 | E1 文法零漂移；E2 158 码；E3 18 属性；E8 35/35；E36 冲突 0；E37 9/9；E38 通过；E43 137 文件 0 违规、自检 47/47；E50 `runtimeDiffPassed=82` |

**实施方数字核对**：任务日志 §13.3 所列 4 刀撤回变异与 `orchestrator verify` 入账结果，与本轮复测（§5）和事实块方向一致，没有发现未实测的数字。§13.1 写“零新增平行状态表”，但 `checkOpInst` 仍在平行查表（见 §6），这句表述不准确。

## 2. 合并解冲突清单（Merge commit `1d12944f`，合入 develop `feb56355`）

| 文件 | 冲突原因 | 取舍与依据 |
| :-- | :-- | :-- |
| `compiler/src/sema/spin_prune.ts` | 基准 `S3-Spin-2` 给 `pruneStmt` / `pruneBlock` / `pruneValueExpr` 加了必填形参 `allowGenericPred`；本单在 `ForStmt` / `WhileStmt` / `pruneFnLike` 新增了 `invariants` / `decreases` 的剪枝 | 两边语义都保留：本单的剪枝代码改用基准的新签名。循环规约与循环条件一样透传 `allowGenericPred`；函数 `decreases` 与函数契约 `contracts` 一样传 `true`。合并后 `spin_if_tests` 31/31、E9 通过 |
| `compiler/tests/spec_corpus/E0345/E0345-N456.jn` | add/add 撞号：基准 `S3-Spin-2` 的 `@spin if` 分支类型反例占用了同号 | 保留基准条目；本单的“`invariant` 非 `bool`”顺延为 `E0345-N460` |
| `compiler/tests/spec_corpus/E0345/E0345-N457.jn` | 同上（基准是缺 `else` 反例） | 保留基准条目；本单的“`decreases` 为浮点”顺延为 `E0345-N461` |
| `compiler/tests/spec_corpus/E0345/E0345-P129.jn` | 同上（基准是值位置 `@spin if` 正例） | 保留基准条目；本单的循环 / 函数规约定型正例顺延为 `E0345-P130`。任务日志 FC-9、FC-10、擦除对拍表和首轮报告 M6 行引用旧号的地方，已补注“合并后顺延” |
| `docs/ledger/compiler.md` | 两边都在 `D467` 之后追加：基准加了 `D468`–`D470`、`D472`，本单首轮验收加了 `D471`（经 `ledger_seq` 领号，不撞号） | 总览行和详情卡片都取并集，按编号 `D468`、`D469`、`D470`、`D471`、`D472` 排序，内容一字未改 |

合并后实跑：`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 全部一致，`tsc` 0 错误，`spec_corpus --only=E0345,E0801,E0105,E0112,E0114,E0347,E0344` 844/844，解析单测 35/35，`lower_import_guard` 0 违规。

## 3. `impact_scan` 预测外变化核查（2 处）

| 文件 | 变化 | 核查 |
| :-- | :-- | :-- |
| `docs/tests/2026-12-13_s3_spin_2_generic_pred_mask_probes/own/p5_loop_then.jn` | newReject | 第 13 行 `test "t" { assert(r1() == 3) assert(r2() == 1) }`：两条非块语句同一行没有 `;`，本单按 `D466` 裁定 B 报 `E0105`；merge-base 基线“通过，1 条警告” |
| `docs/tests/2026-12-13_s3_spin_2_generic_pred_mask_probes/own/p6_join_after_trivial_moves.jn` | newReject | 第 14 行同形（三条 `assert` 同行无 `;`） |

两处都是基准在 merge-base 之后新合入的 `S3-Spin-2` 验收探针（`09384101a`），实施方写预测时这些文件还不存在。它们被拒正是 Q1=B 的预期效果（非块语句同行无 `;` 报 `E0105`），与设计卡意图一致，不算本单回归。**补记预测**：`newReject` × 2，原因是 `D466`（同行缺 `;`）。这两个探针属于他单留档，本单不改。

## 4. 首轮返工项复核

| 项 | 修法 | 复核结果 | 修法性质 |
| :-- | :-- | :-- | :-- |
| **R1** 方法调用纯度漏报 | `core/ast.ts` 新增 `ResolvedCallee`，由 `decl_check` 的 `sigOf` 在各分支写入调用点 `inst.callee`（`putCallCallee`）；`spec_purity.checkCall` 改为直接读取它，`IdentExpr` 和 `FieldExpr` 两个分支在查不到被调时都失败关闭 | ✅ `e01`/`e02` 现为 `E0801×5`（跨包 `c.tick()` 命中），`d14`（泛型约束 `mut self`）、`d18`（`dyn` `mut self`）命中；首轮全部纯调用正例仍零诊断（`d07`、`d12`、`r07`、`E0801-P1`–`P3`），失败关闭没有误伤 | 根本（方法调用路径单源化） |
| **R2** 子句顺序宽于 EBNF | `parseLoopClauses` / `parseFnDecl` 在已有 `decreases` 后遇到 `invariant` / `requires` / `ensures` 报 `E0105` | ✅ `b06`、`b07`、`r08`（`for` 循环、`ensures` 在后）报 `E0105`；`r09`（多条 `invariant` 后接 `decreases`，`requires`/`ensures` 交错后接 `decreases`）零诊断 | 根本 |
| **R3** `R01 §2.3` 漏同步 | 条件位构造抑制列表补上 `decreases` | ✅ 与 `R14 §1.4.1` 第 2 条一致 | 根本（文档） |

## 5. 撤回变异（`/tmp` 副本，测后删除）

| 编号 | 变异 | 结果 |
| :-- | :-- | :-- |
| MR1 | `checkResolvedCallee` 的 `trait_method` 分支直接 `return` | `E0801-N12`、`N13` 变红 ✅ |
| MR2 | 去掉 `FieldExpr` 分支末尾 2f 的失败关闭 | **E0801 16/16 仍全绿 ❌**：失败关闭兜底没有语料锁住 |
| MR3 | `check.ts` 不写 `inst.callee` | `E0801-P1`/`P2`/`P3` 变红（多报 `E0801`）✅，说明消费链路是真实生效的 |
| MR4 | 关掉两处子句顺序报错 | `E0105-N47`、`N48` 变红 ✅ |

## 6. 复核新发现（本单引入，与 R1 同一根因）

### N1：用户算符调用的纯度检查从未生效（`E0801` 漏报）

- **现象**：`r05_user_operator_io_pkg/case.jn`（包允许 IO）中，`impl V { @operator("==") fn eq(self, o: V) -> bool { io.println("cmp"); … } }`，`while i < n invariant a == b { … }` **零诊断**。单文件版 `r05` 只报 `E0204`（IO 未授权），同样没有 `E0801`。作为对照，同样做 IO 的普通方法调用 `r03` `c.peek()` 能正确报 `E0801`。
- **根因**：`spec_purity.ts#checkOpInst` 仍在 `idx.opCands` 里平行查表，拿 `impl#${p.entity.id}` 或 `p.entity.head` 去比对 `inst.opCall.implId`。但检查器写入的 `implId` 是 `implIdOf(entity)` 生成的 `trait|模式|约束后缀` 格式（`decl_check/operators.ts` 第 392 行、`impl_pat.ts` 第 354 行），两种格式永远对不上。于是循环跑完直接 `return`，所有用户算符（二元、一元、`[]`）的被调纯度检查都在空转。`opCall` 缺失或没有 `implId` 时同样静默放行。
- **为何与 R1 同根**：R1 的根因就是“`spec_purity` 自己重解析被调，查不到就放行”。返工只把方法调用（`CallExpr`）改成了读取检查器的单源结果，算符路径保留了同样的平行查表和静默放行。首轮代码里这段逻辑已经存在，首轮探针只测了纯算符（`d12`），所以没暴露出来。
- **规范依据**：`R05 §2.2` 与 `R15` 的 `E0801` 新文写明“调用……非空 `EffectSummary` 的函数”须报错。用户算符本质上就是对 `@operator` 函数的调用，`eq` 的效果集含 IO（`E0204` 报文本身就写了“fn eq 引入”）。
- **影响**：规约表达式在 `jrt` 和 C99 下都被擦除，不会造成运行期违例；但这是本单新增静态检查对违例程序的漏报，而 `FVM-2` 的验证健全性要靠这项检查。计入 `soundness_defects = 1`。

### N2（口径待定）：trait 约束 / `dyn` 分派调用只看 trait 方法签名，不看实现的效果

- **现象**：包允许 IO 时，`r01_*_pkg`（`fn g<T: Peek>(t: T, …)` 的 `invariant t.peek()`）与 `r02_*_pkg`（`d: dyn Peek` 的 `invariant d.peek()`）都零诊断，而 `impl Peek for C` 的 `peek(self)` 做了 IO。
- **分析**：`checkResolvedCallee` 对 `trait_method` 只查 trait 方法声明的形参模式和 `@unsafe_api`。trait 方法声明没有函数体，效果表里也没有它，所以效果检查永远为空。现行规则下，实现的效果受 `E0506`（不得超出 trait 所在包允许的效果集）约束：trait 所在包不授予任何效果时，这样判是对的；包授予了 IO 等能力时，经 trait 或 `dyn` 分派就可能调用到有副作用的实现。`R05 §2.2` 没有写分派调用的效果该按什么算（按 trait 所在包允许的效果集？按全部已知实现的并集？还是一律视作“间接调用未知函数值”失败关闭？），而本单的 `E0801-P3` 已把 trait 约束 / `dyn` 只读调用定为合法。这一条需要用户给口径，不能由验收线自行选择。

## 7. 需留意事项（告知）

1. `impact_scan` 的 2 处预测外 newReject 来自基准新合入的 `S3-Spin-2` 探针，属 `D466` 裁定 B 的预期效果，已在 §3 补记预测。
2. 合并基准撞号：本单语料 `E0345-N456`/`N457`/`P129` 顺延为 `N460`/`N461`/`P130`。
3. 首轮登记的 `D471`（条件位加括号的构造表达式仍报 `E0105`，基线既有）仍开放，本轮不重复计入。
4. MR2 显示 `FieldExpr` 分支的失败关闭兜底没有语料锁住，返工时应补一条只能落到该兜底的反例。

## 8. 流程摩擦

无。

## 9. 台账与提案收尾

结论为待用户裁定：`D466` 不追加“已验收”，`P-41` 提案状态行与 `docs/plan/todo.md` 不改，本轮不新增台账。若用户选“收尾 + 登记”（选项 B），由后续环节按选项领号登记 N1 / N2。
