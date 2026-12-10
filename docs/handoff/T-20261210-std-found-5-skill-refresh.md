# T-20261210-std-found-5-skill-refresh：`Std-Found-5` 刷新 `jenny-coding` Skill 知识包（纳入 `P-42` 硬件原语、类型集泛型与 `R-Std-1`～`R-Std-7`）

- **来自 / 交给：** agy-design → agy-code（实施）→ claude-acceptance（独立验收）
- **分支和起点：** `origin/develop`（批次 `B-20261210-std-found-3-5` 第 2 单，紧接 `T-20261210-std-found-3-std-test-gates` 合入后开跑；与并行批 `B-20261210-ref-c99-lower` 零文件冲突）
- **工作位置：** 编排器独立 worktree（`orch/T-20261210-std-found-5-skill-refresh`）
- **必读：**
  - [`docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md`](../plan/archive/2026-12-08_std_foundation_remediation_plan.md) §3.6（`Std-Found-5` 规格）
  - 全部目标知识包文件：[`.agents/skills/jenny-coding/SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md)、[`.agents/skills/jenny-coding/references/builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)、[`.agents/skills/jenny-coding/references/memory_domains.md`](../../.agents/skills/jenny-coding/references/memory_domains.md)
  - 单一真值源核对依据（须逐项以仓库实盘为准，严禁凭记忆写错方法名）：
    - [`library/builtin/scalars.jni`](../../library/builtin/scalars.jni)（含 `P-42` 刚落地的 4 组 76 处新硬件算术方法）
    - [`docs/design/specs/reference/17_builtins_registry.md`](../design/specs/reference/17_builtins_registry.md)（最新内建方法总表）
    - [`docs/rules/std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）
    - [`tools/README.md`](../../tools/README.md)（`Std-Found-3` 刚落地的 `std_test` `C5`/`C6`/`R-Std-7` 参数与预算头语法）
  - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/acceptance_sop.md`](../rules/acceptance_sop.md)
- **结构设计卡：** 否（`step0_required: false`，纯 Skill 知识包刷新与示例代码实跑验真，边界明确）。
- **落地的提案：** 无（同步已落地 `P-42`、`Std-Found-1`～`4` 至 AI 编码知识包）。

---

## 要做什么

面向即将启动的第一批正式版标准库 `frozen_jni` 生产批次，把 `.agents/skills/jenny-coding/` 刷新至最新语言、内建与工具链实盘，消除 AI 编码模型写出慢循环、过时语法或中文注释的根源：

1. **刷新 [`.agents/skills/jenny-coding/references/builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)**：
   - 对照 [`library/builtin/scalars.jni`](../../library/builtin/scalars.jni) 与 [`R17`](../design/specs/reference/17_builtins_registry.md)，完整增补 `P-42 v1.1` 新下沉的 4 组硬件算术原语（精确写明挂载宿主、签名与语义）：
     - 浮点 `f32`/`f64`：`mul_add(self, a: Self, b: Self) -> Self`（硬件单次舍入 FMA）、`round_ties_even(self) -> Self`；
     - 无符号整数 `u8..u64`/`usize`：`widening_mul(self, rhs: Self) -> (Self, Self)`（`(low, high)`）、`carrying_add(self, rhs: Self, carry: bool) -> (Self, bool)`、`borrowing_sub(self, rhs: Self, borrow: bool) -> (Self, bool)`；
     - 全体 10 整数：`reverse_bits(self) -> Self`；
     - 全体 10 整数：`overflowing_{add,sub,mul,neg,shl,shr}` + `SignedInt` 专属 `overflowing_abs`；
   - 补充最新实测可用的**类型集泛型标准范式**（`Std-Found-2a` 刚修通）：在 `<T: Int>` / `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Float>` 中直接读取 `T.BITS` / `T.MIN` / `T.MAX`、直接调用 `T.default()`（无需冗余 `+ Default`）、`(0).as<T>()`、接收固定 `isize` 返回值（`n.leading_zeros()`）、元组解构 `val (lo, hi) = a.widening_mul(b)` 以及原语扩展 Trait 关联投影（`T.Unsigned` 传入 `<U: UnsignedInt>`）；
   - 注明 `__jn_mem_*` 内部原语已收紧为仅 `library/std/` 包内部可见（非 `std` 包调用报 `E0347`）；
   - 核对清理该文件中任何已过时的旧方法名、旧模块结构或与当前 `R17` 不符的表述。
2. **刷新 [`.agents/skills/jenny-coding/SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md)**：
   - 增补**标准库正式版编码硬纪律**（对应 `R-Std-1`～`R-Std-7`，简洁高密度，控制在合理篇幅内避免 context 膨胀）：
     - **`R-Std-1` `--unchecked` 安全边界**：绝不把可能引发 Release 越界/损坏的检查仅写在 `requires` 中；
     - **`R-Std-3` 硬件原语优先 & `max_allocs = 0`**：凡能用 `leading_zeros`/`trailing_zeros`/`count_ones`/`rotate_*`/`reverse_bits`/`widening_mul`/`mul_add`/`checked_*`/`overflowing_*` $O(1)$ 硬件原语表达的运算，严禁手写逐位移位循环或双次舍入 `(a * b) + c`；
     - **`R-Std-4` 零 `_i64` 后缀**：优先写类型集泛型函数 + 扩展 Trait；
     - **`R-Std-7` 全英文红线**：编写 `library/std/` 下的 `.jni`、`.jn` 文档/注释/测试名时 100% 使用英文（零 CJK 字符）；
     - 简明列出 `tools/std_test.ts` 最新 `C5`/`C6`/`R-Std-7` 预算头语法与验证命令（精确对齐 `Std-Found-3` 在 `tools/README.md` 落盘的真实参数名）；
   - 同步核查 `memory_domains.md` 是否存在与现行 `R06`–`R13` 漂移的过时条目（如无过时则不动）。
3. **代码样例实跑验真（防 Skill 自带幻觉）**：
   - 将本次在 `SKILL.md` 与 `builtins_and_stdlib.md` 中新增/修改的每一段完整可运行 Jenny 代码示例，提取到 `/tmp` 临时 `.jn` 文件实跑 `node compiler/src/jenny.ts check`、`run`（`jrt`）与 `run --backend=c99`，确保 **100% 零诊断且双后端通过**，将实测记录写入任务日志。

---

## 不做什么

- **并行零冲突红线**：**绝不修改 `compiler/src/`、`compiler/runtime/`、`runtime/c99/`、`library/`、`docs/design/specs/`、`docs/ledger/`**；
- 不大幅膨胀 `SKILL.md` 体积（`SKILL.md` 总行数保持精炼，建议 ≤ 240 行，细表放 `references/builtins_and_stdlib.md`）；
- 不虚构尚未落地的 `P-06 v2`（反引号/插值/`FmtWrite`）或 `P-02`/`P-39`（`InlineBuf`、`extern("C")`）语法为“现行可用”。

---

## 完成标准

1. `SKILL.md` 与 `references/builtins_and_stdlib.md` 中引用的所有 4 组 76 处 `P-42` 方法签名、类型集能力与 `std_test.ts` 参数，经逐项核对与 `scalars.jni`、`R17`、`tools/README.md` **100% 一致**；
2. `SKILL.md` 与 `references/` 中新增/更新的 Jenny 代码示例经 `/tmp` 实跑 `jenny check`、`jenny run`（`jrt`）与 `jenny run --backend=c99` **100% 通过**；
3. `SKILL.md` 篇幅精炼（≤ 240 行），且保留标准 YAML frontmatter（`name` / `description`）完整有效；
4. `node tools/orchestrator.ts verify`（快速核验 + `preflight` + `docs_audit`）全部通过；
5. 补全任务日志并在本文末尾补写 `## 完成情况汇总`（只写到“自检通过，待独立验收”）。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施 Agent**：`agy-code`
- **实现提交**：`41290ff0`（刷新 `.agents/skills/jenny-coding/{SKILL.md,references/builtins_and_stdlib.md,references/memory_domains.md}`，零触碰 `compiler/`、`runtime/c99/`、`library/`、`docs/design/specs/`、`docs/ledger/`）
- **核心产出**：
  1. [`builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)（209 行）：对照 `library/builtin/scalars.jni` 与 `R17` 完整增补 `P-42 v1.1` 四组 76 处硬件算术原语（13 个方法名 100% 覆盖），修正 `isize`/`usize` 误列字节序方法的漂移，增补 `Std-Found-2a` 类型集泛型范式与可运行样例，补齐 `__jn_mem_*` 仅 `std` 包可见（外部报 `E0347`）及 `std.cmp`/`std.math.int`/`Stub` 分级说明；
  2. [`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md)（199 行 ≤ 240 行，保留完整 YAML frontmatter）：增补 `R-Std-1`～`R-Std-7` 标准库正式版硬纪律、`tools/std_test.ts` `<!-- std_test: ... -->` 预算头唯一语法与 `C5`/`C6`/`R-Std-7` 完整参数（精确对齐 `tools/README.md` §6），并补充双后端验证命令；
  3. [`memory_domains.md`](../../.agents/skills/jenny-coding/references/memory_domains.md)（119 行）：移除失效的 `WeakHandle.default()`（`E0347`）及两条已过时 `jrt` 规避注释，补齐 `gc T`/`gc(weak) T` 矩阵行与 `SlotBuf` `P-37` 方法。
- **实测验证**：
  - 6 组提取自知识包的 Jenny 代码样例在 `/tmp` 实跑 `jenny check`（全 0 诊断）、`jenny run`（`jrt` 全 `pass`）与 `jenny run --backend=c99 --all`（全 `pass`），`__jn_mem_swap` 非 `std` 调用确认报 `E0347`，`std_test.ts` 头部语法与 `C5`/`C6`/`R-Std-7` 实跑 `PASS`；
  - `node compiler/tools/docs_audit.ts`：0 失效链接（272 个文件）；
  - `node tools/orchestrator.ts verify`（@ `41290ff0`，287.7s，已入账）：`preflight` 通过、`regress` **50/50**、`regress --catalog` 一致。
- **需留意事项**：双端验证 `AppError` 样例时顺带发现 `AppError.NotFound.variant_name()` 在 `jrt` 返回 `"NotFound"` 而在 `--backend=c99` 返回 `"AppError.NotFound"`，因本单红线禁止改动编译器与台账，已在任务日志 §6 登记告知供后续排期跟进。
- **任务日志**：[`docs/log/tasks/T-20261210-std-found-5-skill-refresh.md`](../log/tasks/T-20261210-std-found-5-skill-refresh.md)

## 验收结论

- **结论：** 已验收
- **验收线**：`claude-acceptance`（2026-12-10，验收对象 `e37a6025`，实现提交 `41290ff0`）
- **报告**：[`2026-12-10_std_found_5_skill_refresh_acceptance.md`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance.md)；留出探针 [`run_probes.sh`](../tests/2026-12-10_std_found_5_skill_refresh_acceptance_probes/run_probes.sh)（`H01`～`H06`，25/25）
- **要点**：知识包里 `P-42` 76 处签名、类型集泛型写法、`R-Std-1`～`R-Std-7`、`std_test` 参数、存储域表格的新增行与改正行，逐项对照 `scalars.jni` / `R02` / `R17` / `std_production_bar.md` / `tools/README.md` §6 / `domains.jni` / `slots.jni` 一致；样例真实实例化后在 `check`、`jrt`、C99 64 位上全部通过；4 刀样例断言变异全部被杀；修法性质为根本（纯文档对齐）。
- **新登记台账（均为基线既有、范围外，不阻塞本单）**：`D448`（`variant_name()` 双后端返回值不一致，实施线首先发现）、`D449`（`run --all` 枚举依赖模块的 `jenny_test` 辅助函数，导入 `std.cmp` 的文件在 `jrt` 误报 `fail`、在 C99 编译失败）、`G-61`（规范要求裸布尔实参写标签，但没有诊断码、编译器不检查）。
- **台账收尾**：交接单没有点名由本单关闭或推进的条目；无提案状态需更新；`docs/plan/todo.md` 无本单专属待办行，不勾选。
