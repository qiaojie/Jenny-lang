# AI 编码摩擦台账（`AFxx`）

> **定位：** 记录 `std_factory` 流水线编码与验收期间沉淀的 AI 语言摩擦、Skill 缺口、诊断处方薄弱点、编译器缺陷与规范人体工学问题（编号前缀 `AFxx`），由 [`tools/preflight.ts`](../../tools/preflight.ts) 第 7 项自动守卫。
> **治理规则：** 遵循 [`2026-11-28_orchestrator_std_extension_plan.md`](../plan/archive/2026-11-28_orchestrator_std_extension_plan.md) §2.5 五向归因（`SKILL_GAP` / `DIAG_RECIPE_WEAK` / `COMPILER_DEFECT` / `SPEC_FRICTION` / `MODEL_FLOOR`）与 [`docs/ledger/README.md`](./README.md) §2 卡片模式维护铁律（状态轨迹只许追加，总览表与条目详情须一一对应；验收线新增条目的占位号形如 `` `AF_NEW_<N>` ``，由 [`tools/ledger_seq.ts`](../../tools/ledger_seq.ts) 收单时原子领号替换；Skill 文档见 [`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md)）。

## 总览

| ID | 摘要 | 来源 | 归属 | 优先级 | 状态 | 排期 |
| :-- | :-- | :-- | :-- | :-: | :-: | :-- |
| [**AF1**](#af1) | `Vec`/`[N]T.as_slice()` 跟随宿主可变权限（不打 `!ro`）与 `as_mut_slice()` 双轨并存是否造成 Rust 先验语法摩擦 | `P-37` `Q1` 用户拍板留观 | `SPEC_FRICTION` / `DIAG_RECIPE_WEAK` | 🟡 Minor | 已验收 | `T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步以显式 `[]T` / `mut []T` 根治，待独立验收） |
| [**AF2**](#af2) | `SKILL.md` §3.4 残留已过时的 `jrt` 零参数泛型关联函数限制警告，且缺 `T.default()` / 期望类型 `Reverse.default()` 规范示例，导致 `haiku-low` 诚实中止上报 `SPEC_FRICTION` | `T-20261208-std-pilot-cmp` 独立验收（[`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)） | `SKILL_GAP` | 🟡 Minor | 已修，待验收线关闭 | `Orch-Std-4` Pilot 收口刷新 `SKILL.md` §3.4 与 `builtins_and_stdlib.md` §4 |
| [**AF3**](#af3) | 31 行 `jenny_syntax_card.md` 未列出 `Ordering`、五大协议 Trait（`Eq`/`Ord`/`Hash`/`Default`/`Clone`）方法签名与 `.jn` 泛型 `impl` 块写法，导致 `claude-haiku-card` 触发 `CONTEXT_GAP` 诚实中止 | `T-20261208-std-pilot-cmp` 独立验收（[`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)） | `SKILL_GAP` | ⚪ 能力缺口 | 开放 | 待排期（Pilot 故意保留以测 `Q1`/`Q4` 消融梯度；Pilot 后评估是否增补） |
| [**AF4**](#af4) | `jenny_syntax_card.md` 未列出整数关联常量（`MIN`/`MAX`/`BITS`）、`isize`/`usize` 及 `checked_*`/`wrapping_*`/`unsigned_abs` 精确方法名与返回类型，导致 `claude-haiku-card` 触发 `CONTEXT_GAP`、`agy-flash-card` 经历 2 轮编译自愈（`E0348`→`E0345`） | `T-20261208-std-pilot-math-int` 独立验收（[`2026-12-08_std_pilot_math_int_acceptance.md`](../tests/2026-12-08_std_pilot_math_int_acceptance.md)） | `SKILL_GAP` | ⚪ 能力缺口 | 开放 | 待排期（Pilot 故意保留以测 `Q1`/`Q4` 消融梯度；Pilot 后与 `AF3` 一并评估是否增补） |
| [**AF5**](#af5) | 冻结蓝图要求 `chunk_size <= 0` 时“经内建切片操作无条件故障”，编码器却在生产 `.jn` 写了测试区内建 `assert(chunk_size > 0)`；编译器因 `D269` 兼容期静默放行、`SKILL.md` `R-Std-1` 条也未给标量前置条件的无条件故障写法 | `T-20261211-s0-slice-ops` 独立验收（[`2026-12-11_s0_slice_ops_acceptance.md`](../tests/2026-12-11_s0_slice_ops_acceptance.md)） | `SKILL_GAP` / `COMPILER_DEFECT`（`D269`） | 🟡 Minor | 开放 | 待排期（`SKILL.md` `R-Std-1` 补写法与禁用提示；编译器侧随 `D269` 收紧） |
| [**AF6**](#af6) | 编码器把稳定排序的置换步骤抽成定义在调用者之后的私有函数 `apply_permutation(s, order.as_mut_slice())`，编译器因前向引用回退签名契约误报 `E0203`（`D460`），诊断给的修法（改拥有值 / 调用点先取视图）不对路，编码器只能靠内联绕开，多花 1 轮编译自愈 | `T-20261211-s0-slice-sort` 独立验收（[`2026-12-11_s0_slice_sort_acceptance.md`](../tests/2026-12-11_s0_slice_sort_acceptance.md)） | `COMPILER_DEFECT`（`D460`）/ `DIAG_RECIPE_WEAK` | 🟡 Minor | 已验收 | `T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`（随 `D460` 根治，提交 `f957055c`） |
| [**AF7**](#af7) | 冻结蓝图测试区的辅助函数分配被 `std_test` C5 计入目标模块（`D482`），零分配实现被判 `max_allocs=0` 超标 21 次；重试编码器 `pfretry1` 正确判断“改 `.jn` 无法消除”并诚实上报 `CONTRACT_CONFLICT`，人工改蓝图绕开后一次通过 | `T-20261215-s1-1-cmp-mod` 独立验收（[`2026-12-15_s1_1_cmp_mod_acceptance.md`](../tests/2026-12-15_s1_1_cmp_mod_acceptance.md)） | `COMPILER_DEFECT`（`D482`） | 🟡 Minor | 开放 | 随 `D482` 修复关闭 |
| [**AF8**](#af8) | 编码器在泛型整数实现里写 `val neg_one: T = zero - (1).as<T>()`，检查器误报 `E0345`“`-` 的操作数须为数值类型，实得 `T`”（`D484`），文案没给“先绑定再运算”的修法；编码器改成先 `val one: T = (1).as<T>()` 后通过，多花 1 轮编译自愈，Static@1 / Functional@1 记为 ❌ | `T-20261215-s1-1-math-int` 独立验收（[`2026-12-15_s1_1_math_int_acceptance.md`](../tests/2026-12-15_s1_1_math_int_acceptance.md)） | `COMPILER_DEFECT`（`D484`）/ `DIAG_RECIPE_WEAK` | 🟡 Minor | 开放 | 随 `D484` 修复关闭 |

## 条目详情

### AF1

> **`Vec<T>` / `[N]T` 的 `as_slice(self)` 跟随宿主可变权限（维持 `D233 Q1=A` 不打 `!ro`）与新增 `as_mut_slice(mut self)` 并存的设计摩擦观察**

- **来源**：2026-12-02 用户拍板 [`P-37`](../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02) `P37-Q1` 时指示登记观察
- **归属**：`SPEC_FRICTION` / `DIAG_RECIPE_WEAK`（涉及 `core/02 §3.5`、`vec.jni`、`scalars.jni`、`ownership_checker.ts` 诊断处方与 `jenny-coding` Skill）
- **背景与当前设计裁定**：
  - 按 `D233`（`Q1 = A`）与本次 `P37-Q1` 拍板，Jenny 不拆分 `&[T]` / `&mut [T]` 两种切片类型：局部绑定 `var s: []T = v.as_slice()` 是否允许写元素自动跟随宿主 `Origin(v)` 的可变权限（`var v` / `mut v` 可写，`val v` / 只读形参自动报 `E0106`，保活 `E0106-P3/P8/P9/P10/P12/P13`）；同时新增 `as_mut_slice(mut self) -> []T` 专解内联直传 `sort(mut v.as_mut_slice())` 场景并贴合 Rust 命名习惯（而 `String/str.as_bytes()` 恒打 `!ro` 保护 UTF-8 不变式）。
- **待实证观察点与评估判据**：
  1. 在 `Orch-Std-4` Pilot 与 `Wave 1A`（尤其是 Batch 1A-2 `std.slice`、Batch 1A-6 `std.collections`）盲写期间，统计快模型与验收线是否在内联可变传参处高频误写 `f(mut v.as_slice())` 撞 `E0106`（要求编译器对该形态精确输出 `fixRecipe`：提示改写为 `f(mut v.as_mut_slice())`），以及自愈是否 1 轮收敛；
  2. 观察是否存在因“习惯 Rust `as_slice` 必只读”而误判 `var s = v.as_slice()` 别名写权限的真实缺陷或理解摩擦；
  3. **收口出口**：`Wave 1A` 结束复盘时，凭 `std_telemetry` 实测数据决定维持现行低心智跟随规则，还是切为严格 Rust 式 `as_slice(!ro)` / `as_mut_slice` 分离。
- **状态轨迹**：
  - 2026-12-02：观察中（随 `P-37` `P37-Q1` 拍板立项，纳入 `Builtin-Prep-3` 诊断提示与 `Orch-Std-4` / `Wave 1A` 遥测观察清单）
  - → 2026-12-03：观察中（`T-20261202-builtin-prep-3` 已落地 `Vec`/`[N]T.as_mut_slice(mut self)`、`rootPath` 穿透与 `mut v.as_slice()` 精确 `E0106` `fixRecipe`“请改写为 `mut v.as_mut_slice()`”，由 `E0106-N82`、`E0106-P25` 及 `exec_tests` #180 锁定；保持观察中待 `Orch-Std-4` / `Wave 1A` 实跑数据复盘）
  - → **已修，待验收线关闭（根本，2026-12-04，`agy-code`，`T-20261204-p38-1-mut-slice-core`）**：随 `P-38` 将 `[]T` 收紧为恒只读（`as_slice()` 恒返 `[]T`）、新增显式独占可变切片 `mut []T`（`as_mut_slice()` 返 `mut []T`），彻底消除 `as_slice()` 隐式跟随宿主权限与 `as_mut_slice()` 的认知分裂，`E0106-N87` / `E0345-N426` / `exec_tests` #167 锁定 `fixRecipe` 定向指引；待独立验收确认关闭
  - → **已验收（根本，报告 2026-12-04_p38_1_mut_slice_core_acceptance_rework2.md）**

### AF2

> **`SKILL.md` §3.4 过时 `jrt` 零参数泛型关联函数警告叠加缺少 `T.default()` 示例，误导编码器诚实中止**

- **来源**：2026-12-08 `agy-acceptance` 于 `T-20261208-std-pilot-cmp` 独立验收五向归因登记（报告 [`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)，关联决策单 [`T-20261208-std-pilot-cmp_Q1.md`](../orchestrator/batches/B-20261208-orch-std-4-pilot/decisions/T-20261208-std-pilot-cmp_Q1.md)）
- **归属**：`SKILL_GAP`（涉及 [`.agents/skills/jenny-coding/SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) §3.4 L140 与 [`.agents/skills/jenny-coding/references/builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md) §4）
- **现象与根因**：
  - `primary-claude-haiku-low`（`full_skill`）在首轮盲写 `library/std/cmp/mod.jn` 时触发 `REPORT_ISSUE(SPEC_FRICTION)` 中止，理由是 `SKILL.md` §3.4 L140 警告“Avoid zero-parameter `MyStruct.new()` on user generic `impl<T> MyStruct<T>` (current `jrt` lacks instantiation dict on 0-arg user associated fns)”，且 `builtins_and_stdlib.md` §4 未给出泛型形参上调用静态协议方法 `T.default()` 及期望类型推导调用 `val d: Reverse<i64> = Reverse.default()` 的正例；
  - 经用户决策 Q1=B 裁定确认，该 `jrt` 限制提示已过时，当前编译器与 `jrt` 已完整支持 `T.default()` 与期望类型推导 `Reverse.default()`；主编码器在获得补充说明后 1 轮直接 `PASS`（0 编译自愈、0 揭盲自愈）；
  - 本质不属于语言或规范摩擦（`SPEC_FRICTION`），而属于 Skill 文档过时信息与示例缺口（`SKILL_GAP`）。
- **建议修法 / 关闭条件**：删除 `SKILL.md` §3.4 L140 中关于 `jrt` 缺少零参数泛型关联函数实例化字典的过时提示，在 `SKILL.md` §3.4 或 `builtins_and_stdlib.md` §4 补充 `impl<T: Default> Default for Wrapper<T>` 调用 `T.default()` 与 `val d: Wrapper<i64> = Wrapper.default()` 的最小正例。
- **状态轨迹**：
  - 2026-12-08：开放（🟡 Minor，`agy-acceptance` 登记，来源 `2026-12-08_std_pilot_cmp_acceptance.md`）
  - → **已修，待验收线关闭（根本，2026-12-08，`agy-code`）**：已删除 `SKILL.md` §3.4 L140 过时警告，改写为 `R03 IT-5` 零参数泛型关联函数与静态协议方法调用正例（`T.default()` + 期望类型 `Wrapper.default()` / `MyBox.new()`），并同步补入 `builtins_and_stdlib.md` §4 `Default` 条目

### AF3

> **`jenny_syntax_card.md` 缺少 `Ordering`、五大协议 Trait 方法签名与泛型 `impl` 块示例导致 `syntax_card` 档触发 `CONTEXT_GAP`**

- **来源**：2026-12-08 `agy-acceptance` 于 `T-20261208-std-pilot-cmp` 独立验收五向归因登记（报告 [`2026-12-08_std_pilot_cmp_acceptance.md`](../tests/2026-12-08_std_pilot_cmp_acceptance.md)）
- **归属**：`SKILL_GAP`（涉及 [`benchmarks/eval/jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md)）
- **现象与根因**：
  - 影子编码器 `claude-haiku-card`（`haiku-low` / `syntax_card`）在首轮触发 `REPORT_ISSUE(CONTEXT_GAP)` 诚实中止，指出 31 行语法卡未说明内建枚举 `Ordering`（`Less`/`Equal`/`Greater` 及 `==` 支持）、未给出 `Eq.eq` / `Ord.cmp` / `Hash.hash -> u32` / `Default.default() -> Self` / `Clone.clone(self) -> Self` 的方法签名与分发写法，也未说明 `.jn` 中泛型 `impl<T: Bound> Trait for Type<T>` 的书写形式；
  - 本单批前刻意保持 `jenny_syntax_card.md` 不动以观测 `Q1`（缺口直报）与 `Q4`（`full_skill` vs `syntax_card` 消融梯度），实测在 `haiku-low` 上成功拉开对照差异，而 `agy-flash-card` 借助 `.jni` 散文示例直接 `Pass@1 = ✅`。
- **建议修法 / 关闭条件**：待 `Orch-Std-4` Pilot 两单全部完成并导出消融指标后，按 2×2 实验结果决定是否在 `jenny_syntax_card.md` 精简补入一行“内建 `Ordering` + 五大协议 Trait 签名与泛型 `impl` 写法”，或维持其极简基线定位。
- **状态轨迹**：
  - 2026-12-08：开放（⚪ 能力缺口，`agy-acceptance` 登记，来源 `2026-12-08_std_pilot_cmp_acceptance.md`）

### AF4

> **`jenny_syntax_card.md` 缺少整数关联常量（`MIN`/`MAX`/`BITS`）、`isize`/`usize` 说明与 `checked_*` / `unsigned_abs` 精确签名导致 `syntax_card` 档触发 `CONTEXT_GAP` 与多轮类型自愈**

- **来源**：2026-12-08 `agy-acceptance` 于 `T-20261208-std-pilot-math-int` 独立验收五向归因登记（报告 [`2026-12-08_std_pilot_math_int_acceptance.md`](../tests/2026-12-08_std_pilot_math_int_acceptance.md)）
- **归属**：`SKILL_GAP`（涉及 [`benchmarks/eval/jenny_syntax_card.md`](../../benchmarks/eval/jenny_syntax_card.md) L23）
- **现象与根因**：
  - 影子编码器 `claude-haiku-card`（`haiku-low` / `syntax_card`）在第二轮触发 `REPORT_ISSUE(CONTEXT_GAP)` 诚实中止，准确指出 31 行语法卡未给出整数关联常量 `i64.MIN` / `i64.MAX` / `u64.MAX` / `isize.MIN` / `isize.MAX` / `isize.BITS`、`usize` 类型，以及 `checked_*`（如 `checked_add`/`checked_mul`/`checked_neg`/`checked_abs`）与 `unsigned_abs`、`count_ones` 的精确方法名和返回类型（语法卡 L23 仅笼统写出 `signed checked/wrapping/saturating/unsigned_abs`）；
  - 同档影子编码器 `agy-flash-card`（`gemini-4-hydrogen-medium` / `syntax_card`）虽然尝试完稿，但因缺少上述标量常量与返回类型精确签名而在首轮连续命中 `E0348_TYPE_NOT_PROVABLE` → `E0345_TYPE_MISMATCH`（`CompileHeal = 2`）；相比之下同模型的 `agy-flash-full`（`full_skill`，含 `builtins_and_stdlib.md` §1 完整标量表）在静态阶段首稿即零错通过（`CompileHeal = 0`）；
  - 这与 `AF3` 同源，清晰验证了 `Q1`（缺口直报）与 `Q4`（`full_skill` vs `syntax_card` 消融梯度）。
- **建议修法 / 关闭条件**：待 `Orch-Std-4` Pilot 评估收口后，结合 `AF3` 一并决定是在 `jenny_syntax_card.md` L23 精简增补 `<Int>.{MIN, MAX, BITS}`、`isize`/`usize` 与 `checked_{add,sub,mul,div,rem,neg,abs} -> Self?` / `unsigned_abs() -> Unsigned`，还是维持 31 行极简对照组定位。
- **状态轨迹**：
  - 2026-12-08：开放（⚪ 能力缺口，`agy-acceptance` 登记，来源 `2026-12-08_std_pilot_math_int_acceptance.md`）

### AF5

> **生产 `.jn` 误用测试区内建 `assert` 充当 `R-Std-1` 无条件故障防线**

- **来源**：2026-12-11 `claude-acceptance` 于 `T-20261211-s0-slice-ops` 独立验收五向归因登记（报告 [`2026-12-11_s0_slice_ops_acceptance.md`](../tests/2026-12-11_s0_slice_ops_acceptance.md)）
- **归属**：`SKILL_GAP`（[`.agents/skills/jenny-coding/SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) `R-Std-1` 条）/ `COMPILER_DEFECT`（编译器侧即已登记的 [`D269`](./compiler.md#d269)）
- **现象与根因**：
  - 冻结蓝图 `library/std/slice/ops.jni` 要求 `chunks_mut` 在 `chunk_size <= 0` 时经内建切片操作（`slice` / `slice_mut` / `split_at_mut`）无条件故障；编码器 `primary-claude-sonnet-high-pfretry1` 在 `ops.jn` 写成 `assert(chunk_size > 0)`；
  - 按 `R05 §2.1`，`assert(c)` 只是测试区内建，`.jn` 中没有这个名字，失败算“测试失败”而不是 `R04 §6` 故障。编译器因 `D269` 兼容期仍放行 `.jn` 裸 `assert`，所以 `check` 零诊断、预检全绿，编码器拿不到任何反馈；
  - 擦除 `requires` 后实测：`jrt` 把它报成测试断言失败（无故障码），C99 报 `CONTRACT_VIOLATION`，两后端都不是 `R-Std-1` 列出的 `INDEX_OUT_OF_BOUNDS` / `BAD_LENGTH`；`D269` 收紧后该文件还会直接报 `E0347`；
  - `SKILL.md` `R-Std-1` 条只写了“built-in bounds faults”，没给“标量前置条件（如步长、块大小）怎样无条件触发内建故障”的写法，也没提示 `assert` 不能进 `.jn`。
- **建议修法 / 关闭条件**：`SKILL.md` `R-Std-1` 条补一句正例（如 `if chunk_size <= 0 { val _: mut []T = s.slice_mut(0, -1) }` 触发 `BAD_LENGTH`）和“`assert` 仅测试区可用，不得用于 `.jn` 防线”的禁用提示；编译器侧随 `D269` 收紧为 `E0347`。
- **状态轨迹**：
  - 2026-12-11：开放（🟡 Minor，`claude-acceptance` 登记，来源 `2026-12-11_s0_slice_ops_acceptance.md`）
  - → 开放（2026-12-11，`claude-acceptance` 复核补记）：本单实现已在 `-rework1` 改为内建切片负长度故障（擦除态 `jrt` / C99 / C99 `--release` 均为 `BAD_LENGTH`，报告 `2026-12-11_s0_slice_ops_acceptance_rework.md`）；`SKILL.md` 补写法与编译器侧 `D269` 收紧仍待排期
  - → 部分已修，待验收线关闭（2026-12-11，`agy-code`）：已更新 `.agents/skills/jenny-coding/SKILL.md` `R-Std-1` 条，明文禁止生产 `.jn` 使用 `assert(...)` 并补充 `s.slice_mut(0, -1)` 触发 `BAD_LENGTH` 的标量前置条件故障正例；编译器侧仍随 `D269` 收紧后彻底关闭

### AF6

> **前向引用的私有助手函数触发 `E0203` 误报，诊断修法不对路，编码器靠内联绕开（多 1 轮编译自愈）**

- **来源**：2026-12-11 `claude-acceptance` 于 `T-20261211-s0-slice-sort` 独立验收五向归因登记（报告 [`2026-12-11_s0_slice_sort_acceptance.md`](../tests/2026-12-11_s0_slice_sort_acceptance.md)）
- **归属**：`COMPILER_DEFECT`（[`D460`](./compiler.md#d460)）/ `DIAG_RECIPE_WEAK`
- **现象与根因**：
  - 编码器 `primary-claude-sonnet-high` 首稿（`seq_001`）在 `pub fn sort_by<T>(s: mut []T, …)` 末尾调用定义在文件更后面的 `fn apply_permutation<T>(s: mut []T, order: mut []isize)`，实参为 `order.as_mut_slice()`；`check` 报 `E0203_VIEW_STRUCT_ESCAPE`“写入 mut 去向 s 的视图含非法令牌 local:order@3；…此处使用签名契约”；
  - 按 `R09 §4.1`，直接调用具名函数应选用被调方 `FlowImpl`（`apply_permutation` 只做 `s.swap`，没有 `order → s` 的视图流），不该拒；根因是检查器按源码顺序登记 `FlowImpl`，前向引用时回退 `FlowContract`（`D460`）；
  - 诊断修法“改用拥有值（String / Vec<T>），或在调用点先取视图再传入”对此场景无效；编码器第 2 轮自行判断“局部视图不能和 `mut []T` 一起跨函数传递”，把置换逻辑内联进 `sort_by` 后通过（`CompileHeal = 1`，最终实现正确）。编码器得出的“规则”本身是错的，可能在后续单里被当成经验复用。
- **建议修法 / 关闭条件**：随 `D460` 修复（`FlowImpl` 推导与定义顺序无关）关闭；修复前可在 `SKILL.md` 所有权一节补一句“同模块助手函数暂请定义在调用者之前（`D460`）”作为临时提示。
- **状态轨迹**：
  - 2026-12-11：开放（🟡 Minor，`claude-acceptance` 登记，来源 `2026-12-11_s0_slice_sort_acceptance.md`）
  - → **已修，待验收线关闭（根本，2026-12-11，`agy-code`，`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`）**：随 `D460` 在 `verify/ownership/flow.ts` 实现模块内调用图 Tarjan SCC 逆拓扑序与四字段单调最小不动点推导，前向直接调用不再回退 `FlowContract` 误报 `E0203`；并细化 `FlowContract` 回退路径的 `E0203` 诊断修法提示（注明签名契约回退原因及具名直接调用建议）；提交 `f957055c`
  - → **已验收（根本，报告 2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md）**

### AF7

> **蓝图测试区辅助函数的分配被 C5 算进目标模块，编码器只能停单上报**

- **来源**：2026-12-15 `claude-acceptance` 于 `T-20261215-s1-1-cmp-mod` 独立验收五向归因登记（报告 [`2026-12-15_s1_1_cmp_mod_acceptance.md`](../tests/2026-12-15_s1_1_cmp_mod_acceptance.md)）；经 `node tools/ledger_seq.ts alloc AF 1 --task T-20261215-s1-1-cmp-mod` 领号
- **归属**：`COMPILER_DEFECT`（[`D482`](./compiler.md#d482)，`std_test` 工具侧）
- **现象与根因**：
  - 首轮编码器 `primary-agy-gemini-4-neon-high` 静态 / 功能一次通过，但预检 C5 报两条用例共 21 次分配超过蓝图 `max_allocs=0`；
  - 重试编码器 `primary-agy-gemini-4-neon-high-pfretry1` 逐个核对 14 个实现入口都不分配，判断分配来自蓝图测试夹具，诚实上报 `REPORT_ISSUE(CONTRACT_CONFLICT)`，没有去改实现硬凑预算；判断正确：验收线用修复前蓝图复跑，现行零分配实现照样得到 `allocs=21`；
  - 根因是 C5 按模块键圈定目标代码，蓝图 `jenny_test` 围栏里的顶层辅助函数 `make_box` 与目标同键，其 `new heap` 被计入 `targetInclusive`（`D482`）；人工在 `13204718` 把夹具构造内联进 `test` 块绕开，编码器带原实现重跑一次通过。
- **建议修法 / 关闭条件**：随 `D482` 修复关闭；修复前写蓝图的人工会话应避免在 `jenny_test` 顶层辅助函数里做堆分配（夹具构造直接写进 `test` 块）。
- **状态轨迹**：
  - 2026-12-15：开放（🟡 Minor，`claude-acceptance` 登记，来源 `2026-12-15_s1_1_cmp_mod_acceptance.md`）

### AF8

> **泛型体内 `(1).as<T>()` 直接作算术操作数被误拒，编码器多花 1 轮自愈**

- **来源**：2026-12-15 `claude-acceptance` 于 `T-20261215-s1-1-math-int` 独立验收五向归因登记（报告 [`2026-12-15_s1_1_math_int_acceptance.md`](../tests/2026-12-15_s1_1_math_int_acceptance.md)）；经 `node tools/ledger_seq.ts alloc AF 1 --task T-20261215-s1-1-math-int` 领号
- **归属**：`COMPILER_DEFECT`（[`D484`](./compiler.md#d484)，检查器 `badLitOperand`）/ `DIAG_RECIPE_WEAK`（文案“须为数值类型，实得 `T`”对已约束为整数的 `T` 有误导，且无修法提示）
- **现象与根因**：
  - 编码器 `primary-agy-gemini-4-neon-high` 首轮快照 `seq_001.jn` 只有一处错误：`rem_euclid` 里 `val neg_one: T = zero - (1).as<T>()`，`check` 报 1 条 `E0345`；
  - 自愈轮 `seq_002.jn` 只改这一行（先 `val one: T = (1).as<T>()`，再 `zero - one`），随即 `check` 0/0、揭盲 3/3，此后被验收线 19 刀语义变异与 34 条留出用例证明全部正确；
  - 根因是检查器把包着字面量的 `CastExpr` 当字面量操作数，解出类型形参 `T` 后只认具体数值类型名（`D484`），不是模型能力问题；同一写法在 `==` / `!=` 比较和具体类型上都能过，编码器难以从文案推断原因。
- **建议修法 / 关闭条件**：随 `D484` 修复关闭；修复前可在 `SKILL.md` 泛型整数小节提示“泛型体内先把 `(k).as<T>()` 绑定到 `val` 再参与算术”。
- **状态轨迹**：
  - 2026-12-15：开放（🟡 Minor，`claude-acceptance` 登记，来源 `2026-12-15_s1_1_math_int_acceptance.md`）
  - 2026-12-15：复发（`claude-acceptance`，`T-20261215-s1-1-math-float` 验收）。同一编码器 `primary-agy-gemini-4-neon-high` 在 `std.math.float` 首轮写了 `x.exp() - (1.0).as<T>()`、`T.EPSILON * (0.25).as<T>()`，报 2 条 `E0345`（`D484` 的 `T: Float` 形态）；自愈轮 `seq_002.jn` 只把这类转换先绑定到 `val` 再运算，算法一行没改，随即 check 0/0、揭盲 4/4。同根第二次复发，建议提高 `D484` 排期或先在 `SKILL.md` 泛型数值小节补“先绑定再运算”提示（[报告](../tests/2026-12-15_s1_1_math_float_acceptance.md) §9）
