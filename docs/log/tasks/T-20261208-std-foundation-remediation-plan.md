# T-20261208-std-foundation-remediation-plan：制定标准库前置地基清障、工作流重构（`frozen_jni`）、硬件算术内建定界与 `P-06 v2` 字符串格式化重构执行计划

- **Agent：** agy-design
- **状态：** ✅ 已完成
- **来源：** 用户会话交代，承接 [`docs/tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md`](../../tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md) 试水复盘结论制定标准库清障与正式版建设执行计划，并逐项敲定硬件算术内建边界与 `P-06 v2` 字符串/格式化重构方案
- **分支和起点：** `develop`，`56051628`

## 做了什么

1. **类型集泛型与 C99 标量内建预演核查**：
   - 在只读临时探针中对 `<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Int>` 实跑 `check × jrt × C99`，在既定 `D415`～`D418`、`D421` 之外新探明 3 项类型集泛型拦路缺口（`N1` `gen.ts` 固定 `isize` 返回值误按 `__td.T` 定型、`N2` C99 `emit_expr.ts` 漏处理单态化类型形参关联常量 `T.BITS`/`T.MIN`/`T.MAX`、`N3` `<T: Int>` 静态关联调用 `T.default()` 报 `E0339`），并入 `Std-Found-2a` 一次性清零；
   - 核查 [`compiler/src/backend/c99/emit_builtin.ts`](../../../compiler/src/backend/c99/emit_builtin.ts) L1439–1541，确认现有 `leading_zeros` / `trailing_zeros` / `count_ones` / `swap_bytes` 仍发射软件移位循环，纳入 `Std-Found-2b` 升级真 `__builtin_*` 指令（带 `v == 0` 防 UB 短路与标准 C99 回退）。
2. **锁定四大架构裁定并落盘清障执行计划**：
   - 落盘 [`docs/plan/archive/2026-12-08_std_foundation_remediation_plan.md`](../../plan/archive/2026-12-08_std_foundation_remediation_plan.md)，同步更新 [`docs/plan/todo.md`](../../plan/todo.md) §2 与 [`MEMORY.md`](../../../MEMORY.md) §1：
     - **裁定一（轻量地基先行 + 分波建设）**：先清零编译器/测试/编排地基并建设零妥协纯计算模块（`mem`、`cmp`、泛型 `math`、`slice`、`hash`、`rand`、`time/duration`、`codec`）；强依赖迭代（`P-23`/`P-39`）、格式化（`P-06 v2`）与宿主 PAL（`P-02`+`BG7`）的模块等 `M0.3.1` 协议到位后再做，严禁造 `*_to_vec` 过渡废接口；
     - **裁定二（工作流重构）**：`.jni` 接口全面退出自动编排 `DESIGNING`，改为人工交互会话成组共创冻结；编排器新增 `blueprint_mode: "frozen"` 仅盲写 `.jn` 并锁死 `.jni` 0 字节改动；
     - **裁定三（硬件不可替代性定界）**：仅将 CPU 具专用指令/标志位/双倍位宽寄存器/单次舍入电路的 4 组原语（`f32`/`f64` `mul_add` FMA + `round_ties_even`、无符号 `widening_mul`/`carrying_add`/`borrowing_sub`、全整数 `reverse_bits` 与 `overflowing_*`）经微型提案下沉 `library/builtin/scalars.jni`，组合算术（`div_euclid`/`midpoint`/`ilog2`/`next_power_of_two`/`gcd`/`checked_pow`）留在 `std.math` 纯 `.jn` 类型集泛型层；
     - **裁定四（`P-06 v2` 字符串与流式格式化重构定向）**：废弃 `P-06 v1` 的单一 `Format(mut StringBuf)`、`str.fmt` 伪方法变参宏、`{:06x}` 暗语及 `"""`/`r#` 碎片化字面量；确立 `"..."`（单行转义）+ `` `...` ``（单行/多行统一免 `\` 转义，```` `` ```` 转义 `` ` ``，多行按闭合 `` ` `` 列剥离缩进）× 可选 `f` 前缀 `{expr}` 插值（`{{`/`}}` 转义花括号）的 $2 \times 2$ 体系，底层以 `out: mut dyn FmtWrite` 贯通预置 RC 头的零拷贝 `StringBuf`、`InlineTextBuf<N>` 与 `std.io.Write`，上层分离显式 `Display`（`fmt_display`）与全 `struct` 自动合成但仅输出 `pub` 字段的 `Debug`（`fmt_debug`）。

## 提交

见 `git log --grep='^Task: T-20261208-std-foundation-remediation-plan$'`。

## 验证

- `node compiler/tools/docs_audit.ts`：退出码 `0`（`AGENTS.md` 5.4 KB、`MEMORY.md` §1 < 8.0 KB、255+ 核心文档失效链接 0 个）。

## 没做 / 交接

- 按计划 §7 排期，下一步可立即并行派发零编译器后端冲突的 `Std-Found-1`（正式版准出规范 + `CHECKLIST` 三级标签 + `__jn_mem_*` 可见性收紧）、`Std-Found-4`（编排器 `frozen_jni` 模式）以及起草 `Std-Found-2b` 硬件算术微型提案与 `P-06 v2` 修订提案；`Std-Found-2a` / `2b` 代码切片待在途 `C99-P1b` / `C99-3` 合入后串行切入。

## 需留意事项（告知）

- 依照铁律 3，`Std-Found-2b` 的 `scalars.jni` 新增方法与 `P-06 v2` 均须先完成提案文本评审拍板，再同批切换正式参考卷（`R01`–`R17`）、生成物与编译器实现。

## 流程摩擦

- 无。
