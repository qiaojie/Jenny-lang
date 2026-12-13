# 任务交接：T-20261213-s3-spin-3-const-fn-eval-g65（`P-30` 切片 3：`const fn` / `const { ... }` 统一 `ConstEval` 引擎、标量原语 `const` 资格与双后端差分 + 闭环 `G-65`）

- **任务 ID**：`T-20261213-s3-spin-3-const-fn-eval-g65`
- **所属批次**：`B-20261213-s3-spin-3`
- **任务类型**：编译器前端/语义/求值引擎 + 内建真值源 + 双后端特性实施 + 规范缺口闭环（`G-65`）
- **指派执行方**：`agy-code`（默认 `gemini-4-neon-high`）
- **独立验收方**：`claude-acceptance`（默认 `opus-high`）
- **前置已就绪**：
  - `S3-Spin-1`（`aa765e32e`）与 `S3-Spin-2`（`ff1023166`）已验收合入 `develop`；
  - `P-30 v2` 附录 E（拍板 4A/5A/6A）、附录 F.4 与附录 G.3 #3（泛型 `const fn` 三条口径 + 内建标量原语 `const` 资格触点）已定稿拍板；
  - [`G-65`](../ledger/spec_gap_ledger.md#g-65) 已于 2026-12-12 经用户拍板选 **A**（扩充 `"x86"` / `"arm"` / `"freebsd"`）；
  - 本单与并发批次 `B-20261213-fvm-2`（车道 E：仅限 `compiler/src/fv/**` + `compiler/tests/fv/**`）物理 0 文件重叠：**本单严禁修改 `compiler/src/fv/**`、`compiler/tests/fv/**` 与 `library/std/`**。

---

## 1. 背景与权威依据

1. **已拍板提案与现行规范**：
   - [`docs/design/specs/proposal/spin_metaprogramming_proposal.md`](../design/specs/proposal/spin_metaprogramming_proposal.md)（§3.3、§5–§6 `S3-Spin-3`、附录 E 拍板 4A/5A/6A、附录 F.4、附录 G.3 #3）
   - [`docs/design/specs/reference/19_comptime_and_spin.md`](../design/specs/reference/19_comptime_and_spin.md)（`R19`）
   - [`docs/design/specs/reference/14_grammar_reference.md`](../design/specs/reference/14_grammar_reference.md)（`R14`）、[`15_diagnostics_registry.md`](../design/specs/reference/15_diagnostics_registry.md)（`R15`）、[`17_builtins_registry.md`](../design/specs/reference/17_builtins_registry.md)（`R17`）
2. **关联台账与参考探针**：
   - [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md#g-65)（`G-65` 已拍板选 A）
   - `docs/tests/2026-11-17_p30_spin_probes/`（重点对应 `p08`、`p08b_const_fn_and_const_block_pos.jn`、`p10_spin_fn_recursion_limit_neg.jn`、`p11_spin_fn_side_effect_neg.jn`、`p12_spin_const_and_array_len_pos.jn`、`p13_spin_in_jni_blueprint_neg.jn`、`p16_spin_fn_non_const_arg_neg.jn`）
3. **必读工程规则**：
   - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)
   - [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)
   - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 2. 本单必须交付的核心内容

### 2.1 `const fn` 与 `const { ... }` 语法、门禁放开与蓝图配对

1. **放开门禁与位置规则（`R14` / `R05` / `R19`）**：
   - 解除 `const fn` 与内联 `const { ... }` 块的 `E0109` 门禁（`grammar-sync` 同步三件套，确保 `E1`/`E5`/`E8` 全绿）；
   - **`const fn` 允许位置**：模块顶层自由函数与固有 `impl` 方法（含泛型参数与类型集约束，如 `pub const fn ilog2<T: UnsignedInt>(n: T) -> isize`，支持 `pub`/`pkg` 可见性）；
   - **禁止位置**：**严禁在 `trait` 与 `impl Trait` 中声明 `const fn`**（报清晰静态/解析错误）；`.jni` 蓝图允许声明无体 `pub const fn` 签名（参与 `.jni`/`.jn` 配对，两侧 `const` 修饰符必须一致，不一致报 `E0114`），**禁止在 `.jni` 写函数体或 `const { ... }` 块**（探针 `p13`）；
   - 保持 `@spin fn<T>`、`@spin for`、`@spin error`、`spin.feature(...)` 继续受 `E0109` 门禁（留待 `S3-Spin-4`）。
2. **`R15` 新增 `SPIN_EVAL_ERROR`（`diag-sync`）**：
   - 按拍板 6A 与附录 F.4 #2，在 `R15` `E03xx` 码族取下一空号（核对 `E0354` 是否空闲）新增登记 `E0354`（符号名 `SPIN_EVAL_ERROR`，状态 `现行`）：用于编译期纯度违例、步数/递归栈深超限、编译期 `struct invariant` 违例、编译期算术溢出/除零/移位越界/下标越界、以及无 `.jn` 实现体的外部 `const fn` 编译期求值失败；
   - 非常量引用 / `const { ... }` 捕获外层运行期绑定继续复用 `E0344_NON_CONST_EXPR`；常量求值环复用 `E0342_CYCLIC_TYPE_OR_CONST`；普通泛型内 `const { sizeof<T>() }` 复用 `E0340`。

### 2.2 标量内建原语 `const` 资格真值源（`library/builtin/scalars.jni` → `builtin-sync` → `R17`）

- 落实 `P-30` 附录 F.4 与 G.3 #3：为 `library/builtin/scalars.jni` 中所有**纯确定性标量方法/硬件原语**标记 `const` 资格（覆及 `leading_zeros`/`trailing_zeros`/`count_ones`/`count_zeros`/`reverse_bits`/`swap_bytes`/`rotate_left`/`rotate_right`/`wrapping_*`/`saturating_*`/`checked_*`/`overflowing_*`/`widening_mul`/`carrying_add`/`borrowing_sub`/`div_euclid`/`rem_euclid`/`midpoint`/`abs`/`unsigned_abs`/`saturating_abs`/`to_le_bytes`/`to_be_bytes`/`from_le_bytes`/`from_be_bytes`/`to_bits`/`from_bits`/`is_nan`/`is_infinite`/`is_finite`/`is_sign_positive`/`is_sign_negative`/`abs`/`copysign`/`mul_add`/`min`/`max`/`clamp` 等纯标量原语；第 0 步给出完整逐项清单与 `builtin_sync` 单源方案）；
- 运行 `builtin-sync` 同步 `compiler/src/sema/builtins.gen.ts`、`builtins_ast.gen.ts` 与 `R17`（禁止手改生成物），使 `ConstEval` 依据单一真值源判定内建原语的 `const` 资格与求值语义，确保批次 S1 `std.math`/`std.hash`/`std.time`/`std.codec` 的 `const fn` 畅通无阻。

### 2.3 统一 `ConstEval` 编译期求值引擎（`sema/const_eval.ts` + `verify/decl_check/`）

在 `Ref-1d` 已收口的 `sema/const_eval.ts` 基础上升级统一 `ConstEval` 引擎（严守 `E37` 零模块级可变状态与 `E43` 模块依赖方向，严禁另建平行求值器）：

1. **定义处纯度检查与捕获屏障**：
   - `const fn` 定义处走完整 `resolver`、`decl_check` 与 `ownership_checker`；
   - `const fn` 与 `const { ... }` 体内严禁任何外部能力标签（`Net`/`FileSystem`/`Env`/`Process`/`IO`/`Unsafe`）、严禁调用非 `const fn` 的运行期函数、严禁运行期域分配（`new heap`/`new gc`/`new arena`/`new handle`/`new shared`/`new stack`）、严禁读写全局 `static`、严禁 `dyn` / `fiber` / `.await`（违者报 `SPIN_EVAL_ERROR`，闭环 `p11`）；
   - `const { ... }` 严禁捕获外层运行期函数的形参或局部 `val`/`var` 绑定（报 `E0344_NON_CONST_EXPR`，闭环 `p16`）。
2. **可回填值域（Liftable Types）**：
   - `const { ... }` 与顶层 `const` 产出的最终值类型必须满足 **`TrivialCopy ∧ ¬IsView`** 或静态驻留 **`literal`**（含全部标量、`bool`、`char`、`literal`、定长数组 `[N]T`、元组及字段递归满足的纯值 `struct`/`enum`）；
   - **严禁**返回堆引用计数 `String` 或视图 `[]T` / `str`（报 `SPIN_EVAL_ERROR` 或 `E0344`，第 0 步对齐精确诊断码）；`const fn` 内部局部计算允许读写局部 `var`、控制流（`if`/`match`/`guard`/`while`/`for`）及借用局部定长数组切片。
3. **四条红队防御铁律**：
   - **硬上限**：单次根求值步数上限 **`MAX_CONST_STEPS = 1_000_000`**、最大调用栈深度 **`MAX_CONST_CALL_DEPTH = 128`**，超限立即中止报 `SPIN_EVAL_ERROR`（闭环 `p10`）；
   - **编译期强检 `struct invariant`**：在 `const fn` / `const { ... }` 中构造带 `invariant` 子句的 `struct`（如 `struct Duration { secs: i64; nanos: u32; invariant self.nanos < 1_000_000_000u32 }`）时，`ConstEval` 必须执行全部 `invariant` 断言，违例报 `SPIN_EVAL_ERROR`；
   - **跨模块装载 `.jn` 实现体**：求值跨模块 `pub const fn` 时，从已装载依赖模块的配对 `.jn`（`implFile`）读取函数体；目标为无实现体外部声明时失败关闭报 `SPIN_EVAL_ERROR`；跨模块常量求值环报 `E0342`；
   - **泛型 `const fn` 三条口径（附录 G.3 #3）**：
     - 定义处按普通泛型与类型集逐候选规则（`R03 §3.3`）检查；
     - `ConstEval` 仅在**具体调用点**代入具体类型 `T` 求值（如 `const { ilog2(16u64) }`、`const X: isize = ilog2(32u32)`）；
     - 泛型 `const fn` 体内 `sizeof<T>()` 作普通表达式合法（具体调用点折叠），但体内写 `const { sizeof<T>() }` 或 `[sizeof<T>()]u8` 仍报 `E0340`。
4. **全量常量使用位与算术确定性**：
   - 支持在顶层 `const X: T = f(...)`、`[N]T` 数组长度（`p12`）、常量泛型实参、`@spin if` 静态条件（`p08b`）及运行期表达式内联 `const { f(...) }` 位置直接求值折叠；
   - 在普通运行期表达式中调用 `const fn` 时作为普通纯运行期函数在 `jrt` / `C99` 正常执行（双栖调用）；
   - 整数除零/溢出/移位越界/数组或切片越界在编译期静态报 `SPIN_EVAL_ERROR`；浮点 `f32`/`f64` 运算规范化静默正 NaN（`0x7ff8_0000_0000_0000` / `0x7fc0_0000`），跨平台比特级确定。

### 2.4 双后端折叠、`E50` 差分与顺收已拍板 `G-65`

1. **双后端折叠与差分（`backend/js/` + `backend/lower/` + `backend/c99/`）**：
   - 将 `const { ... }` 折叠后的常量值无损传入 `jrt` 与 `C99`（含标量、元组、定长数组、纯值 `struct`/`enum`、`literal`），确保 `const { f(x) }` 与运行期 `f(x)` 在 `jrt` 与 `C99`（64 位 + `--target-bits=32`）下结果比特级 100% 一致；
   - 覆盖 `std.time.Duration`-like `struct invariant`、类型集泛型 `pub const fn ilog2<T: UnsignedInt>`、硬件原语（`leading_zeros`/`wrapping_*`/`rotate_*`/`widening_mul`）、数组长度 `[calc_len()]u8`、跨模块 `pub const fn` 与 `const` 循环/递归。
2. **闭环已拍板选 A 的 [`G-65`](../ledger/spec_gap_ledger.md#g-65)**：
   - 更新 `R19 §3` 与 `compiler/src/sema/target_config.ts`：
     - `spin.target_arch` 封闭值集扩充为 `{"x86_64", "x86", "aarch64", "arm", "riscv64", "wasm32"}`，三元组解析将 `i386`/`i686`/`ia32` 归一为 `"x86"`、`arm`/`armv7` 归一为 `"arm"`；
     - `spin.target_os` 封闭值集扩充为 `{"linux", "macos", "windows", "wasi", "freebsd", "freestanding"}`；
   - 补齐正反例（含 `--target=i686-pc-windows-msvc` 下 `spin.target_arch == "x86"` 与 `spin.target_pointer_width == 32` 均通过，未知架构如 `"mips"` 仍失败关闭报 `E0344`），并按只追加规则推进 `docs/ledger/spec_gap_ledger.md` 中 `G-65` 状态轨迹。
3. **规范与目录同步**：
   - 更新 `R19`（新增/扩充 `const fn` 与 `const { ... }` 权威正文并将状态转正为“现行”，更新 §3 `G-65` 封闭值集）、`R05`（`.jni` `pub const fn` 签名配对）、`R14`（`grammar-sync`）、`R15`（`diag-sync`）、`R17`（`builtin-sync`）与 `regression_catalog.md`，确保 `spec_audit.ts` `D1=0`/`D2=0`。

### 2.5 明确不在本单范围（严禁扩 scope）

- ❌ `@spin fn<T>`、`@spin for $k`、`@spin error`、`$` 词法与 `.spun/` 两阶段管线（留待 `S3-Spin-4`）；
- ❌ `spin.feature(...)` 与 `Tapestry.toml [features]`（保持 `E0109` 后置）；
- ❌ 严禁扩展 `const fn` 接受或返回 `type`（2026-12-12 `G-60` 裁定已锁死 `const fn` 仅做纯值计算）；
- ❌ 修改 `compiler/src/fv/**`、`compiler/tests/fv/**` 与 `library/std/`。

---

## 3. 第 0 步（触点扫描与设计卡）必答清单

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md` 并回答以下具体问题（附源码行号与基线复现）：

1. **现状基线复现**：复现探针 `p08`、`p08b`、`p10`、`p11`、`p12`、`p13`、`p16` 与 `--target=i686-pc-windows-msvc` 下求值 `spin.target_arch` 的现状报错。
2. **真值源与内建 `const` 资格方案**：核对 `R14`、`R15`（确认 `E0354` 空闲）、`library/builtin/scalars.jni` 与 `builtin_sync.ts` 现状，给出纯标量原语 `const` 资格的单一真值源标记语法与完整原语清单。
3. **统一 `ConstEval` 架构与不违背 `E43`/`E37` 设计**：核查 `sema/const_eval.ts`、`verify/decl_check/ctfe.ts` 与 `sema/check.ts` 现状，说明如何统一升级为支持语句/循环/递归/`struct invariant`/跨模块 `.jn` 体/类型集泛型具体调用点求值的单源 `ConstEval`，并避免 `sema/` 反向导入 `verify/` 违反 `E43`。
4. **回填值域与双后端折叠落点**：说明 `const { ... }` 产出的标量、元组、定长数组、纯值 `struct`/`enum`、`literal` 在 `CoreExpr` 注解、C99 降级（`backend/lower/` + `backend/c99/`）与 `jrt`（`backend/js/gen.ts`）中的传递与折叠机制。
5. **并发防撞核查**：确认修改清单严格不触碰 `compiler/src/fv/**`、`compiler/tests/fv/**` 与 `library/std/`。

---

## 4. 验收标准与门禁要求

1. **全量回归与审计**：
   - `node compiler/tools/regress.ts --full` 全绿（含 `grammar-check`/`diag-check`/`attr-check`/`builtin-check`、`E36`/`E37`/`E42`/`E43`/`E48`/`E49`/`E50`、`spec_audit`、`docs_audit`）；
   - 按 `implementation_sop.md` 执行 `spec_corpus --cross-check` 并如实记录结果；
   - `node compiler/tools/docs_audit.ts` 与 `node compiler/tools/spec_audit.ts` 退出码均为 `0`（`D1=0` / `D2=0`）。
2. **正反例、双后端差分与变异锁**：
   - 正式回归覆盖：`p08`/`p08b`、`p10`（递归深度 128 报 `E0354`）、步数 `1_000_000` 超限报 `E0354`、`p11`（副作用/分配/`IO` 报 `E0354`）、`p12`（`const` 与 `[N]T` 数组长度）、`p13`（`.jni` 禁写体与 `const {}`）、`p16`（捕获运行期形参报 `E0344`）、`trait`/`impl Trait` 禁 `const fn`、返回 `String`/`[]T` 拒、`struct invariant` 编译期违例报 `E0354`、跨模块 `pub const fn`、循环引用报 `E0342`、泛型 `const fn ilog2<T: UnsignedInt>` 与 `const { sizeof<T>() }` 报 `E0340`、`G-65` `"x86"`/`"arm"`/`"freebsd"` 正反例；
   - `E50` 双后端（`jrt` ↔ `C99` 64 位 + 32 位）验证 `const { f(x) } == f(x)` 比特级一致（覆盖循环、递归、纯值 `struct`/`enum`、`Duration`-like `invariant`、泛型标量硬件原语）；
   - 执行本批次新种子 fuzz（种子区间 `docs/orchestrator/batches/B-20261213-s3-spin-3/fuzz_seeds.json`：`[821093000, 821094000]`）并做撤回变异验证关键规则非空转。
3. **台账与文档闭环**：
   - `docs/ledger/spec_gap_ledger.md` 中 `G-65` 按只追加规则标“待验收（已回填落地）”；
   - 任务日志 `docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md` 逐项标明“根本解决 / 临时补丁”并只报实测；
   - 完成后在本文末追加“完成情况汇总”（实施方只写到“自检通过，待独立验收”）。
