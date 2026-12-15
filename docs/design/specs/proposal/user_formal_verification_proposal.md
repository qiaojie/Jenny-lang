# P-41：用户级渐进形式化验证（规约扩展、SMT/Lean 双轨验证器与 `@refines` 等价证明）提案

- **编号**：P-41
- **状态（2026-12-15 实施完成）**：Phase 1 MVP 全部切片（`FVM-1`～`FVM-4`）实施完成；收官切片 `FVM-4`（规约两类分层 `spec_wf`/动态位宽 `mathOnly` 根治 `D479`、`Fm2`/`Fm6`、`RB3` 锁、`E51`+`E52` 常驻门禁与 Skill 刷新）实施单 `T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout` 自检通过，待独立验收（Phase 2/3 待后续版本排期）。 → **本单部分已验收（报告 2026-12-15_fvm_4_spec_wf_d479_e51_e52_closeout_acceptance_rework.md）**
- **状态（2026-12-13 实施完成）**：Phase 1 MVP 首个切片 `FVM-1`（循环 `invariant`/`decreases`、函数 `decreases`、`@verify`/`@trusted`、`E08xx` 码族与 `E0801` 纯度检查、`E43` 第 9 条与 `src/fv/` 懒加载占位）实施单 `T-20261212-fvm-1-frontend-attrs-guards-d466` 自检通过，待独立验收（`FVM-2`～`FVM-4` 求解核与 Phase 2/3 待后续切片实施）。 → **本单部分已验收（报告 2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_rework2.md）** → **本单部分已验收（报告 2026-12-13_fvm_2_scalar_loop_smt_z3_acceptance_rework.md）** → **本单部分已验收（报告 2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md）** → **本单部分已验收（报告 2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md）**
- **状态**：✅ **已整案拍板定稿（`v2.1`，2026-12-12：完成两轮独立评审与定点复核，用户整案拍板 `P41-Q1`～`Q13` 并同步修清[附录 C](#附录-c第二轮定点复核claude-acceptance2026-12-12) `PC1`～`PC5`；尚未进入实施切片，现行规范卷与编译器暂不改动）**
- **级别**：A 级语言变更（新增规约层上下文关键字与语法产生式、新增验证属性与 `E08xx`/`W08xx` 诊断码族、新增可选验证子命令 `jenny verify` 与独立形式化验证管线 `compiler/src/fv/`，以及构建期运行期检查档位 `P41-Q13`；**不新增运行期存储域或运行期引用构造器**，不适用构造器四张微矩阵）
- **优先级**：**P1（高保障业务/标准库正确性与 AI 多轮性能收敛底座，Phase 1 MVP 穿插于 `v0.3` 推进）**
- **建议实施阶段**：`v0.3`（Phase 1 MVP：`FVM-1`～`FVM-4` 无量词核心自动验证）→ `v0.4`（Phase 2 V1 规约世界/量词/离线证明凭证 + Phase 3 V2 `@refines`/Lean 4 导出）
- **配套工程架构设计**：[`formal_verifier_mvp_design.md`](../../tools/formal_verifier_mvp_design.md)（`v2.1`，已整案拍板，Phase 1 MVP 工程架构与 Soundness 细则）
- **关联规范与设计文档**：
  - 正式语言参考：[`R01` §1–§4](../reference/01_declarations_expressions_and_control_flow.md)、[`R03` §1.1](../reference/03_traits_and_generics.md)、[`R04` §5.3 & §6.5](../reference/04_errors_and_effects.md)、[`R05` §2.2](../reference/05_modules_blueprints_and_stdlib_surface.md)、[`R06` §8–§9](../reference/06_memory_model_and_axioms.md)、[`R08`](../reference/08_ownership_and_borrowing.md)、[`R09`](../reference/09_views_and_origin.md)、[`R14`](../reference/14_grammar_reference.md)、[`R15`](../reference/15_diagnostics_registry.md)、[`R16`](../reference/16_attributes_registry.md)
  - 同级工具链与调研依据：[`formal_pipeline_integration_design.md`](../../tools/formal_pipeline_integration_design.md)、[`compiler_query_and_audit_design.md`](../../tools/compiler_query_and_audit_design.md)（§2.3 `safety` / §2.4 `perf` / §6 等价棘轮收敛闭环）、[`tacit_equivalence_proofs_and_iterative_optimization_survey.md`](../../../research/tacit_equivalence_proofs_and_iterative_optimization_survey.md)、[`static_dynamic_program_analysis_and_convergence_survey.md`](../../../research/static_dynamic_program_analysis_and_convergence_survey.md)

---

## 1. 背景、动机与基线实测

### 1.1 为什么 Jenny 既需要、又极其适合提供用户级形式化验证？

1. **现行契约体系的“半程停步”**：
   - Jenny 现行规范已在 `.jni` 蓝图中内建了 `requires`、`ensures`、`invariant`、`old(expr)`、`result`（[`R05 §2.2`](../reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证)）以及 Trait 前置逆变/后置协变检查（`E0507`/`E0508`，[`R03`](../reference/03_traits_and_generics.md)），并在 [`R04 §5.3`](../reference/04_errors_and_effects.md#53-uncheck-免检围栏mask-unsafe-与朴素-boundsprover) 内建了 `uncheck(seq...)` 围栏与朴素 `BoundsProver`；
   - 然而，当前用户契约在编译期**仅做朴素区间求证、证不出不报错**，本质上仍依赖 Debug 期的运行期断言（`CONTRACT_VIOLATION`）与有限测试用例覆盖；对于循环不变量、停机性、整数防溢出、全称量词性质以及非单调下标计算（如二分查找中点 `lo + (hi - lo) / 2`），用户目前既无法在源码中表达，也无法在编译期获得数学级证明。
2. **AI 编码时代的两大刚需**：
   - **高保障业务与 `library/std` 底座**：金融、协议解析、密码学与基础容器需要超越“跑通几个单测”的零越界、零溢出、零违约保证；
   - **Agent 多轮性能优化的语义兜底**：如 [`tacit_equivalence_proofs_and_iterative_optimization_survey.md`](../../../research/tacit_equivalence_proofs_and_iterative_optimization_survey.md) 与 [`compiler_query_and_audit_design.md`](../../tools/compiler_query_and_audit_design.md) §6 所述，当 Coding Agent 对热点函数进行多轮激进重构（降域、快慢双轨、`uncheck` 免检）时，仅靠有限单测极易漏掉边角语义回归；若能由工具链提供 SMT 自动验证与面向首版参考实现 $P_0$ 的等价证明，即可打通“写对 → 棘轮求快”的零信任闭环。
3. **Jenny 先天具备极低成本的验证底座**：
   - 相比 C/C++（裸指针任意别名，需庞大分离逻辑堆模型）和 Rust（`&'a mut T` 存入结构体需 Prophecy 预言变量建模），Jenny 的**参数三态（只读 / `mut` / `own`）+ 显式独占切片 `mut []T` + 禁结构体存视图 + Effect 全量推导 + 无环模块 DAG（`E0502`）与 `.jni`/`.jn` 物理分离**，使纯同步子集的 `mut` 修改可以直接纯函数化为 `(in_state) -> (out_state, ret)`，大幅降低验证 IR（VIR）与验证条件生成（VCGen）的工程复杂度。

### 1.2 当前 `develop` 基线（`f1aef108`，2026-12-11 复测）实测记录

在当前主线分支（`develop @ f1aef108`，继 `996afaff` 历经 `Ref-*` / `Std-Found-*` / `FFI-1` 之后由独立评审线复跑 [`2026-12-11_p41_fv_mvp_review_probes/`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/README.md) 22/22 复核一致）上对 4 组探针运行 `node compiler/src/jenny.ts check`（及 `jrt`）实测结果如下：

| 探针 | 代码形态摘要 | 现行 `jenny check` / `jrt` 实测结果 | 暴露的现状缺口 |
| :---: | :--- | :--- | :--- |
| **B1** | 二分查找中 `val mid: isize = lo + (hi - lo) / 2` 后接语句块 `uncheck(haystack) { v = haystack[mid] }` | `check` 退出码 `1`，报 1 条 **`E0711_UNPROVEN_BOUNDS_CONTAINMENT`** | 朴素 `BoundsProver` 仅支持简单线性偏移与正步长单调递增，无法对二分缩放区间与除法中点证出 `0 <= mid < haystack.len()` |
| **B2** | `while i < n` 后换行接 `invariant 0 <= i && i <= n` | `check` 退出码 `1`，报 5 条 **`E0105_JN_PARSE_ERROR`**（`while i < n` 尾触发 ASI 补 `;`，期望 `{`） | `invariant` 仅限 `struct` 体内；循环无 `invariant` / `decreases` 产生式，且循环头未在解析器层吸收头部子句间与 `{` 前换行 |
| **B3** | 函数声明前标注 `@verify` | `check` 退出码 `1`，报 1 条 **`E0112_UNKNOWN_ATTRIBUTE`**（未在 `R16` 登记） | 缺少声明级验证入口与显式信任边界属性 |
| **B4** | `bad_abs(x: i64)` 写 `requires x >= 0` / `ensures result >= x`，函数体内藏 `if x == 100 { return 0 }` | `check` 退出码 **`0`**；`jrt` 下 `bad_abs(5)` 通过，`bad_abs(100)` 报 `CONTRACT_VIOLATION: ensures 不成立` | 用户契约仅作运行期断言织入；若单测未覆盖 `x == 100`，明显违约静默逃过编译 |

---

## 2. A/B/C 三角取舍

严格遵循 [`AGENTS.md`](../../../../AGENTS.md) §4 与 [`design_principles.md`](../../../rules/design_principles.md) 的三层取舍：

1. **A（编码心智负担）**：**日常零新增负担，高保障按需 Opt-in**。
   - 未标注 `@verify` 的普通模块与函数**完全不受本提案影响**，不强制书写循环不变量、停机度量或量词；日常 `jenny check` 保持纯静态毫秒级、**零 SMT / Lean 外部依赖**；
   - 新增规约关键字全部采用**上下文关键字**（0 个新全局保留字，不破坏现有 49 保留字集合与用户变量/字段命名），规约与证明辅助代码严格在编译期擦除；
   - 通过 `@refines(ref_fn)` 允许用户以一眼看懂的朴素实现 $P_0$ 作为可执行参考锚点，大幅缓解“手写全称量词业务规约难”的心智负担；失败时由反例解码器自动输出合法 Jenny 构造表达式（可一键转 `jenny_test`），同时方便人类与 Coding Agent 迭代修补。
2. **B（L0 形式化安全与验证健全性）**：**单调增强，严守 L0 默认底线与验证健全性（Soundness）**。
   - 默认构建档位（`--runtime-checks=all`，见 §3.6 与 `P41-Q13`）下，L0 内存模型公理 `A1`–`A16` 与现行内建运行期检查保持 100% 不变；所有新增验证原语均在 L0 静态借用与视图检查**之后**运行，绝不放宽任何现有安全门禁；
   - 验证器本身坚持 **Soundness 优先**：遇到不在当前可证子集内的语言特性（如裸 FFI、`gc` 环、未验证外部调用），**绝不静默假定为真**，必须显式拒绝或要求通过 `@trusted` 登记进 TCB 审计账本；
   - `uncheck` 围栏在 Phase 1 保持现行 `BoundsProver` 与 `E0711` 铁律完全不变；Phase 2 起仅在持有有效离线证明凭证（`P41-Q9`）且满足对应检查档位策略（`P41-Q13`）时放行，绝不静默回退运行期检查。
3. **C（实现期零成本）**：**所有规约与幽灵代码 100% 零运行期开销，并可通过显式检查档位反哺热路径消检（收益为目标值，待实测）**。
   - `spec fn`、`ghost` 变量、`proof` 块、循环 `invariant`、`decreases` 与量词在进入代码生成（`jrt` / C99）前彻底擦除，生成零字节生产代码；
   - Phase 2 起，用户在显式配置 `--runtime-checks=unproven`（配离线证明凭证）或 `none` 档时，可将已证毕的算术溢出与数组/切片边界检查在原生后端安全消除（被消除的检查显式记入用户 TCB；具体提速与体积收益归 L2 **目标值（待实测）**）。

---

## 3. 语言表面扩展规范（Opt-in 零污染设计）

### 3.1 新增属性（拟登记于 `R16`）

所有验证控制均通过 `R16` 标准属性语法承载，状态初始为 `vnext`（受 `E0109` 门禁，按阶段逐步转 `现行`）：

| 属性 | 类别 | 附着位置 | 参数形态 | 语义摘要 |
| :--- | :--- | :--- | :--- | :--- |
| **`@verify`** | 声明（私有函数允许写于 `.jn`） | Phase 1：`FnDecl`、`StructDecl`；Phase 2 扩展 `TraitDecl` | 无参数，或单字符串档位（`"panic_free"` / `"contracts"` / `"full"`，缺省 `"contracts"`） | 标记该声明纳入 `jenny verify` 形式化验证集合；`StructDecl` 标注时要求对其构造点、全部 `pub` 方法出口与模块内 `pub` 调用点静态证毕 `invariant`（Phase 1 要求全部字段私有，见 `MVP-Q10`）；Phase 2 扩展至 `TraitDecl` |
| **`@trusted`** | 实现 | `FnDecl`、`Stmt` | 一个非空字符串字面量（必填理由，同 `@safe` 规则，空串报 `E0112`） | 显式划定验证可信基（TCB）边界并强制记入 `jenny verify --tcb-report` 与 `jenny query --lens safety`：**函数级 `@trusted`** 不验证函数体，对调用方按 `.jni` 契约摘要；**语句级 `@trusted`** 跳过该语句内部的验证目标检查，但**必须保留其状态效应**（对其写入集与涉及的根切片照常 `havoc` 或建模，严禁整条忽略导致后续推理基于旧值） |
| **`@refines`** | 实现（Phase 3） | `FnDecl` | 一个模块内可见的函数路径（如 `@refines(find_linear_p0)`） | 声明当前函数在自身 `requires` 满足时，与目标参考函数具有完全一致的可观测返回结果与 `mut` 实参终态（用于免手写复杂业务 `ensures` 的等价性验证与多轮性能收敛） |

> **声明 vs 实现属性配对与私有函数规则（对齐 `R16 §3` 第 6 条，闭环 `PM2` / `P41-Q11`）**：
> 1. **`@verify`**：对**存在 `.jni` 同键声明的函数/结构体**，按声明属性参与 `.jni`/`.jn` 配对（写在 `.jni`，`.jn` 可省略沿用；两侧都写须档位完全一致，否则报配对错误）；对**仅存在于 `.jn` 的非 `pub` 私有助手函数**，允许直接标注在 `.jn` 上；
> 2. **`@trusted` 与 `@refines`**：属于实现策略的**实现属性**，只允许写在 `.jn` 实现侧（误写于 `.jni` 报 `E0112`）；
> 3. **函数 `decreases` 子句**：属于停机证明实现细节，只允许写在 `.jn` 函数实现侧，不参与 `E0114` 蓝图配对比较（误写于 `.jni` 报错）。

#### 3.1.1 三档验证级别语义与跨档健全性组合规则（闭环 `PM3` / `P41-Q10`）

| 档位 | 检查的目标集合 | 说明与健全性前提 |
| :--- | :--- | :--- |
| **`"panic_free"`** | 全部内建故障目标（算术溢出、除零、移位界限、下标/切片界限、内建方法前置、`uncheck` 报告目标）+ **被调方用户 `requires`**（Debug 下违约即故障）+ **循环 `invariant` 基例与归纳步** | 循环剪切的 Havoc 依赖 `assume(I)`，因此即使在 `panic_free` 档也必须证明循环 `invariant` |
| **`"contracts"`**（缺省） | `"panic_free"` 全部目标 + **`fn_ensures`** + **`struct_invariant`**（构造点、`pub fn` 全出口与模块内 `pub fn` 调用点）+（Phase 2）`ensures_err` | 验证对外功能契约与结构体不变式 |
| **`"full"`** | `"contracts"` 全部目标 + **全停机性 `decreases`**（全部循环与递归函数强制要求非负且严格字典序递减） | 验证全正确性（Total Correctness） |

**跨档组合铁律（Soundness Composition Principle）**：任何在验证中被 `assume` 的事实，都必须在同一次验证中已被证明，或显式记入 `tcb_assumptions[]`：
1. 调用方 `assume(g.ensures)` 仅当被调方 `g` 本次已按 **≥ `"contracts"`** 档证毕时无需记 TCB；若 `g` 仅验了 `"panic_free"`、标了 `@trusted` 或未标 `@verify`，调用方仍可按其 `.jni` 契约引入 `assume(g.ensures)`，但强制记入 TCB（`unverified_ensures` / `trusted_callee`）；
2. 在 `"full"` 档下，若被调方 `g` 的停机性未证毕（包括经泛型 Trait 约束调用、无法静态解析目标的函数），必须记入 TCB（`assumes_termination`）或拒绝，绝不静默假定停机。

### 3.2 循环不变量、停机度量与失败路径后置条件

1. **复用保留字 `invariant` 与新增上下文关键字 `decreases`**：
   - `while` 与 `for` 循环头在条件/源表达式与块起始 `{` 之间，允许附着零条或多条 `invariant <SpecExpr>` 子句及至多一条 `decreases <ExprList>` 子句；
   - 递归函数签名（`requires` / `ensures` 之后、`{` 之前）同样允许附着 `decreases <ExprList>` 子句，用于按字典序良基度量证明全停机（Total Correctness）；
   - **`decreases` 良基性规则**：度量表达式须为整型（要求静态证明每轮/每次递归非负且严格递减）或由整型组成的有限元组（按字典序严格递减且各分量非负）。
2. **失败路径后置条件（上下文关键字 `ensures_err`）**：
   - 仅允许出现在返回类型为 `T ! E` / `T ! (E | AnyError)` / `T!` 的函数契约位（与 `requires` / `ensures` 并列，否则报类型诊断）；
   - 语义：当函数以错误通道（`raise` 或 `?` 传播）返回时必须成立的约束；子句内可用 `err` 绑定错误值与 `old(expr)` 比较入前状态（如表达强异常安全：`ensures_err self.len() == old(self.len())`）。
3. **多行循环头与函数头的解析器换行吸收规则（对齐 `R14 §1.4`，闭环 `PM1`）**：
   - **走解析器层吸收（比照现行 `rd_parser.ts` 函数头 `skipSemis` 机制，不靠单纯扩词法续行集）**：在 `while <Cond>` / `for <Pat> in <Iter>` 条件/源表达式之后，解析器显式调用 `skipSemis` 吸收换行分号，再在“完整表达式之后的子句位”识别上下文关键字 `invariant` / `decreases`，各子句之间与最后一个子句之后、循环体 `{` 之前均执行 `skipSemis`，彻底支持多行循环契约与 `{` 另起一行（解决 `x1` / `B2` 断句问题，且对 `while a < decreases { ... }` 与 `val decreases = 1` 零歧义）；
   - 同步在 `R14 §1.4` 补齐明文规则：“函数头与循环头的头部子句之间、以及头与块起始 `{` 之间吸收换行”；
   - 条件位抑制结构体构造表达式规则（`R14 §1.4.1` 第 2 条）同步补列 `decreases` 与 `ensures_err` 子句。

### 3.3 规约世界原语（零新全局保留字，避开 `E0110`）

全部新语法词项均设计为**上下文关键字**，不增加 `R14 §1.2` 的 49 个全局保留字：

1. **纯规约函数（`spec fn`）**：
   - 语法：`[pub|pkg] spec fn <Ident>[<GenericParams>](<Params>) -> <Type> { <SpecExpr> }`（`spec` 仅在顶层或 `impl`/`trait` 成员声明处紧跟 `fn` 时生效）；
   - 约束：纯只读（禁止 `mut`/`own` 参数）、`EffectSummary == ∅`（零副作用、零 I/O、零 `Unsafe`）、必停机（递归须带 `decreases`）、**禁止被常规生产代码调用**（违者报诊断，只能在契约、`spec fn`、`ghost` 或 `proof` 上下文中调用）；
   - 编译期完全擦除，不进入运行时代码生成。
2. **量词与逻辑蕴含（仅限规约表达式 `SpecExpr`）**：
   - **严格避开禁用符号 `::`（`E0110`）**：全称与存在量词统一采用 `=>` 分隔绑定变量与谓词体，复用现有箭头记号：
     - `forall (<BinderList>) => <SpecExpr>`（单变量简写允许 `forall i: isize => <SpecExpr>` 或区间语法糖 `forall i in a..b => <SpecExpr>`）
     - `exists (<BinderList>) => <SpecExpr>`（同上）
   - **逻辑蕴含运算符 `==>`（Phase 2，闭环 `PMi2` / `PC4`）**：仅在 `SpecExpr` 上下文合法，词法上为独立三字符算符（按最长匹配，与 `==`、`=>` 无歧义，不破坏现行合法程序）。`R14 §1.5` 运算符优先级全表由 14 级扩展为 **15 级**（合入规范时同步更新 `R14 §1.5` 标题及正文中的“14 级 / 全语言 14 级算符”表述）：`==>` 置于**第 14 级（右结合）**，严格低于 `||`（11）、`??`（12）、`|>`（13）以及中缀错误捕获 `catch`（保留于 `|>` 之后、`==>` 之前，且 `SpecExpr` 本身不含可 `raise` 的 `catch`），高于语句级赋值（顺延为第 15 级），从而 `A || B ==> C`、`opt ?? false ==> C`、`x |> valid(_) ==> C` 均自然按 `(lhs) ==> C` 结合，`A ==> B ==> C` 等价于 `A ==> (B ==> C)`，且不扰动第 1～13 级既有编号。
3. **幽灵代码与证明辅助块（`ghost` / `proof` / `assume`）**：
   - **`ghost val` / `ghost var`**：声明仅在验证期存在的幽灵绑定，可持有抽象数学类型（无界数学整数 `int`、数学序列 `Seq<T>`、`Set<T>`、`Map<K, V>`，见待裁定项 `P41-Q3`），严禁流入任何非幽灵控制流条件或非幽灵变量写操作（无信息流泄漏，保证擦除后生产程序语义 100% 不变）；
   - **`proof { ... }` 块**：仅在验证期求值的语句块，用于书写中间 `assert` 引理、调用归纳引理函数或更新 `ghost var`；生产构建整块擦除；
   - **`assume(<SpecExpr>)`**：仅允许出现在 `@trusted("理由")` 覆盖的 `proof` 块内，用于引入求解器无法自动推导的外部公理，并强制记入 TCB 审计账本。
4. **`old(expr)` 在验证模式下的逻辑快照扩展**：
   - 现行 [`R05 §2.2`](../reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证) 为保障运行期断言可执行，限制 `old(expr)` 仅支持 `TrivialCopy` / `SharedValue`；
   - 在编译期验证上下文中，对于具有确定数学值模型的独占类型（如 `mut []T`、`Vec<T>`、纯值 `struct`），允许在纯规约表达式内对逻辑投影取入前值（如 `old(s.view())` 或 `old(s[i])`），由 VIR 直接绑定至函数入口状态 `s_in`，零运行期拷贝成本。

### 3.4 可证子集边界与 TCB 隔离规则

遵循“Soundness 优先，渐进扩面”纪律，验证器将全语言划分为三个清晰层次：

| 层次 | 包含的语言特性 | 验证器处置规则 |
| :--- | :--- | :--- |
| **Tier V-Core（首批全自动可证子集）** | 定宽/平台标量算术与位运算、`bool`/`char`、`struct`/`enum`/`T?`/元组、`if`/`match`/`guard`/`while`/`for`、三层错误通道 `T ! E`、`[]T`/`mut []T`/`[N]T`/`Vec<T>`/`String`/`str`/`heap T`、参数三态（只读/`mut`/`own`）、单态化泛型与纯函数调用 | 100% 翻译为精确 VIR 与数学值模型，自动验证无溢出、无除零、无越界、契约与停机性 |
| **Tier V-Axiom（公理化抽象建模层，后续扩展）** | `SlotBuf<T>`、`InlineBuf<T, N>`、`BumpArena`/`arena T`、`handle(own)`/`handle`、`f32`/`f64` 浮点运算 | 首期按内建 `.jni` 契约 + 抽象状态公理建模；`f32`/`f64` 默认按未解释函数或 IEEE-754 选开档（`P41-Q4`） |
| **Tier V-External（信任边界外）** | `raw T`、C FFI、`mask [Unsafe]`、循环强引用 `gc T`、并发纤程 `async`/`shared`、外部 I/O 副作用函数、以及未标 `@verify` 的函数体 | **禁止静默放行**：`@verify` 函数调用此类目标时，仅按其 `.jni` 契约引入假设，并在 `--tcb-report` 中明确列出依赖的未验证假设清单；若目标在 `@verify` 函数体内直接使用不在可证子集内的构造（如 `raw T`），必须经 `@trusted("理由")` 显式圈定，否则报不支持验证诊断 |

### 3.5 规范合规端到端示例（对比传统规约验证与 `@refines` 等价验证）

#### 示例 A：二分查找（Phase 2 完整规约示例；Phase 1 仅需循环 `invariant`/`decreases` 与普通受检下标）

````markdown
```jenny_decl
module search

// Phase 2 规约函数（多绑定按 P41-Q1 规则统一加括号）
spec fn is_sorted(s: []i64) -> bool {
    forall (i: isize, j: isize) => (0 <= i && i <= j && j < s.len()) ==> s[i] <= s[j]
}

@verify("full")
pub fn binary_search(haystack: []i64, target: i64) -> isize?
    requires is_sorted(haystack)
    ensures match result {
        some(idx) => 0 <= idx && idx < haystack.len() && haystack[idx] == target,
        null      => forall k in 0..haystack.len() => haystack[k] != target
    }
```
````

```jenny
module search

pub fn binary_search(haystack: []i64, target: i64) -> isize? {
    var lo: isize = 0
    var hi: isize = haystack.len()

    while lo < hi
        invariant 0 <= lo && lo <= hi && hi <= haystack.len()
        invariant forall k in 0..lo => haystack[k] < target
        invariant forall k in hi..haystack.len() => haystack[k] > target
        decreases hi - lo
    {
        val mid: isize = lo + (hi - lo) / 2
        // Phase 1 使用普通受检下标（由 jenny verify 证毕 index_bounds，零构建断链）；
        // Phase 2 在具备离线证明凭证（P41-Q9）且启用 --runtime-checks=unproven（P41-Q13）时自动消除运行期边界检查。
        val v: i64 = haystack[mid]
        if v == target {
            return mid
        } else if v < target {
            lo = mid + 1
        } else {
            hi = mid
        }
    }
    return null
}
```

> 注：Phase 1 MVP 下去掉 `spec fn` 与 `forall` 行即可直接对上述循环体（`invariant 0 <= lo && lo <= hi && hi <= haystack.len()`、`decreases hi - lo`、`val mid = lo + (hi - lo) / 2`、`haystack[mid]`）证毕零溢出、零越界与全停机；`some(idx)` 严格遵守现行 [`R02 §6`](../reference/02_type_system.md) 可空模式语法；量词用 `=>` 且多绑定加括号，避开禁用符号 `::`（`E0110`）。

---

### 3.6 构建期运行期检查档位（`P41-Q13`）与离线证明凭证（`P41-Q9`）（闭环 `PM6` / `PB2`）

1. **构建期运行期检查档位（`--runtime-checks=all|unproven|none`，闭环 `PM6` / `P41-Q13`，依 2026-12-12 用户方向纳入提案）**：
   - 用户契约断言（`requires` / `ensures` / `invariant`）在 Release 构建下沿用现行 [`R05 §2.2`](../reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证) 允许关闭；而**内建运行期检查**是否执行，交由用户在构建选项中显式配置三档：
     - **`all`（默认，等价现行 L0 承诺）**：全部内建算术溢出、除零、移位与下标/切片界限检查始终在运行期执行；即使 `jenny verify` 依赖入口 `requires` 证毕，也不据此删除内建检查或放行 `uncheck`；
     - **`unproven`（Phase 2 起随 `P41-Q9` 凭证上线）**：仅消除持有有效离线证明凭证的已证内建检查（允许依赖入口 `requires` 前提，其风险明确限定为“未验证调用方违约调用已验证函数”）；未验证或凭证过期的检查自动保留；
     - **`none`（极限性能档，用户自担风险）**：关闭所覆盖范围内的全部内建算术与下标/切片检查。
   - **关闭后的明确语义与边界**：
     - 整数溢出关闭检查后定义为**二进制补码回绕**（C99 后端强制附加 `-fwrapv`，绝不暴露 C 有符号溢出 UB）；
     - 切片/数组越界关闭检查后为未定义行为（UB）；除零在 C99 中亦为 UB，拍板 `P41-Q13` 时明确决定是否纳入本开关；
     - **覆盖边界与域内存安全独立档位（2026-12-12 拍板）**：`--runtime-checks` 仅覆盖算术（溢出、除零、移位）与内建下标/切片尺寸检查；**域内存安全底线（`ARENA_STALE_ACCESS`、`RUNTIME_BORROW_VIOLATION` 等 Arena/Handle 存活与代际校验）另设独立的配置档位**，与 `--runtime-checks` 彻底解耦，绝不随 `--runtime-checks=none` 隐式关闭（具体独立档位命名与细则随 Phase 2 专项规范提案落盘）；
     - **作用范围与审计**：支持在 `Tapestry.toml` `[build]` 按包配置（根包设置是否向下游依赖包传播由用户显式指定），档位写入构建指纹、缓存键与 `.jnsum`（同 `gc_policy` 纪律）；`jenny verify --tcb-report` 与 `jenny query --lens safety` 强制列出以 `unproven` / `none` 构建的包；
     - **参考执行器不变性**：`jrt` 作为抽象机预言机，在任何档位下均照常执行全部运行期检查；
     - **L0 规范表述同步**：拍板合入时同步修订 `R02 §1.3` / `R04 §6.5` / `R05 §2.2`，明确 L0 内建检查保证在默认 `all` 档下无条件成立，`unproven` / `none` 档下被消除的检查记入用户 TCB。
2. **离线证明凭证与官方仓库签名复用协议（`P41-Q9`，Phase 2 落地，彻底闭环 `PB2`）**：
   - **Phase 1 解耦**：Phase 1 MVP **不修改**现行 `BoundsProver` / `uncheck` / `E0711` 放行口径，仅在 `jenny verify` 中报告受检下标（及 `uncheck` 围栏目标）的证明结论，确保所有通过 `jenny verify` 的程序在常规 `jenny check`/`build` 下均可正常构建、零断链；
   - **Phase 2 双轨合法凭证来源（2026-12-12 拍板）**：`jenny build --runtime-checks=unproven` 仅承认两类合法凭证，**绝不盲信无签名随包 JSON**：
     1. **本地凭证（`.jenny-cache/fv/`）**：由本地/CI `jenny verify` 生成，用于本地开发与私有代码；
     2. **官方仓库入库重验签名随包凭证（Registry Attestation）**：包发布至官方仓库（或用户在 `Tapestry.toml` 显式配置受信公钥的私有仓库）时，仓库入库流水线**丢弃作者上传的任何本地凭证**，由受控验证节点基于源码独立重跑 **32 位 + 64 位双字长 `jenny verify`** 生成离线凭证，并用仓库私钥对 `(package_source_hash, normalized_vir_hash, callee_contract_hashes, target_word_size_P, fv_ver, solver_name_and_ver, verify_level, relies_on_entry_requires, trusted_tcb_manifest)` 做数字签名后随包分发。下游下载官方包后只需亚毫秒级验签 + 核对指纹即可直接消费消检，**无需下游安装 Z3 或重复跑验证**；同时凭证内的 `@trusted` 清单透传至下游 `--tcb-report` 审计；
     3. **声明性审计报告（`verify-report.json`）**：可作为可选元数据随包发布供包管理器展示与人工审计，但**不作消检信任根**；
   - **失败关闭消费**：本地/签名凭证缺失、验签失败或任一指纹字段（含源码哈希、`P`、`fv_ver`、依赖契约哈希）过期时，普通下标保留运行期检查，`uncheck` 报 `E0711`；当凭证标记 `relies_on_entry_requires = true` 时，`all` 档下不据此删除内建检查也不放行 `uncheck`（仍报 `E0711`），仅在 `unproven` / `none` 档下按凭证消除检查或放行 `uncheck`；
   - **Phase 3 升级路径**：导出可由极小核独立复验的 Lean 4 证明项（Proof-Carrying Code）后，进一步解除对官方仓库私钥的信任依赖。

#### 示例 B：免手写全量业务规约的 `@refines(P0)` 等价验证（对接多轮性能收敛）

```jenny
module codec_fast

// Round 0：简洁直观的参考实现 P0（易人工审查）
fn count_ascii_p0(buf: []u8) -> isize {
    var cnt: isize = 0
    var i: isize = 0
    while i < buf.len() {
        if buf[i] < 0x80u8 {
            cnt = cnt + 1
        }
        i = i + 1
    }
    return cnt
}

// Round k：激进优化实现，声明与 P0 观察等价（支持快路径 + Fallback 回退 P0）
@verify
@refines(count_ascii_p0)
pub fn count_ascii_fast(buf: []u8) -> isize {
    // 快路径处理对齐块并经 uncheck 消检，剩余尾部直接调用 count_ascii_p0(buf[tail..len]) 兜底
    ...
}
```

---

## 4. 验证器架构与形式化推演（`compiler/src/fv/`）

### 4.1 端到端管线与分层边界

```mermaid
flowchart LR
    Src[".jni + .jn"] --> Base["现行前端与 L0 检查\nfrontend → sema → verify → core"]
    Base --> VIR["1. VIR 构造器\n(fv/vir_lower.ts)\nmut 纯函数化 / 显式失败边 / 调用摘要化"]
    VIR --> Cut["2. 循环消解\n(fv/loop_cut.ts)\nBase / Havoc / Inductive+Decreases / Exit"]
    Cut --> VC["3. 被动化 SSA & VCGen\n(fv/vcgen.ts)\n线性规模公式 + GoalId→Span 映射"]
    VC --> Cache{"4. 函数级缓存\n.jenny-cache/fv/"}
    Cache -- "未命中" --> SMT["5a. 自动轨：SMT-LIB2\n(fv/smt_emit.ts + z3/cvc5 子进程)"]
    VC -. "非线性 / 复杂归纳 / 高保障" .-> Lean["5b. 高保障轨：Lean 4 导出\n(fv/lean_emit.ts → formal/)"]
    SMT -- "unsat" --> Pass["✅ 证毕（回写缓存）"]
    SMT -- "sat + model" --> CE["6. 反例解码器 (fv/counterexample.ts)\n还原 Jenny 值 + 一键生成 jenny_test"]
```

- **严格遵守 `E43` 模块依赖方向与 `E37` 无全局状态铁律**：`compiler/src/fv/` 仅单向只读依赖 `core/`、`sema/`、`check_file.ts` 与 `frontend/span.ts`（不直接导入 `verify/` 内部检查器，与 [`formal_verifier_mvp_design.md`](../../tools/formal_verifier_mvp_design.md) §1.3 保持完全一致）；现有 `frontend/`、`sema/`、`verify/`、`backend/` 与 `runtime/` 严禁反向依赖 `fv/`；`jenny_cli.ts` 通过静态字面量动态 `import()` 懒加载 `fv/`，确保 `jenny check` 零加载开销（由 `E38` 锁耗时）。

### 4.2 VIR 纯函数化、视图别名描述符与数学值模型推演（闭环 `PM4`）

1. **`mut` 形参与函数内视图别名建模（Functionalization + View Descriptors）**：
   - 由 [`R08`](../reference/08_ownership_and_borrowing.md) 与 [`R09`](../reference/09_views_and_origin.md) 静态保证：跨形参层面，所有 `mut` 形参及 `mut []T` 切片实参彼此内存不相交（`x14` 实测确认），且结构体/枚举字段禁止存视图（`IsView` 封锁）；因此**免除了跨形参与通用堆指针别名建模及 Rust 式 Prophecy 预言变量**；
   - **关键补正（闭环 `PM4` / `MB1`）**：在**单个函数体内**，仍存在由 `slice_mut` / `split_at_mut` / 视图重绑（`var rest: mut []T = s`）以及返回视图的函数（如 `split_first_mut`）形成的子视图别名，经子视图的写入对父切片立即可见（`x10` 实测），且默认传参模式的 `s: mut []T` 同样把元素修改写回调用方（`x15` 实测）。因此 VIR 将每个函数内视图表示为**别名描述符 `(root, offset, len)`**，读写一律按偏移直接落到根数组 `select/store(elems(root), offset + i)`（立即写穿，与 `R08` 借用期禁读父位置完全等价）；详见 [`formal_verifier_mvp_design.md`](../../tools/formal_verifier_mvp_design.md) §3.3。
   - 对任意 Tier V-Core 函数（含 `mut` 形参与默认模式 `mut []T` 形参），VIR 将其等价重写为无副作用纯关系：
     $$(r_1, \dots, r_p, m_1^{\text{in}}, \dots, m_q^{\text{in}}) \;\mapsto\; (m_1^{\text{out}}, \dots, m_q^{\text{out}}, \text{outcome})$$
     其中 $\text{outcome} \in \{ \text{Ok}(v), \text{Err}(e), \text{Fault}(k) \}$。
2. **序列与聚合体值模型**：
   - `[]T` / `mut []T` / `Vec<T>` / `[N]T` 统一映射为 SMT 数学序列理论（`(len: Int, elems: Array Int T)`）；元素读取 `s[i]` 生成 `assert(0 <= i && i < len(s))` 后取 `(select elems i)`；`mut []T` 原地写 `s[i] = v` 生成 `elems' = (store elems i v)` 且 `len' = len`。
   - `struct` / `enum` / `T?` / `T ! E` 映射为 SMT-LIB2 代数数据类型（`declare-datatypes`），天然支持穷尽 `match` 与字段更新。
3. **模块化调用摘要（对齐 `MVP-Q8`，闭环 `PC2`）**：
   - 在验证函数 $f$ 时，对内部调用 $g(\vec{a})$ 默认按契约摘要化、不内联展开 $g$ 的函数体（**唯一例外**：同模块私有、非递归且未手写 `requires`/`ensures` 的私有助手函数，按 [`formal_verifier_mvp_design.md`](../../tools/formal_verifier_mvp_design.md) §3.5 #2 `MVP-Q8` 允许执行有界内联，深度上限 4 并记入验证报告）：
     1. 发射前置验证目标 `assert(g.requires(a))`；
     2. 若 $g$ 为纯 `spec fn` 或 `@verify` 递归基例，按其公理定义展开一层（受 Fuel 控制防无限展开，默认 `fuel = 1`）；
     3. 否则对返回结果及 `g` 的 `mut` 实参赋予新符号变量，并注入 `assume(g.ensures(...))`（若 $g$ 返回 `T ! E`，分别对正常分支注入 `ensures`、错误分支注入 `ensures_err`）。

### 4.3 循环消解与被动化 SSA 线性 VCGen

1. **四步循环剪切（Loop Cutting）**：
   - 对每个带 `invariant I` 与 `decreases D` 的循环，先静态收集循环体写入变量集 $W = \text{Modifies}(\text{body})$：
     - **① 归纳基例**：入口处发射 `assert(I)`；
     - **② Havoc**：对 $W$ 中所有变量重新分配全新符号变量，注入 `assume(I)`；
     - **③ 归纳步与停机性**：进入循环条件为真分支，记录 `d0 = D` 并检查 `assert(d0 >= 0)`；执行循环体；末尾发射 `assert(I)` 与 `assert(0 <= D && D < d0)`，随后 `assume(false)` 终止该路径；
     - **④ 循环出口**：在循环条件为假分支上仅保留 `assume(I && !cond)`，继续验证后续语句与函数 `ensures`。
   - 对未写 `decreases` 的循环：在 `"panic_free"` / `"contracts"` 档位下仅证部分正确性（跳过停机目标），在 `"full"` 档位下强制要求 `decreases` 并证全停机。
2. **被动化 SSA（Passification）与逐目标归因**：
   - 在无环 CFG 上执行线性 SSA 转换（避免朴素最弱前置条件 WP 在连续分支下产生指数级公式膨胀），并为每条隐式/显式 `assert` 分配唯一 `GoalId`（关联源码 `Span`、故障/契约类别与人类可读提示）；
   - 按目标拆分查询（或利用 SMT `push`/`pop` 增量栈共享公共前导公理），确保任意失败都能精确指向具体行号与失败子句（区分“循环基例失败”“循环归纳步失败”“停机度量未递减”“加法溢出”“后置条件不成立”）。

### 4.4 双轨后端：SMT 自动轨 + Lean 4 高保障轨

1. **自动轨（SMT-LIB2 → Z3 / cvc5）**：
   - **数值分层编码**：默认采用线性整数算术 `Int` + 显式范围约束 `[T.MIN, T.MAX]`（求解速度高且便于处理下标/长度代数）；当表达式或函数含位运算（`&` / `|` / `^` / `~` / `<<` / `>>`）时，自动对相关子图切换为精确位向量理论 `BitVec`（`QF_BV` / `ABV`）；
   - **量词 Trigger 推导**：对 `forall` / `exists` 自动从体内的数组读取 `select(s, k)` 或 `spec fn` 调用提取 E-matching `:pattern`，若无法安全提取则报结构化警告提示用户补充锚点，防止 SMT 无控实例化超时；
   - **反例还原**：查询 $\neg \text{VC}$ 返回 `sat` 时，调用 `(get-model)`，经由 SSA 变量反向表解码出原始参数、切片元素与循环状态，支持 `--emit-test` 一键输出合法的 `.jni` `jenny_test` 回归用例。
2. **高保障轨（VIR → Lean 4 导出）与 `@refines(P0)` 等价验证**：
   - **`@refines(P0)`**：先尝试在 SMT 轨中将 $P_0$ 与 $P_k$ 编码为同上下文双纯函数，直接求解 `requires(x) ==> f0(x) == fk(x)`（对快慢双轨且冷路径回退调用 $P_0$ 的结构，SMT 可自动消去回退分支）；
   - **Lean 4 导出**：当 SMT 对非线性大数算术、复杂结构归纳或密码学算子返回 `unknown` / timeout 时，通过 `jenny verify --emit-lean` 将同一份 VIR 导出为 Lean 4 函数定义与预先固定的顶层定理骨架（对接 [`formal_pipeline_integration_design.md`](../../tools/formal_pipeline_integration_design.md) 的 `X1`–`X5` 零 `sorry` / 零自定义 `axiom` 审计门禁），由人类或 Coding Agent 补齐证明并交 Lean 内核从零校验。

### 4.5 增量证明缓存与验证器自身 Soundness 变异门禁

1. **无 Span 函数级缓存（`.jenny-cache/fv/`，闭环 `PC3`）**：缓存键为 `hash(FV_VER, target_word_size_P, solver_ver, verify_level, normalized_vir_no_span, [callee_contract_hashes])`（显式纳入目标字长 `P`，防止 64 位证毕缓存被 32 位验证误命中），与 [`compiler_query_and_audit_design.md`](../../tools/compiler_query_and_audit_design.md) §4.2 的无 Span Early Cutoff 同构，保证改注释或改无关函数零重跑 SMT。
2. **验证器自身反例变异守卫（Mutation Soundness Gate）**：在 `regress.ts` 中为验证器建立专属正反例矩阵，每支持一类检查（溢出、除零、越界、基例、归纳步、停机、异常后置、等价），都必须配套“故意注入 1 处缺陷的负例”，强制断言验证器返回 `sat` 反例而绝不误判 `unsat`。

### 4.6 对 L0 内存模型公理（`A1`–`A16`）的零破坏推演

1. **擦除透明性**：`spec fn`、`ghost`、`proof`、`invariant`、`decreases`、`ensures_err` 与量词均在 `backend/lower/` 之前完全剥离，且类型系统禁止非幽灵表达式读取幽灵绑定、禁止 `spec fn` 触发任何写操作或 `DropEff`，因此**对所有现行运行期语义、析构顺序（`A13`）、借用状态机（`σ` 五态）与视图溯源（`A1`–`A7`）零改变**；
2. **安全门禁单向只增不减**：`jenny verify` 不豁免任何现有编译错误；即使在 `uncheck` 中启用 SMT 增强证明，仍维持“围栏内序列结构冻结（`E0202`）”与“未证毕报 `E0711` 不回退”两项铁律。

---

## 5. 正反例对照表（现状实测 vs 落地后）

> 现状列中 B1–B4 已在 `develop @ f1aef108` 上经 `node compiler/src/jenny.ts check` 与 `jrt` 实测（二轮复核亦在 `develop @ 0422c8b2d` 上 24/24 探针复测一致，闭环 `PC5`）；其余为依据现行 `R04`/`R05`/`R14`/`R16` 规范推导的基线行为。

| # | 用例形态 | 现状（`jenny check` / `jrt`） | 落地后（`jenny check` / `jenny verify` / `jrt`） |
| :-: | :--- | :--- | :--- |
| **P1** | 二分查找含循环 `invariant` + `decreases hi - lo` + `mid = lo + (hi - lo) / 2` + `haystack[mid]`（Phase 1 受检版；Phase 2 配凭证与 `unproven` 档解锁 `uncheck`/消检） | `check` 报 `E0105`（B2）；若写 `uncheck` 报 `E0711`（B1） | **Phase 1**：受检版 `check` 零诊断，`verify` 返回 `unsat` 证毕零溢出/零越界/停机，`jrt`/C99 正常构建运行；**Phase 2**：配 `P41-Q9` 凭证 + `P41-Q13` `unproven` 档可消除边界检查或放行 `uncheck` |
| **N1** | 二分查找误写 `val mid: isize = (lo + hi) / 2` | `check` 对普通受检下标零诊断；`jrt` 仅在超大长度实跑时才暴露溢出 | `verify` 毫秒级返回 `sat`，精准报整数溢出诊断并给出反例 `lo = 4611686018427387904, hi = 4611686018427387905` |
| **N2** | 二分查找误写 `lo = mid`（漏 `+ 1`）导致死循环 | `check` 零诊断；`jrt` 跑边界输入时挂死 | `verify` 报停机度量 `decreases hi - lo` 未严格递减，给出反例 `haystack = [0], target = 1` |
| **N3** | `bad_abs` 含 `requires x >= 0` / `ensures result >= x` 与 `if x == 100 { return 0 }`（探针 B4） | `check` **零诊断通过**（B4 实测）；`jrt` 仅在测试恰好传入 `100` 时触发 `CONTRACT_VIOLATION` | `check` 仍零诊断（零 SMT 负担）；`verify` 报 `ensures` 违例并吐出反例 `x = 100`，支持 `--emit-test` 一键落入 `jenny_test` |
| **P2** | `mut Vec<i64>` 方法写 `ensures_err self.len() == old(self.len())` 且出错路径无提前修改 | `check` 报 `E0105`（无 `ensures_err` 语法） | `check` 通过；`verify` 经 `mut` 纯函数化证明错误返回路径保持强异常安全 |
| **N4** | `spec fn` 内部试图调用 `IO` 函数或声明 `mut` 参数 | `check` 报 `E0105`（无 `spec fn` 语法） | `check` 静态报错拒绝（规约函数必须零副作用且全只读） |
| **N5** | 生产代码非 `ghost` 分支试图读取 `ghost var` 的值 | `check` 报 `E0105` | `check` 静态报错拒绝（禁止幽灵信息流泄漏至生产代码） |
| **N6** | `@verify` 函数体内直接出现 `raw T` 裸指针操作且未标 `@trusted` | `check` 报 `E0112`（B3，`@verify` 未登记） | `verify` 明确报“不在可证子集内，需显式 `@trusted("理由")` 圈定”，绝不静默假定安全 |
| **P3** | `@verify @refines(p0)` 快路径 + 旁路 `guard` 回退调用 `p0` | `check` 报 `E0112` | `verify` 自动消解回退分支并证明快路径与 `p0` 返回值 100% 观察等价 |
| **N7** | `@verify @refines(p0)` 快路径在某边界字符上多算 1 | `check` 报 `E0112` | `verify` 报等价性证伪并输出令 `fast(x) != p0(x)` 的具体最小反例输入 `x` |

---

## 6. 落地触点清单

| 维度 | 具体受影响文件 / 模块 | 变更内容摘要 |
| :--- | :--- | :--- |
| **语言规范卷** | [`R01`](../reference/01_declarations_expressions_and_control_flow.md)、[`R03`](../reference/03_traits_and_generics.md)、[`R04`](../reference/04_errors_and_effects.md)、[`R05`](../reference/05_modules_blueprints_and_stdlib_surface.md) 及拟建专章（或 `candidate/03_formal_verification.md`） | 写入循环 `invariant`/`decreases`、`ensures_err`、`spec fn`、量词、`ghost`/`proof`、`@verify`/`@trusted`/`@refines`、可证子集及 `uncheck` 联动规则 |
| **文法真值源与生成物** | [`R14`](../reference/14_grammar_reference.md) §1.2、§1.4、§1.5、附录 A → `grammar-sync` 生成物三件套 | 新增上下文关键字清单、循环头/函数头头部子句由解析器层 `skipSemis` 吸收换行（不扩 `LINE_START_CONTINUE`，闭环 `PC1`）、`R14 §1.5` 标题与正文由 14 级更新为 15 级（含 `==>` 与 `catch` 相对位置，闭环 `PC4`）、新增 `SpecExpr` / `LoopContract` / `SpecFnDecl` / `GhostStmt` / `ProofBlock` / `==>` 产生式 |
| **属性真值源与生成物** | [`R16`](../reference/16_attributes_registry.md) → `attr-sync` (`attributes/registry.gen.ts`) | 登记 `@verify`、`@trusted`、`@refines`（初始状态 `vnext`） |
| **诊断真值源与生成物** | [`R15`](../reference/15_diagnostics_registry.md) → `diag-sync` (`diagnostics/registry.gen.ts`) | 在 `R15 §1` 码族表正式新增 **`E08xx` / `W08xx`**（形式化验证专用码族），登记 `jenny check` 前端静态规约语法/纯度/幽灵错误（不占 `E0715+`，留给 `C01`；*2026-12-15 由 `FVH-Q7 = b` 校准：`jenny verify` 独立求解结论归 `fv/types.ts` 报告层*） |
| **编译器前端与核心** | `compiler/src/frontend/{lexer,rd_parser,surface_ast,ast_printer}.ts`、`compiler/src/core/{ast,lower}.ts`、`compiler/src/sema/`、`compiler/src/verify/` | 解析与打印新规约语法（含解析器层循环头 `skipSemis` 换行吸收）；`invariant`/`decreases`/`spec`/`ghost`/`proof` 类型与纯度/非泄漏检查；降级前完整擦除确保 `backend/js` 与 `backend/c99` 零感知 |
| **独立验证管线（新增）** | `compiler/src/fv/{index,types,vir,vir_lower,loop_cut,vcgen,smt_emit,solver_proc,counterexample,lean_emit,cache}.ts` | 实现 VIR（含视图别名描述符）、四步循环消解、SSA 被动化、SMT-LIB2 编码与 `z3`/`cvc5` 子进程通信、反例解码、离线证明凭证与 Lean 4 导出器 |
| **CLI 与审计联动** | `compiler/src/jenny.ts`、`compiler/src/jenny_cli.ts`（静态字面量 `import()` 懒加载 `fv/`）、`compiler/src/query/`（规划中）、`tools/formal_check.ts` | 新增 `jenny verify <target> [--level=...] [--target-bits=32\|64] [--solver=z3\|cvc5] [--emit-test] [--emit-lean] [--tcb-report] [--json]`；Phase 2 增加 `--runtime-checks=all\|unproven\|none`；对接 `safety` TCB 账本与 `formal/` |
| **语料与门禁** | `compiler/tests/spec_corpus/`、`compiler/tests/fv/`、`compiler/tools/regress.ts`、`docs/design/specs/tests/regression_catalog.md` | 新增规约语法往返/正反例语料与验证器自身 Soundness 变异反例测试套件 |

---

## 7. 分阶段实施拆分（MVP → V1 → V2）

严格防止一次性过度工程化，拆为三个独立可验收的递进阶段：

| 阶段 | 范围与交付物 | 依赖前置 | 阶段验收标尺 |
| :--- | :--- | :--- | :--- |
| **Phase 1：MVP**<br>*(无量词核心自动验证：`FVM-1` / `FVM-2` / `FVM-3a` / `FVM-3b` / `FVM-4`)* | • 上下文语法：循环 `invariant` + `decreases`、函数 `decreases`（`.jn` 侧）、`@verify`（`FnDecl`/`StructDecl`）、`@trusted`<br>• `compiler/src/fv/` 核心链：`Tier V-Core-MVP` 标量 + 视图别名描述符（`[]T`/`mut []T`/`[N]T`）+ 聚合体/透明泛型 `Elem_T` → VIR → Loop Cut → SSA → SMT-LIB2 → `z3`<br>• `jenny verify` CLI（`--level=panic_free\|contracts\|full`、`--target-bits=32\|64`、`--tcb-report`、`--json`、反例解码）；**Phase 1 不改 `uncheck`/`E0711` 口径** | `P-41` + `formal_verifier_mvp_design.md` 联合拍板；`FVM-1` 排入车道 B 队列，`FVM-2` 起验收机装 Z3 | 能对受检版 `binary_search`（含 `lo + (hi - lo) / 2`）与 `std.slice.ops` 选定纯函数副本证毕零溢出/零越界/停机；对 N1/N2/N3 与 10 项 Soundness 变异反例 100% 检出精确 `sat` 模型 |
| **Phase 2：V1**<br>*(完整规约世界 + 离线证明凭证 + 运行期检查档位)* | • 补齐 `spec fn`、`forall`/`exists`（自动 Trigger）、`==>`、`ghost`/`proof`/`assume`、`ensures_err` 与容器逻辑投影<br>• 上线 `.jenny-cache/fv/` 离线证明凭证（`P41-Q9`）、构建期 `--runtime-checks=all\|unproven\|none`（`P41-Q13`）、反例一键生成 `jenny_test`（`--emit-test`）与 `TraitDecl` `@verify`<br>• 支持 `z3` / `cvc5` 双求解器切换 | Phase 1 验收 + `library/std` 初成 | 对 `library/std` 选定核心纯模块跑通功能契约证毕 + 凭证消费/失效闭环 + `unproven` 档消检/放行 `uncheck` + 变异反例 100% 拦下 |
| **Phase 3：V2**<br>*(高保障 Lean 4 导出与 `@refines` 等价收敛闭环)* | • 落地 `@refines(ref_fn)` 等价性验证（SMT 快慢双轨自动消解 + 不等价反例）<br>• 落地 `fv/lean_emit.ts`（VIR → Lean 4 导出器），接入 `formal_check.ts` 零 `sorry` 核验<br>• 与 `compiler_query_and_audit_design.md` §6 的多轮等价棘轮收敛流程合流 | Phase 2 验收 + `compiler_query_and_audit_design.md` Phase C | 至少 2 个 `std` 极热算子跑通“$P_0 \to P_k$ `@refines` 证毕 + C99 实测提速”端到端闭环（具体加速比待实测） |

---

## 8. 回测反查（对照 [`regression_catalog.md`](../tests/regression_catalog.md) §2）

落地本提案时，按改动规范位置反查须联动回归以下公理与套件：

| 触及规范位置 | 关联公理 | 必跑回归与核验项 |
| :--- | :--- | :--- |
| `R14` 文法 / 关键字 / ASI / 优先级 | 前端解析与往返恒等 | `E1`（`grammar-check`）、`E5`（文法自检）、`E6`（词法与 ASI）、`E8`（解析与往返打印，验证新上下文关键字不误伤普通标识符） |
| `R15` / `R16` 诊断与属性注册表 | 真值源一致性 | `E2`（`diag-check`）、`E3`（`attr-check`）、`E11`（诊断计数快照）、`E15`（`spec_audit` 零债门禁） |
| `R04 §5.3`（`uncheck` 围栏与 `BoundsProver`） | `A8` | `E14`（35 号 K0 公理语料）、`E16`（`E0711` / `E0202` 语料，严防增强证明时误放行越界或结构修改） |
| `R05 §2.2`（契约与 `.jni`/`.jn` 配对）与 `R03`（Trait 契约继承） | 契约一致与运行期兜底 | `E9`（语义）、`E16`（`E0114`/`E0507`/`E0508`）、`E20`（`jrt` 参考执行，确保擦除后常规运行与 Debug 契约断言 100% 零退化） |
| `compiler/src/fv/` 与 `formal/` 边界及零拖慢 | `E37` / `E38` / `E42` / `E43` / `E51` / `E52` | `E37`（`tools/state_guard.ts` 无模块级可变状态守卫）、`E38`（`jenny check` 耗时守卫，锁死零拖慢）、`E43`（导入方向守卫，严防 `fv/` 污染 `frontend`/`sema`/`verify`/`backend`/`runtime`）、`E51`（纯 Node `fv` 单元与 SMT-LIB2 快照，恒跑）、`E52`（Z3 实跑变异健全性套件，无 Z3 显式 `SKIPPED(no z3)`）、`E42` + `formal_check.ts`（Phase 3 接入 Lean 4 导出时） |

---

## 9. 已拍板裁定清单（`P41-Q1`～`P41-Q13`，2026-12-12 整案拍板）

2026-12-12 用户结合两轮独立评审（[附录 A](#附录-a独立红队评审claude-acceptance2026-12-11) 与 [附录 C](#附录-c第二轮定点复核claude-acceptance2026-12-12)）完成 **`P41-Q1`～`P41-Q13` 整案拍板**（工程细项 `MVP-Q1`～`Q10` 同步整案拍板见 [`formal_verifier_mvp_design.md`](../../tools/formal_verifier_mvp_design.md) §8；顺带登记的既有偏差 [`D466`](../../../ledger/compiler.md#d466) 已同步裁定选 **A 严格报 `E0105`**）：

| 编号 | 裁定议题 | 拍板决议 |
| :-: | :--- | :--- |
| **`P41-Q1`** | **量词语法定型（Phase 2，严守 `E0110` 禁 `::` 铁律）** | ✅ **已拍板（A）**：采用 `forall i: isize => <expr>` / 多绑定强制加括号 `forall (i: isize, j: isize) => <expr>` 及区间语法糖 `forall i in a..b => <expr>`，与 `match` 臂箭头一致，0 词法冲突。 |
| **`P41-Q2`** | **逻辑蕴含运算符记号与优先级（Phase 2）** | ✅ **已拍板（A）**：引入三字符规约专用算符 `==>`（仅在 `SpecExpr` 合法；`R14 §1.5` 扩为 15 级，置于第 14 级右结合、低于 `||`(11)/`??`(12)/`|>`(13)/`catch`、高于顺延至第 15 级的赋值；同步改 `R14 §1.5` 标题与正文“14 级”表述）。 |
| **`P41-Q3`** | **规约层抽象数学类型（`int` / `Seq<T>` / `Set<T>` / `Map<K, V>`）命名空间定位（Phase 2）** | ✅ **已拍板（A）**：在 `library/builtin/spec.jni`（或内建 `std.spec`）中以 `@builtin(spec_type)` 声明，仅在 `spec` / `ghost` / `proof` 上下文允许出现（越界报 `E08xx`），不污染普通生产命名空间。 |
| **`P41-Q4`** | **浮点数 `f32`/`f64` 建模策略（MVP 失败关闭，Phase 2 扩展）** | ✅ **已拍板（A）**：Phase 1 MVP 遇到浮点直接失败关闭；Phase 2 默认将浮点算术**及浮点比较运算**统一按未解释函数处理，并提供显式 `--fp-ieee` 选开档切至 SMT `FloatingPoint` 理论。 |
| **`P41-Q5`** | **`uncheck(seq...)` 在 `jenny check` 与 `jenny verify` 之间的职责边界（衔接 `P41-Q9` / `P41-Q13`）** | ✅ **已拍板（A）**：`jenny check` 永不拉起求解器，Phase 1 不改 `uncheck` / `E0711` 口径；Phase 2 引入离线证明凭证（`P41-Q9`），仅在凭证有效且符合 `P41-Q13` 档位时放行 `uncheck`。 |
| **`P41-Q6`** | **形式化验证专用诊断码的归属码族（`R15 §1`）** | ✅ **已拍板（A）**：先更新 `R15 §1` 码族表，将**全部** FV 诊断统一划入全新码族 **`E08xx`**，`W08xx` 仅用于提示类（如 Trigger 缺失），不占用 `E0715+`（留给 `C01`）。 *(2026-12-15 由 [`FVH-Q7 = b`](../../tools/fv_hardening_and_contract_audit_design.md#4-已拍板工程裁定清单fvh-q1fvh-q82026-12-1415-整案拍板) 用户确认校准：`R15 §2` 的 `E08xx`/`W08xx` 专收 `jenny check` 前端静态规约诊断，`jenny verify` 求解结论与报告级提示归 `fv/types.ts` 报告层。)* |
| **`P41-Q7`** | **SMT 求解器分发、跨平台探测与版本锁定** | ✅ **已拍板（A）**：复用 `tools/formal_check.ts`“零入库二进制 + 自动探测 + 失败关闭”模式（`--z3-bin` → `JENNY_SMT_BIN` → `.jenny-cache/tools/z3` → `PATH`），规定最低 Z3 版本（`>= 4.12.0`）并将版本号写入报告与凭证键；`FVM-2` 起验收环境预装 Z3。 |
| **`P41-Q8`** | **契约运行期断言（Debug/Release）与 `jenny verify` 的联动（衔接 `P41-Q13`）** | ✅ **已拍板（A）**：Debug 构建下可执行 `requires`/`ensures`/`invariant` 始终保留运行期断言；Release 构建允许关闭用户契约断言；内建算术与边界检查的消除统一受 `P41-Q13` 三档约束。 *(注：此处可执行 `invariant` 专指 `struct invariant`；循环 `invariant` 按 `R05 §2.2` 在运行期透明擦除。)* |
| **`P41-Q9`** | **离线证明凭证与官方仓库入库重验签名随包协议（闭环 `PB2`）** | ✅ **已拍板（A，2026-12-12 补充细化）**：Phase 1 不做凭证与构建消检；Phase 2 支持双轨合法凭证——① 本地 `jenny verify` 生成凭证（`.jenny-cache/fv/`）；② **官方仓库（或 `Tapestry.toml` 显式配置公钥的受信私有仓库）入库时丢弃上传凭证、独立重跑 32/64 位双字长 `jenny verify` 并数字签名后随包分发的离线凭证**（下游验签+核对完整指纹即可免装 Z3、免重验直接复用，并透传 `@trusted` 清单至 `--tcb-report`）；无签名随包 JSON 一律失败关闭回退 `all`/`E0711`；声明性 `verify-report.json` 可选随包但不作消检信任根；Phase 3 Lean 4 证明项可进一步脱离仓库私钥信任。 |
| **`P41-Q10`** | **三档验证级别语义与跨档组合原则（闭环 `PM3`）** | ✅ **已拍板（A）**：采用 §3.1.1 三档表（`panic_free` 仍检循环 `invariant`、`contracts` 增检 `ensures`/`struct_invariant`、`full` 增检 `decreases`）与“被假设即须同次证毕或记 TCB”铁律。 |
| **`P41-Q11`** | **`.jn` 私有函数 `@verify` 与函数 `decreases` 的书写侧（闭环 `PM2`）** | ✅ **已拍板（A）**：有 `.jni` 同键声明者 `@verify` 按声明属性配对，仅存在于 `.jn` 的非 `pub` 私有函数允许直接标 `@verify`；函数 `decreases` 仅写于 `.jn` 实现侧（不进 `E0114` 配对，`.jni` 写则报错）。 |
| **`P41-Q12`** | **MVP 切片编号避撞（避开 `R05 §1.1` 字段可见性 `FV-1`～`FV-12`）** | ✅ **已拍板（A）**：全部 MVP 实施切片统一命名为 **`FVM-1`、`FVM-2`、`FVM-3a`、`FVM-3b`、`FVM-4`**。 |
| **`P41-Q13`** | **构建期运行期检查档位与域内存安全独立档位（闭环 `PM6`）** | ✅ **已拍板（A，2026-12-12 补充细化）**：Phase 2 随 `P41-Q9` 同批改规范，新增三档 `--runtime-checks=all\|unproven\|none`（默认 `all` 保 L0；关闭后溢出按 `-fwrapv` 补码回绕、越界为 UB；仅覆盖算术与内建下标/尺寸检查；支持 `Tapestry.toml [build]` 按包配置，写进构建指纹与 TCB 审计，`jrt` 恒检查）；**域内存安全检查（Arena / Handle 存活与代际校验）另设独立配置档位**，与 `--runtime-checks` 解耦，绝不随 `--runtime-checks=none` 隐式关闭。 |


---

## 附录 A：独立红队评审（claude-acceptance，2026-12-11）

- **评审方**：`claude-acceptance`（非作者；本提案与 MVP 设计均由 `agy-design` 起草）
- **交接单**：[`T-20261211-p41-and-fv-mvp-review`](../../../handoff/T-20261211-p41-and-fv-mvp-review.md)
- **基线**：`develop` @ `f1aef1080`（独立 worktree，分支 `T-20261211-p41-and-fv-mvp-review`）；正文未改动，只追加本附录
- **探针**：[`docs/tests/2026-12-11_p41_fv_mvp_review_probes/`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/README.md)，`bash run_probes.sh <仓库根>` 实测 **22/22 符合预期**（只断言现行编译器 / `jrt` 行为）
- **修订记录**：2026-12-12 按用户意见（Release 关闭用户断言可接受；内建检查是否执行交给用户在构建选项中配置），把原 Blocker PB1 降为 Major 并改写为 PM6，新增 `P41-Q13`，同步改写 `P41-Q8` 意见；其余结论未变
- **姊妹附录**：工程设计侧的健全性问题（视图别名、循环剪切、struct invariant 等）写在 [`formal_verifier_mvp_design.md` 附录 A](../../tools/formal_verifier_mvp_design.md)，本附录只交叉引用

### A.0 结论

**需修订后再拍板。** Blocker 1 / Major 6 / Minor 6（2026-12-12 修订：原 Blocker PB1 按用户方向降为 Major PM6，见本附录头部“修订记录”）。

- 方向成立：opt-in、`jenny check` 不引入求解器、上下文关键字、失败关闭、TCB 记账，这几条原则都对。
- 问题集中在“证明结论怎么被构建消费”：
  1. **Blocker PB2**：`uncheck` 从 `jenny verify` 到 `jenny build` 没有闭环；
  2. **Major PM6**：用 `requires` 当前提证出的结论能否用来删除内建检查，改由构建期运行期检查档位决定，交给用户配置（新增 `P41-Q13`）。
- 这两条决定 `P41-Q5` / `P41-Q8` 怎么写，须先定。
- 实测与推导的界线：本机**没有 z3**（`which z3` 为空），本附录关于求解器行为（判定性、耗时、`rlimit`）的判断都是**推导**，没有实测。`jn_tdiv` / `jn_trem` 用 JS 按 SMT-LIB 2.6 `Ints` 理论的定义逐点核对，见姊妹附录 A.1。

### A.1 基线复测（§1.2 B1–B4，`f1aef1080`）

| 探针 | 提案记录（`996afaff`） | 本轮实测 | 结论 |
| :-: | :-- | :-- | :-- |
| B1 | `E0711` 1 条 | `check` 退出 1，`E0711_UNPROVEN_BOUNDS_CONTAINMENT`（`b1` 第 8 行 `haystack[mid]`） | 一致 |
| B2 | `E0105` 5 条 | `check` 退出 1，5 条诊断。首条是 `while i < n` 行尾 ASI 注入 `;`、期望 `{`，次条是 `invariant` 处期望表达式 | 一致 |
| B3 | `E0112` 1 条 | `check` 退出 1，`E0112_UNKNOWN_ATTRIBUTE`。诊断文案仍写“未在 next/09 登记”（旧卷号，属 `todo.md` §3 `Spec-Clean-Cutover` 后续 ② 已登记范围） | 一致 |
| B4 | `check` 零诊断 | `check` 零诊断。`jrt` 下 `bad_abs(5)` 通过，`bad_abs(100)` 报 `CONTRACT_VIOLATION: ensures 不成立` | 一致，并补了运行期一侧 |

`996afaff` 之后的 `Ref-*` / `Std-Found-*` / `FFI-1` 没有改变这四条结论。§1.2 的基线提交号建议更新为本轮。

### A.2 Blocker

> **PB1 已于 2026-12-12 降为 Major，改写为 A.3 的 PM6。** 用户意见：Release 关闭用户断言可以接受（与 C/C++ 的惯例一致）；内建检查是否在运行期执行，交给用户在构建选项中配置。

**PB2　`uncheck` 从验证到构建没有闭环（交接单 §2.2 第 4 条）**

- `P41-Q5` A 与 MVP 设计 `MVP-Q3` A 合起来是：`jenny check` 仍报 `E0711`，`jenny run` / `jenny build` 绝不放行未证毕 `uncheck`。
- 但两份文档都没有定义“`jenny verify` 的证明如何被 `build` 消费”。结果是：
  - §3.5 示例 A 与 §5 P1 的二分查找**永远无法构建**。
  - P1“落地后”列写“`check` 零诊断（或按 `P41-Q5` 交 `verify` 放行）”，与 MVP §6.1“绝不允许 `build` 跳过 `E0711`”自相矛盾。
  - MVP `FV-3` 的验收标尺“`B1` 闭环”无法达成。
- 现行 `BoundsProver` 的公理来源只有 `guard` 路径与线性区间（[`R04 §5.3`](../reference/04_errors_and_effects.md#53-uncheck-免检围栏mask-unsafe-与朴素-boundsprover)），不使用 `requires`。这正好让 `uncheck` 在任何构建下都不依赖调用方守约；SMT 一旦引入 `requires` 前提，放行后的安全性就取决于 PM6 的检查档位。
- **建议**：
  1. **Phase 1 解耦**：不改 `uncheck` / `E0711` 口径。示例 A 改为围栏外受检下标 `haystack[mid]`，由 `verify` 证 `index_bounds`（只报告，不消检）。
  2. **新增待裁定项 `P41-Q9`（证明凭证）**：Phase 2 定义构建可离线核验的证明凭证。键至少含规范化 VIR、被调方契约哈希、字长 `P`、`FV_VER`、求解器版本。凭证缺失或过期时：普通下标保留运行期检查；`uncheck` 报 `E0711`。凭证若依赖入口假设：`all` 档下不据此删检查、也不放行 `uncheck`（仍报 `E0711`）；`unproven` / `none` 档下可以（PM6）。

### A.3 Major

**PM1　循环契约后 `{` 另起一行仍会断句；修法应走解析器而不是只扩词法续行集**

- 实测 [`x1`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/x1_brace_on_own_line.jn)：`while i < n` 换行再写 `{`，今天就报 `E0105`。
- §3.5 示例 A 的 `decreases hi - lo` 之后 `{` 另起一行。按 §3.2 第 3 条只把 `invariant` / `decreases` 加进 `R14 §1.4` 第 3 条，这一行**仍会断句**。
- 函数头早已在解析器层吸收 ASI 分号：[`rd_parser.ts`](../../../../compiler/src/frontend/rd_parser.ts) 第 1237 行（契约循环内 `skipSemis`，注释“C1.2 已固化”）与第 1267 行（头与块之间）。所以函数头的 `decreases` 根本不需要进词法续行集。
- 导出副本变异：把 `decreases` 加进 `LINE_START_CONTINUE`（[`lexer.ts`](../../../../compiler/src/frontend/lexer.ts) 第 100 行）后，[`x2`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/x2_decreases_as_ident_line_start.jn)（行首 `decreases = decreases + x`）仍能通过。
  - 原因是解析器本来就接受同一行两条语句之间不写 `;`（见 PMi5）。
  - 所以“扩词法集会误伤变量名”**不成立**。我原先怀疑会误伤，实测否定。
- **建议**：循环头比照函数头。条件 / 迭代源之后先 `skipSemis`，再识别 `invariant` / `decreases`（上下文关键字只在“完整表达式之后”的子句位识别，这里不存在 LL(1) 歧义），最后 `skipSemis` 再期望 `{`。
  - 同时在 `R14 §1.4` 明文写出“头部子句之间与头块之间吸收换行”。现行 `R14` 对函数头这一行为也没有明文，属既有文法缺口。
  - 交接单问的 `while a < decreases { … }` 与 `val decreases = 1`：前者 `decreases` 处在操作数位，按标识符解析；后者不在循环头子句位。两者都无歧义。`R14 §1.4.1` 第 2 条的构造表达式抑制须补列 `decreases`。

**PM2　`.jn` 私有函数怎么标 `@verify`、`decreases` 写在哪一侧没有定义（交接单 §2.2 第 3 条）**

- §3.1 把 `@verify` 定为声明属性，“写在 `.jni` 中”。按 [`R16 §3`](../reference/16_attributes_registry.md) 第 6 条，声明属性参与 `.jni`/`.jn` 配对比较。
- 只存在于 `.jn` 的私有助手（如 std `reverse_halves`）没有 `.jni` 声明，按现文**无处可标**。
- 实测 [`x11`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/x11_private_fn_contract.jn)：`.jn` 私有函数现行可写 `requires`，并在 Debug 织入断言。
- **建议**：
  - `@verify` 对“有 `.jni` 同键声明的函数”按声明属性配对（`.jn` 可省略沿用，两侧都写须一致）；对“只在 `.jn` 的非 `pub` 函数”允许直接写在 `.jn`。
  - 函数 `decreases` 属于实现细节，只写在 `.jn`，不进 `E0114` 配对比较，`.jni` 写了报错。
  - 列为新待裁定项 `P41-Q11`。

**PM3　`"panic_free"` / `"contracts"` / `"full"` 三档语义与跨档组合没有定义**

- 两份文档都只说“受 `--level` 控制”，没有“哪档检查哪类目标”的表。
- 健全性要求“被假设的事实必须在同一次验证中被证明或记入 TCB”，但目前没有这条原则：
  - 循环剪切的 Havoc 依赖 `assume(I)`，所以 `panic_free` 档也必须检查循环不变式的基例与归纳步；
  - 调用方 `assume(g.ensures)` 只有在 `g` 已按 ≥ `contracts` 档证毕时才成立；
  - `full` 档假设被调方停机，须对被调方停机性同样要求。
- **建议**：在 §3.1 补档位表，并写明这条原则，列为新待裁定项 `P41-Q10`。细节见姊妹附录 MM4。

**PM4　§4.2“彻底免除别名建模”的前提说得过满**

- 跨形参不相交成立：实测 [`x14`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/x14_overlapping_mut_views_as_args.jn)，同根重叠子视图、两次 `as_mut_slice()` 作两个实参，都被 `E0106` 拒绝。
- 但**函数内**仍有视图别名：`slice_mut` / `split_at_mut` 子视图、`var rest: mut []T = s` 视图重绑、返回视图的函数（std `split_first_mut`）。经子视图的写入对父切片可见，见 [`x10`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/x10_slice_mut_write_through.jn)。
- 另外，默认模式的 `s: mut []T` 形参同样把元素写回调用方（[`x15`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/x15_default_mode_mut_slice_param_writes.jn)），不止 `mut` 模式形参。
- **建议**：措辞改为“免除跨形参与堆别名建模，函数内视图按根位置 + 偏移的别名描述符建模”，细节见姊妹附录 MB1。

**PM5　`@trusted` 圈定语句的语义须写成“跳过证明、保留状态效应”**

- §3.1 写“跳过目标函数体或单条语句的静态证明”。如果实现把被信任的语句整条不翻译，它写入的变量会保持旧值，后续推理就不健全。
- **建议**：
  - 语句级 `@trusted` 的含义写成：语句内的目标不检查、记入 TCB，但其写入集照常 havoc（或照常建模）。
  - 函数级 `@trusted`：函数体不验证，对调用方按 `.jni` 契约摘要，并记入 TCB。

**PM6（原 PB1，2026-12-12 按用户方向降级）　须定义构建期“运行期检查档位”，验证结论才知道能删哪些检查**

- **用户方向（2026-12-12）**：Release 关闭用户断言可以接受。内建检查是否在运行期执行，交给用户在构建选项中配置：程序已充分验证的，可以关闭检查换性能；对安全有绝对要求的，打开检查。
- **问题的准确范围**：
  - Release 关闭用户 `requires` / `ensures` / `invariant` 断言本身没有问题，这就是现行 [`R05 §2.2`](../reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证)。
  - 冲突只在一处：`jenny verify` 以入口 `requires`（以及 `pub fn` 入口的 struct `invariant`）为前提证出的结论，如果拿去删除**内建**下标 / 尺寸检查或放行 `uncheck`，未验证的调用方一旦违约，后果就从“报 `INDEX_OUT_OF_BOUNDS`”变成越界读写。
  - 现行规范把内建检查定为始终检查（R05 §2.2、R04 §6.5），溢出定为开发与发布构建语义相同（R02 §1.3）。所以让用户关闭内建检查，是对现行 L0 承诺的修改，按铁律 3 须走提案、同批改规范。
- **现成例子仍然有效**：std 的 [`chunks_mut`](../../../../library/std/slice/ops.jn)（第 93 行注释）和 `rotate_right`（第 134 行）是按“契约会被擦除、内建故障仍在”来写的；[`x11`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/x11_private_fn_contract.jn)、[`x16`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/x16_pub_field_breaks_invariant.jn) 实测违约只在 Debug 断言处被拦下。档位说明须写明：关闭内建检查会连带拆掉这类兜底。
- **建议的档位设计（列为新待裁定项 `P41-Q13`）**：
  1. **三档** `--runtime-checks=all|unproven|none`：
     - `all`：默认，等于现状；
     - `unproven`：只删 `jenny verify` 证毕的检查（允许依赖入口 `requires`，风险限于已验证代码被未验证调用方违约调用）；
     - `none`：全部关闭。
  2. **关闭后的语义**：
     - 溢出定义为二进制补码回绕，不留未定义行为（C99 输出配 `-fwrapv`，避免有符号溢出被 C 优化器利用）；
     - 下标 / 切片越界为未定义行为；
     - 除零在 C 中同样是未定义行为，单独决定是否纳入开关。
  3. **覆盖范围**：首期只覆盖算术（溢出、除零、移位）与内建下标 / 尺寸检查。Arena / handle 失效检查（`ARENA_STALE_ACCESS`）与运行期借用冲突（`RUNTIME_BORROW_VIOLATION`）是域内存安全底线，不纳入或另设档位。
  4. **作用范围**：按包配置（`Tapestry.toml` `[build]`），根包设置是否传到依赖包由用户显式指定。
  5. **审计与缓存**：档位写进构建指纹、缓存键与 `.jnsum`（比照 `gc_policy`）；`jenny verify --tcb-report` 与 `jenny query --lens safety` 列出以 `unproven` / `none` 构建的包。
  6. **参考执行**：`jrt` 作抽象机裁判，在任何档位下都照常检查。
  7. **L0 表述**：L0 保证改为“在 `all` 档下成立”；`unproven` / `none` 档下被删除的检查记入用户的 TCB。
- **与 PB2 的关系**：`unproven` 档要知道哪些检查已经证过，`build` 同样需要消费 `verify` 的证明凭证（`P41-Q9`），所以 PB2 仍是 Blocker。
- `P41-Q8` 的意见随之改写，见 A.5。

### A.4 Minor

- **PMi1**　`P41-Q6`：`R15 §1` 码族表现在没有 `E08xx`。`E07xx` 的定位是“并发、锁、`.await`、边界证明”，`C01`（`v0.4`）还会继续占用 `E07xx` 号段。建议全部 FV 诊断（含语法 / 纯度静态错误）统一进新码族 `E08xx`，先改 `R15 §1` 码族表；`W08xx` 只用于提示类（如 Trigger 锚点缺失）。
- **PMi2**　`==>` 优先级：`R14 §1.5` 已是 14 级，第 12 级是 `??`。§3.3“拟扩展为第 12 级、低于 `||`”与现表冲突。须写明插在 `||`（11）与 `??`（12）之间并整体重编号，同时说明与 `??` / `|>` 的相对位置。
- **PMi3**　§3.5 示例 A 的 `forall i: isize, j: isize => …` 违反 `P41-Q1` 自己的文法（多绑定须加括号）。在 `match` 臂里，逗号还会和臂分隔符混淆。
- **PMi4**　`P41-Q4` 浮点按未解释函数建模时，比较运算也须未解释，或按 NaN 语义建模。`NaN` 破坏三歧性，若用实数序公理会证出假结论。
- **PMi5（既有偏差，非本提案引入）**：[`x17`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/x17_same_line_two_stmts_no_semi.jn) 实测现行解析器接受同一行两条语句之间不写 `;`（`val x: i64 = 2 decreases = decreases + x` 零诊断）。这与 `R14 §1.4`“同一行书写多条语句时才使用 `;` 分隔”不符。2026-12-12 经用户同意登记为 [`D466`](../../../ledger/compiler.md#d466)（待裁定）。另：附录 A `Block` 产生式本身不含分隔记号，正文与 EBNF 自相矛盾，编译器随 EBNF。
- **PMi6**　§6 触点表遗漏 CLI 实际入口 `compiler/src/jenny_cli.ts`。§8 回测表未列 `E38`（检查耗时守卫），而“`jenny check` 零拖慢”正需要它锁定。

### A.5 待裁定项逐项意见（`P41-Q1`～`Q8`）

| 编号 | 意见 | 说明 |
| :-: | :-- | :-- |
| `P41-Q1` | 同意 A，附条件 | 多绑定一律加括号，修正示例（PMi3）；只在 Phase 2 落地 |
| `P41-Q2` | 同意 A，附条件 | 按 PMi2 给出新级位置与重编号；`==>` 作独立记号按最长匹配，不破坏现有程序（`a ==> b` 今天本来就是解析错误） |
| `P41-Q3` | 同意 A | 规约类型只在 `spec` / `ghost` / `proof` 上下文可见，越界使用须有专用诊断 |
| `P41-Q4` | 同意 A，附条件 | 见 PMi4；MVP 对浮点一律失败关闭，与此一致 |
| `P41-Q5` | **须先补清细则再拍板** | A 的方向（`check` 不拉求解器）对，但缺闭环（PB2）。建议 Phase 1 不移交 `uncheck`，Phase 2 走 `P41-Q9` 证明凭证 |
| `P41-Q6` | **推荐修改后的 A** | 全部 FV 诊断进新码族 `E08xx`，先改 `R15 §1`，不占 `E0715+`（PMi1） |
| `P41-Q7` | 同意 A，附条件 | 补最低 z3 版本与版本号入报告 / 缓存键。本机当前无 z3，`FV-2` 起的验收环境须先装 |
| `P41-Q8` | **推荐修改后的 A** | Release 关闭用户断言照常允许（用户 2026-12-12 意见）。“消除边界检查”一项改按 `P41-Q13` 档位执行：`all` 档不删依赖入口假设的内建检查，`unproven` 档可删已证检查，`none` 档全关。B（Debug 断言也随验证关闭）不取 |

### A.6 补列待裁定项

| 编号 | 议题 | 建议 |
| :-: | :-- | :-- |
| `P41-Q9` | 证明凭证与构建消费（PB2） | Phase 1 不做；Phase 2 定凭证键与失效规则 |
| `P41-Q10` | 验证档位语义与跨档组合（PM3） | 拍板前补档位表与“假设必须同次证明或记 TCB”原则 |
| `P41-Q11` | `.jn` 私有函数 `@verify` 与 `decreases` 的书写侧（PM2） | 按 PM2 建议 |
| `P41-Q12` | MVP 切片编号 `FV-1`～`FV-4` 与现行 `R05 §1.1` 字段可见性规则号 `FV-1`～`FV-12` 重名（编译器 `verify/decl_check/*.ts` 也在用） | 改名，如 `FVM-1`～`FVM-4` |
| `P41-Q13` | 构建期运行期检查档位（PM6，用户 2026-12-12 提出的方向） | 推荐三档 `all` / `unproven` / `none`，默认 `all`；拍板前定清关闭后语义、覆盖范围、按包作用范围与审计记账；属对现行 L0 承诺的修改，须走提案 |

---

## 附录 B：`v2` 修订对账表（agy-design，2026-12-12）

> **依据**：[附录 A（`claude-acceptance` 独立红队评审报告，含 2026-12-12 `PB1 → PM6` 修订）](#附录-a独立红队评审claude-acceptance2026-12-11)（Blocker 1 / Major 6 / Minor 6 + 新增 `P41-Q9`～`Q13`）。附录 A 原文一字未改。

| 评审编号 | 级别 | 原问题摘要 | `v2` 修订落点 |
| :-: | :-: | :--- | :--- |
| **`PB2`** | Blocker | `uncheck` 从 `verify` 到 `build` 无闭环，示例 A 与 `P1` 永远无法构建 | §2、§3.5 示例 A、§3.6、§5 `P1`、§7、§9 `P41-Q5`/`P41-Q9`：Phase 1 解耦不改 `uncheck`/`E0711`（示例 A 改用受检下标 `haystack[mid]`）；Phase 2 定义离线证明凭证 `P41-Q9` 及失效回退规则 |
| **`PM1`** | Major | 循环契约后 `{` 另起一行仍断句，应走解析器而非仅扩词法续行集 | §1.2、§3.2 #3、§6：改为解析器层 `skipSemis` 吸收头部子句间与 `{` 前换行，补 `R14 §1.4` 明文与 `§1.4.1` `decreases` 抑制 |
| **`PM2`** | Major | `.jn` 私有函数无处标 `@verify`，`decreases` 书写侧未定 | §3.1 注释、§9 `P41-Q11`：有 `.jni` 者按声明属性配对，仅在 `.jn` 的非 `pub` 函数允许直接标 `@verify`；函数 `decreases` 仅写 `.jn` |
| **`PM3`** | Major | 三档验证级别语义与跨档组合缺失 | §3.1.1、§9 `P41-Q10`：补齐 `panic_free` / `contracts` / `full` 目标表与“被假设必同次证毕或记 TCB”铁律 |
| **`PM4`** | Major | §4.2“彻底免除别名建模”过满，漏函数内子视图写穿与默认模式 `mut []T` 写回 | §4.2 #1：收紧为“免除跨形参与堆别名”，明确函数内视图走 `(root, offset, len)` 描述符立即写穿模型（对接 MVP §3.3） |
| **`PM5`** | Major | `@trusted` 语句级“跳过证明”可能连写入效应一起跳过致不健全 | §3.1 表：明确语句级 `@trusted` 跳过证明但保留状态效应（写入集照常 `havoc` 或建模并记入 TCB） |
| **`PM6`** | Major | 构建期运行期检查档位缺定义（原 PB1 按 2026-12-12 用户方向降级） | §2、§3.6 #1、§9 `P41-Q8`/`P41-Q13`：完整补入 `--runtime-checks=all\|unproven\|none` 三档、`-fwrapv` 语义、覆盖边界、按包配置、审计缓存、`jrt` 恒检查与 L0 表述边界 |
| **`PMi1`** | Minor | `E08xx` 需入 `R15 §1` 且 FV 静态错不占 `E0715+` | §6、§9 `P41-Q6`：全部 FV 诊断统一归入新建 `E08xx`/`W08xx` 码族 |
| **`PMi2`** | Minor | `==>` 优先级与现行 `R14 §1.5` 第 12 级 `??` 冲突 | §3.3 #2、§9 `P41-Q2`：扩展为 15 级，`==>` 置于第 14 级右结合（低于 `\|\|`/`??`/`\|>`、高于语句级赋值 15） |
| **`PMi3`** | Minor | 示例 A `forall i: isize, j: isize =>` 缺多绑定括号 | §3.5 示例 A、§9 `P41-Q1`：修正为 `forall (i: isize, j: isize) =>` |
| **`PMi4`** | Minor | 浮点未解释建模时比较运算须同步未解释防 NaN 破坏三歧性 | §9 `P41-Q4`：明确浮点比较运算亦按未解释处理，MVP 遇到浮点直接失败关闭 |
| **`PMi5`** | Minor | 既有 `x17` 同行双语句无 `;` 偏差 | 已于 `1be9dfc8` 独立登记 `D466`（非本提案引入） |
| **`PMi6`** | Minor | 触点漏 `jenny_cli.ts`、回测漏 `E38`；另对齐基线 `f1aef108`、切片改名 `FVM-*` 与 `fv/` 依赖边界 | §1.2、§4.1、§6、§7、§8、§9 `P41-Q7`/`P41-Q12` 全部补齐 |

---

## 附录 C：第二轮定点复核（claude-acceptance，2026-12-12）

- **复核对象**：评审分支 `0fafa4492`（`agy-design` 的 `v2` 修订），只读核对本文正文与附录 B；附录 A 与 `1be9dfc83` 逐字一致（脚本比对）。
- **实测基线**：探针目录 [`2026-12-11_p41_fv_mvp_review_probes/`](../../../tests/2026-12-11_p41_fv_mvp_review_probes/README.md) 新增 `x18`、`x19` 后，在当前 `develop` @ `0422c8b2d`（已合入清障包 2）与评审分支基线 `f1aef1080` 上各跑一遍，均为 **24/24 PASS**，现状行为与第一轮一致。`docs_audit` 失效链接 0 个；`spec_audit` 退出码 0。本机仍无 z3，求解器相关判断为推导。

### C.1 结论

**附录 A 的 Blocker 与 Major 全部闭环，可以提交用户对 `P41-Q1`～`Q13` 拍板。** 剩余 5 条 Minor（C.3），都是文字一致性问题，不改变任何待裁定项的方向，可在拍板后定稿时一并修。

### C.2 逐项核对

| 编号 | 核对结果 | 核对依据 |
| :-: | :-: | :--- |
| `PB2` | ✅ 闭环 | §2、§3.6 #2、§5 `P1`：Phase 1 不改 `uncheck` / `E0711`，示例 A 改用受检下标；Phase 2 凭证键与失效回退写清 |
| `PM1` | ✅ 闭环（残留见 C.3 PC1） | 改走解析器层吸收换行；现行函数头确有同一机制（`rd_parser.ts` 契约循环内 `skipSemis`，及“头与块之间”的 `skipSemis`），方案可行 |
| `PM2` | ✅ 闭环 | 与 `R16 §3` 第 6 条（声明属性配对、实现属性只写 `.jn`）一致 |
| `PM3` | ✅ 闭环 | §3.1.1 三档表与组合铁律；`panic_free` 档仍证循环 `invariant` |
| `PM4` | ✅ 闭环 | §4.2 #1 收窄为“免除跨形参与堆别名”。新增 `x18` 实测：同一根的 `mut` 视图与只读视图同时作实参也被拒（`E0106`），跨形参互斥前提再补一维 |
| `PM5` | ✅ 闭环 | 语句级 `@trusted` 保留写入集 `havoc` |
| `PM6` | ✅ 闭环 | §3.6 #1 与 `P41-Q13` 按用户 2026-12-12 方向写入三档、关闭后语义、覆盖边界、按包配置、审计与 `jrt` 恒检查 |
| `PMi1`～`PMi6` | ✅ 闭环（`PMi2` 残留见 PC4） | `E08xx` 码族；`==>` 第 14 级与现行 `R14 §1.5`（`??` 12、`\|>` 13、赋值 14）核对无冲突；示例 A 量词加括号；浮点比较未解释；`D466` 已登记；触点与回测补齐 |
| `P41-Q9`～`Q13` | ✅ 已入 §9 | 推荐项与附录 A 意见一致 |

### C.3 残留问题（Minor 5）

- **PC1　§6 触点表与 §3.2 #3 矛盾**：§6“文法真值源”一行仍写“ASI 续行补充 `invariant`/`decreases`/`ensures_err`”，而 `PM1` 已改走解析器层、不扩续行集。建议改为“循环头 / 函数头头部子句由解析器吸收换行（不扩 `LINE_START_CONTINUE`）”。
- **PC2　§4.2 #3 与 MVP 有界内联矛盾**：本文写“对内部调用绝不内联展开 `g` 的函数体”，MVP §3.5 #2（`MVP-Q8`）却对私有非递归无契约助手做深度 4 的有界内联。建议本文补上这一例外，并注明以 `MVP-Q8` 为准。
- **PC3　§4.5 缓存键漏字长 `P`**：§3.6 的凭证键与 MVP §3.4（“证明结果按 `P` 分键”）都含 `P`，§4.5 的缓存键却没有。若规范化 VIR 不显式带 `P`，64 位证毕结果可能被 32 位验证命中复用，造成假通过。建议缓存键显式加入 `target_word_size_P`。
- **PC4　`==>` 入表后的连带修改**：需说明 `==>` 与 `catch` 的相对位置（现行 `catch` 写作“低于第 13 级、高于第 14 级赋值”）；拍板合入时同步改 `R14 §1.5` 标题与正文中的“14 级”字样（如第 4 行“全语言 14 级算符”）。
- **PC5　基线提交号不一致**：§5 表前注释仍写“B1–B4 已在 `develop @ 996afaff` 上实测”，与 §1.2 的 `f1aef108` 不一致；可改为 `f1aef108`，或注明本轮在 `0422c8b2d` 复测一致。

### C.4 对待裁定项的影响

无。`P41-Q1`～`Q13` 的推荐方案均可按现文拍板；PC1～PC5 建议在拍板后定稿时由起草方一并修订，不需要再安排一轮复核。

---

## 附录 D：整案拍板与 `PC1`～`PC5` 定稿修订记录（agy-design，2026-12-12）

- **用户拍板结论（2026-12-12）**：`P41-Q1`～`Q13` 全部按推荐 **A** 拍板，并补充两项明文细化：① `P41-Q13` 域内存安全检查（Arena / Handle）另设独立配置档位，与 `--runtime-checks` 解耦；② `P41-Q9` 离线凭证支持本地凭证与官方仓库入库重验（32/64 位）数字签名随包凭证双轨来源，下游验签+指纹匹配即可免装 Z3、免重验复用。顺带偏差 [`D466`](../../../ledger/compiler.md#d466) 拍板选 **A**（严格报 `E0105`）。
- **附录 C 残留 Minor 闭环（5/5）**：
  - `PC1`：§6 文法触点改为“解析器层 `skipSemis` 吸收换行（不扩 `LINE_START_CONTINUE`）”；
  - `PC2`：§4.2 #3 补齐同模块私有非递归无契约助手有界内联例外（对齐 `MVP-Q8`）；
  - `PC3`：§4.5 缓存键显式加入 `target_word_size_P`；
  - `PC4`：§3.3 #2 与 §6 补齐 `==>` 与 `catch` 相对位置及 `R14 §1.5` “14 级→15 级”正文同步要求；
  - `PC5`：§5 注释基线号统一为 `develop @ f1aef108`（附二轮 `0422c8b2d` 24/24 复测一致说明）。
