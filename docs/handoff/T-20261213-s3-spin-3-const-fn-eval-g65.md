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
   - `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/`（重点对应 `p08`、`p08b_const_fn_and_const_block_pos.jn`、`p10_spin_fn_recursion_limit_neg.jn`、`p11_spin_fn_side_effect_neg.jn`、`p12_spin_const_and_array_len_pos.jn`、`p13_spin_in_jni_blueprint_neg.jn`、`p16_spin_fn_non_const_arg_neg.jn`）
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

## 第 0 步核对补充（claude-acceptance，2026-12-13）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【码号裁定】SPIN_EVAL_ERROR 不得使用 E0354：已拍板的 P-23b 附录 F Q2（2026-12-11）明确把 E0354 定为 E0354_ITER_FN_RECURSION_OR_DEPTH，拍板后登记，随 Wave 2B 落地。P-30 §3.3.1 #2 与附录 F.4 #2 规定合入时取下一空号、不预占，所以本单改登记 E0355_SPIN_EVAL_ERROR（R15 现行表和全部活跃提案中 E0355 都未占用；P-30 附录 B.3 #5 只是旧草案提到过这个号）。设计卡、spec_corpus 目录（改为 E0355/）、单测、R15/R19 正文中的 E0354 一律同步改为 E0355；R15 不得登记或预留 E0354；diagnostics/run_tests.ts 的计数断言照常 +1。
- 【确认项 #1 答复：同意】直接标量常量表达式不经 const fn/const {} 时，出错继续报 E0344：顶层 const 依据 R01 §1 第 50 行；@spin if 条件里调用非 const 函数、溢出、除零依据 R19 §2 第 61 行。进入 const fn 调用或 const {} 求值之后，溢出、除零、MIN%-1、移位越界、下标越界一律报 SPIN_EVAL_ERROR（E0355），依据交接单 §2.1 #2。R19 正文要把这条分界写明，两侧各附一个示例。
- 【确认项 #2 答复：同意，附限定】顶层或成员 `const X: T` 的声明类型不满足可回填值域时继续报 E0344（R01 §1 第 50 行同族）；const fn 的具体返回类型、const {} 的结果类型不可回填时报 E0355。去掉 str 有 P-30 §3.3.2 第 3 条和交接单 §2.3 #2 作依据，但要同批把可回填值域明文写进 R01 §1 的 const 条款（第 50 行一带）和 R19，并改掉 ctfe.ts verifyConstDecl 报错文案中“字节切片”的旧说法。限定：泛型 const fn 的返回类型或形参只要含未实例化类型形参 T，就不要因为“T 无约束、可能是 String 或视图”在定义处报错；可回填检查放到具体调用点代入之后，以及 const {} 和顶层 const 的回填出口处做（静态代入类型加动态 isLiftableConstVal 双检）。依据是 P-30 附录 F.4 和 G.3 #3：定义处按普通泛型检查，只在具体调用点求值。
- 【确认项 #3 答复：同意，附三条约束】(a) 本单只改 library/builtin/scalars.jni，不开放 string.jni 中 literal 的 len/is_empty/byte_at（交接单 §2.2 范围之外）。(b) scalar 的 Eq/Ord/Hash/Default/Clone 都实现在 impl Trait 中，按 P-30 §3.3.2 第 3 条不能标 const；在 R19 或 R17 注明“const fn 里比较大小用运算符，不调用 .cmp()/.eq()/.clone()”。(c) 每个标 const 的 f32/f64 方法，ConstEval 结果都必须与 jrt 和 C99 运行期现有实现逐位一致，包括 min/max/clamp 遇 NaN 和 ±0.0 的取舍、round 与 round_ties_even 的舍入、sqrt、fract；mul_add 必须真正单次舍入的融合乘加，不能用 JS 双精度 a*b+c 代替。做不到逐位一致的方法就不标 const，按失败关闭处理，并写进任务日志“需留意事项（告知）”；E50 差分要对每个标 const 的浮点方法覆盖边界输入。不臆造 div_euclid/rem_euclid/midpoint 和整数 abs，同意。
- 【确认项 #4 答复：同意】依据 P-30 §3.5 第 1 条第 2 款：.jni 中严禁写 const fn 函数体和 const {} 块。.jni 任意围栏中出现 ConstBlockExpr 或带体 const fn 一律报 E0105_JNI_PARSE_ERROR，与现行 spin_prune.ts checkSpinIfInBlueprint 对 @spin if 的报法一致。
- 【补触点】(1) compiler/src/jenny_cli.ts：第 80–81 行帮助文字中的 --target-os 和 --target-arch 取值列表，以及第 290 行一带的非法取值报错文案，都要随 G-65 补上 x86、arm、freebsd；单独写 --target-arch=x86/arm 时与指针宽度的关系沿用现有语义，不新增报错，在日志里写明。(2) C99 浮点位模式辅助 jn_const_f32_bits/jn_const_f64_bits：如果落在 runtime/c99/rt_core.h，要列进触点矩阵；并逐一确认所有发射位置都能用函数调用，文件作用域静态初始化器里函数调用不是常量表达式。如需在 compiler/runtime/ 新增 jrt 辅助，同步登记 lower_import_guard.ts。(3) verify/decl_check/type_utils.ts:83 的 EXPR_KINDS 已含 ConstBlockExpr，补进矩阵并标“不改”。
- 【浮点差分口径】规范只要求 ConstEval 结果规范化为正静默 NaN，运行期 C99 不做规范化（x86 默认 NaN 带符号位）。所以 E50 中“const { f(x) } == f(x) 比特级一致”只对非 NaN 结果逐位比较，-0.0、±Inf、次正规数也逐位比。会产生 NaN 的用例，两侧都断言 is_nan()，编译期一侧另断言 to_bits() 等于规范值 0x7ff8_0000_0000_0000 / 0x7fc0_0000；不要求运行期 NaN 位模式与编译期一致。
- 【推导边界落文】const fn 内禁 try_as、?、raise、catch、mask 和 Unsafe，在 R19 正文里分别注明推导依据：R14 ConstFnDecl 已禁止 `! E` 返回和 mask 子句；try_as 是未标 const 的内建方法；能力标签禁令见 P-30 §3.3.2 第 2 条。闭包字面量（ClosureExpr）和 const {} 内的 return 没有直接条文，作为本版失败关闭边界实现，并在任务日志“需留意事项（告知）”中逐条列出，方便验收时让用户知情；不再增加设计卡 FC-5 以外的新禁令。
- 【补探针】(1) 依赖模块 .jni 中写 `pub const X: T = f(...)`，f 是 pub const fn，配对 .jn 有函数体；在导入方用 jrt 和 C99（64 位与 32 位）各跑一次，确认值一致。(2) @spin if 条件中调用本模块 const fn 的正例，再配一个跨模块仍报 E0109 的反例。(3) 撤回变异再加两刀：撤回 blueprint_signature.ts 的 const 修饰符比对（E0114 语料必须变红）；撤回 .jni 中 ConstBlockExpr 的禁令（p13 等价语料必须变红）。
- 【小修正】批次种子区间以 docs/orchestrator/batches/B-20261213-s3-spin-3/fuzz_seeds.json 的 seed_range [821093000, 821094000] 为准，设计卡 §8 写成半开区间的地方改成一致写法；领号时追加到该批次表的 allocations。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（工作分支 `orch/T-20261213-s3-spin-3-const-fn-eval-g65`）
- **核心代码提交**：`5ffe63040`、`0c9dac5f2`、`e2cc21666`、`83cd4299a`（最终代码提交，已通过主控 `orchestrator.ts verify` 入账；全部为根本解决，0 项临时补丁）
- **任务日志与设计卡**：[`docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md`](../log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md)

### 核心交付摘要

1. **规范与真值源零漂移同步**：解除 `R14` `ConstFnDecl` / `ConstBlockExpr` 的 `deferred` 并允许无体 `.jni` `pub const fn` 签名；按第 0 步核对补充在 `R15` 新增现行码 **`E0355_SPIN_EVAL_ERROR`**（不占用 `P-23b` 的 `E0354`）；`R19` 落笔 §3 `const fn` / `const { ... }` 权威正文与 §4 `G-65` 封闭目标表；同步 `R01`、`R05`、`R17` 与 `library/builtin/scalars.jni`（396 项纯标量/数组/切片/区间原语标 `pub const fn`，经 `builtin-sync` 自动回填 `R17` 表 4 `` `const` `` 列与 `builtins.gen.ts`）；`grammar-check`、`diag-check`、`attr-check`、`builtin-check` 全零漂移。
2. **统一 `ConstEval` 引擎与全消费点闭环**：新增 `core/const_val.ts`（无损 `ConstVal` + 规范化静默正 NaN）、`sema/const_eval_builtins.ts`（78 个去重纯内建方法单源实现，含真单次舍入 `ieeeFma`，已入 `lower_import_guard.ts`），升级 `sema/const_eval.ts` 统一三层求值引擎（双上限 `1_000_000` 步 / `128` 层、`struct invariant` 强检、局部切片不逃逸、泛型调用点代入、跨模块 `.jn` 实现体装载、零模块级可变状态）；`ctfe.ts` 单一 `checkConstPurity` 与 `isLiftableConstType`、外层捕获屏障（`E0344`）、`inConstBlock` `sizeof<T>()`（`E0340`）、`.jni` 配对（`E0114` / `E0105`）、`@spin if` 本模块 `const fn`/`const {}`、以及 `resolver`/`borrow_cfg`/`ownership`/`effect_inferencer`/`bounds_prover`/`arena_elide` 全显式闭环。
3. **双后端折叠、`G-65` 闭环与同源根治**：新增 `backend/c99/emit_const.ts` 并接入 `lower` / `c99` / `js` 双端无损折叠；同源根治 C99 32 位 `-O0` 下 `fmax(-0.0, +0.0)` 返回 `-0.0` 问题（`emit_decl.ts` + `emit_builtin.ts` 改用严格 IEEE 754 `-0.0 < +0.0` 的 `__jn_fmin`/`__jn_fmax`）；`target_config.ts` 与 `jenny_cli.ts` 闭环 `G-65`（`x86` / `arm` / `freebsd`）。
4. **台账与提案推进**：[`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md#g-65) `G-65` 按只追加规则推进为 `已回填`；[`P-30`](../design/specs/proposal/spin_metaprogramming_proposal.md) 卷首与[提案总表](../design/specs/proposal/README.md) 同步推进至 `S3-Spin-3` 自检通过、待独立验收。

### 提交态实测结果（提交 `83cd4299a`）

- **`node tools/orchestrator.ts verify`**：**通过（耗时 `1309.0s`，已入账）**
  - `preflight`：通过（`impact_scan` **0 处预测外变化**；`patch_census` 合计 **`S=102(+1) F=43(+1) T=5 R=214 W=166(+1) K=33 G=13`**，`T`/`R`/`K`/`G` 增量均为 `0`；`formal/` 未触及跳过）；
  - `regress`：**50 / 50 全部通过**（`E16 spec_corpus` 3460 条 `run 3438/3438`、`E15 spec_audit` `D1=0`/`D2=0`、`E19 tsc` 0 错、`E36 ty_audit` 8053 单元 0 冲突、`E37` 9/9+0/0、`E43` 147 文件 0 违规、`E50 c99_diff` clang `runtimeDiffPassed=84` + `compileOnlyDriverLimitPassed=4` + `failed=0` & GCC 通过，含 `G8:const_fn` 64/32 位比特级差分）；
  - `regress --catalog`：**314 / 314 一致**。
- **批次新种子 Fuzz**（[`docs/orchestrator/batches/B-20261213-s3-spin-3/fuzz_seeds.json`](../orchestrator/batches/B-20261213-s3-spin-3/fuzz_seeds.json) 领取 `821093000`，区间 `[821093000, 821094000]`）：`3006` 种子、`2047` 变异体（跳过 `953`）、`382035` 步、**健全性缺陷 `0`（内存）/ `0`（类型）**、审计缺陷 `0`、不可达语句增多 `0`。
- **导出副本 7 刀撤回变异**：`M1a`（`MAX_CONST_STEPS` → `E0355-N6` 红，且初跑揪出并根治 `+=`/`-=` 误拦 bug）、`M1b`（`MAX_CONST_CALL_DEPTH` → `const_fn_tests` 红）、`M2`（`struct invariant` → `E0355-N7` 红）、`M3`（外层捕获屏障 → `E0344-N23` 红）、`M4`（`scalars.jni` `leading_zeros` `const` → `E0355-P1` & `builtins/run_tests` 红）、`M5`（`blueprint_signature` `const` 比对 → `E0114-N51` 红）、`M6`（`.jni` `ConstBlockExpr` 禁令 → `E0105-N52` 红）——**7 / 7 全部实测变红**。

### 严守范围与交接

- 严格未触碰 `compiler/src/fv/**`、`compiler/tests/fv/**`、`library/std/` 与全局 `docs/tests/fuzz_seeds.json`；
- `@spin fn<T>`、`@spin for $k`、`@spin error`、`.spun/` 与 `spin.feature(...)` 继续保持 `E0109` 门禁，留待 `S3-Spin-4`。

## 验收结论

- **结论：** 退回返工
- **验收方**：`claude-acceptance`，2026-12-13；验收对象 `1038bca6`；报告 [`2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance.md`](../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance.md)
- **门禁**：主控事实块 `regress --full` 50/50、`--catalog` 一致、`impact_scan` 预测外 0；新种子 fuzz `821093001` 的唯一类型缺陷是既有 `D364`，不计入本单
- **留出探针**：48 条五维探针中 42 条符合期望（含 `jrt` / C99 64 / C99 32 三端差分），6 条暴露缺陷（5 条属本单，1 条为基线既有 `D475`）：
  - **A（必修，编译期折叠错值）**：泛型 `const fn same<T: Eq>(a, b) { a == b }` 以带用户 `impl Eq` 的结构体或枚举实例化时，`ConstEval` 按结构比较，`const { same(..) }` 与运行期 `same(..)` 结果相反。须失败关闭报 `E0355`（与非泛型 `==`、泛型 `<` 口径一致）
  - **B（必修，误拒）**：`ConstEval` 的元组分量判断用 `/^\d+$/`，匹配不到 `.p0`，`const fn` 中 `tp.p0`、`x.overflowing_mul(y).p0` 误报 `E0355`
  - **C（必修，误拒）**：`impl<T> Wr<T> { pub const fn get(self) -> T }` 定义处误报“返回类型不可回填”（外层 `impl` 的类型形参没算作未实例化形参）
  - **D（必修，误拒）**：`const { -128 }`（`i8`）、`neg(-128)`、`const fn` 返回 `i64` 最小值时误报 `E0355` 溢出（`R02 §1.1` 第 3 条）；直接常量路径的同根问题属基线既有，已登记 `D475`，建议一并根治
  - **E（必修，漏测）**：撤回闭包禁令、撤回间接调用禁令后，`spec_corpus` 与 `const_fn_tests` 都仍然全绿；两条禁令须各补一条单一成因的语料
  - **小修**：`jenny_cli.ts` 第 549 / 822 / 1052 / 1222 行用法串补 `freebsd`；`target_config.ts` 第 115 行注释过期；报错文案中的 `R19 §3.3` 应为 `§3.2`
- **撤回变异**：验收线 4 刀，MC（`G-65` `i686` 归一）、MD（`impl Trait` 禁 `const fn`）变红，MA、MB 全绿（即缺陷 E）
- **台账**：新登记 `D475`（基线既有）；`G-65` 与 `P-30` 不追加验收状态
- **返工须知**：返工方在文末追加 `## 完成情况汇总（返工）`；报告 `defect/` 探针在返工后结论会变，须写进 `impact-predict`（见报告 §7 第 7 条）

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（工作分支 `orch/T-20261213-s3-spin-3-const-fn-eval-g65`）
- **返工代码提交**：`137ddccd4`（已通过主控 `orchestrator.ts verify` 入账；全部为根本解决，0 项临时补丁）
- **任务日志**：[`docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md`](../log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md)（§15 返工轮记录）

### 返工清单处理结果

1. **[A] 泛型 `T: Eq` 自定义 `impl Eq` 失败关闭**：`const_eval.ts` 新增 `rtValContainsExplicitEq` 并接入 `decl_index.ts` / `ctfe.ts` 的 `hasExplicitEq`（含依赖 `.jn` `constPrivateExplicitEq`），凡 `==`/`!=`（直接 `== null` 判空与内建 `Ordering` 除外）涉及带自定义 `impl Eq` / `@operator("==")` 的结构体、枚举或复合值一律失败关闭报 `E0355`；`defect/d1`、`defect/d1b` 均报 `E0355`，新增语料 `E0355-N16.jn`（结构体）与 `E0355-N17.jn`（枚举）。
2. **[B] 元组分量 `.pN` 支持**：`const_eval.ts` 新增 `parseTupleFieldIndex`（`/^p(0|[1-9]\d*)$/`）支持 `.pN` 读取与赋值；`defect/d2` 零诊断且三端均得 `14`；补正例语料 `E0355-P3.jn` 与 `E50` `G8:const_fn` 中 `overflowing_mul` / `overflowing_add` / `widening_mul` / `carrying_add` 的 `.p0`/`.p1` 64/32 位双端差分。
3. **[C] 泛型固有 `impl<T>` `const fn` 返回 `T`**：`decl_rules.ts` + `ctfe.ts` 将外层 `impl<T>` 类型形参及 `Self` 并入 `fnTpSet`；`decl_index.ts` + `const_eval.ts` 透传 `implTypeParams` 并在调用点从 `implArgs` / `recvTy` 代入；`defect/d3` 零诊断且三端均得 `42`，并已纳入 `E0355-P3.jn` 与 `E50` 双端差分。
4. **[D + D475] 负号直作整数字面量最小值**：`const_eval.ts` 新增共用助手 `evalNegIntLiteral` 按 `R02 §1.1` 第 3 条（保留 `R01 §2.7` `-(128)` 口径）同时修复 `const fn`/`const {}` 与直接常量路径；`defect/d4` 与 `defect/l01` 均零诊断，已按只追加规则推进 [`D475`](../ledger/compiler.md#d475) 为 `已修，待独立验收`，并在 `E0355-P3.jn` 覆盖 `i8`/`i16`/`i32`/`i64`/`isize` 最小值。
5. **[E] MA / MB 单因语料补齐**：新增单因语料 `E0355-N18.jn`（仅定义闭包不调用）与 `E0355-N19.jn`（仅经 `fn` 形参间接调用），并拆分 `const_fn_tests.ts` 用例 2 钉住文案；导出副本撤回变异 **MA**（`E0355-N19` + `const_fn_tests`）、**MB**（`E0355-N18` + `const_fn_tests`）、**M_eq**（`E0355-N16`/`N17`）均 100% 变红。
6. **[小修 + `impact-predict`]**：`jenny_cli.ts` 4 处 `--target-os` 用法串补 `freebsd`；`target_config.ts` 更新第 115 行过时注释；捕获屏障与 `const {}` 报错文案节号对齐 `R19 §3.2`（`spin_prune.ts` `.jni` 对齐 `R19 §3.1`）；任务日志 `impact-predict` 已覆盖 `defect/d1`、`d1b`、`d2`、`d3`、`d4`、`l01`。

### 返工提交态实测（提交 `137ddccd4`）

- **`node tools/orchestrator.ts verify`**：**通过（耗时 `1416.9s`，已入账）**
  - `preflight`：通过（`impact_scan` **0 处预测外变化**；`patch_census` **`S=102(+1) F=43(+1) T=5 R=214 W=166(+1) K=33 G=13`**；`formal/` 未触及跳过）；
  - `regress`：**50 / 50 全部通过**；
  - `regress --catalog`：**一致**。
- **专项与 48 条验收探针**：`E0355` 语料 **22/22**、`const_fn_tests` **7/7**、`c99_diff --filter G8:const_fn` **2/2（64/32 位 `NATIVE_OK`）**、`tsc` **0 错**、`lower_import_guard` **147 文件 0 违规 / 47/47**、`state_guard` **27/27 + 9/9**、`run_probes.sh` **48/48 全部符合期望**。

## 复核结论

- **结论：** 不通过（待用户裁定）
- **复核方**：`claude-acceptance`，2026-12-14；复核对象 `dba0e286`（返工代码 `137ddccd`）；报告 [`2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework.md`](../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework.md)
- **上一轮 A–E 与小修**：全部合格。首轮 48 条探针全部复跑，结论均符合预期；撤回变异 M_eq、MA 均变红；修法均为根本修复，`patch_census` 与首轮相同
- **本轮新发现（硬熔断原因）**：
  - **F（本单健全性缺陷）**：`const fn` 内对嵌套在结构体字段、元组分量或数组元素中的 `[N]T { fill: x }` 数组做元素写入时，`ConstEval` 静默丢弃写入，编译期结果与运行期不一致（例如 `s.arr[2] = 9` 编译期得 4、运行期得 9），且零诊断。错值能进入类型层：`[fil()]u8` 被定型为 `[4]u8`，而运行期 `fil()` 为 9。根因是 `sema/const_eval.ts` `AssignStmt` 物化惰性 `arr_fill` 后只在路径首段写回。首轮提交已存在，属首轮漏检，不是返工引入
  - **G（误拒）**：`const fn` 中的 `own` 表达式一律报 `E0355`，泛型构造器 `make(own x: T) -> Wr<T>` 写不出来
- **裁定请求**：见回执 `human_gate`。推荐退回实施线修 F + G，并补“`const { f() } == f()` 自动差分”守卫
- **台账**：`D475` 修法本轮复核合格，因本单不通过，暂不追加“已验收”；未新增台账

---

## 人工决策记录（Q1：Rework review of S3-Spin-3: the first round's A–E and minor ）

- **选择：** A（Send back to the implementation line for one more local-fix round (recommended): fix F's arr_fill write-back at any depth, support OwnExpr for G, and add a systematic `const { f() } == f()` differential guard on jrt and C99 64/32）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐选 A：统一左值槽位写回根治任意深度 arr_fill（含 ensureBacking/slice_ref 同源排查），支持 OwnExpr，并补齐 const { f() } == f() 双后端系统性差分守卫
- **拍板人与时间：** human，2026-12-14 00:55:16 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261213-s3-spin-3/decisions/T-20261213-s3-spin-3-const-fn-eval-g65_Q1.md`

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（工作分支 `orch/T-20261213-s3-spin-3-const-fn-eval-g65`，依据 Q1 = A 执行返工轮 2）
- **返工轮 2 代码提交**：`5cd0d1f59`（已通过主控 `orchestrator.ts verify` 入账；全部为根本解决，0 项临时补丁）
- **任务日志**：[`docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md`](../log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md)（§16 返工轮 2 记录）

### 返工轮 2 清单处理结果（Q1 = A）

1. **[F] 任意深度 `arr_fill` 槽位写回（含 `evalLValueCell` / `ensureBacking` 同源排查）**：将 `compiler/src/sema/const_eval.ts` 中 `AssignStmt`、`evalLValueCell` 与 `ensureBacking` 统一收口到带父槽位 getter/setter 的 `Cell` + `stepSlotField` / `stepSlotIndex` / `materializeArr` 机制；任何深度的嵌套 `arr_fill`（结构体字段、元组 `.pN`、外层数组元素、可变切片与 `mut self` 方法）物化后均立刻写回父槽位；确认 `const_eval.ts` 无其他未写回物化分支。`rework/defect/q10_tuple_edges.jn`、`q11_place_writes.jn` 在 `jrt` / C99-64 / C99-32 `--fn t` 全通；`q12_literal_vs_fill.jn` 的 `[fil()]u8` 已正确定型为 `[9]u8`（原文件 L29 `= [4]u8 { fill: 1 }` 严格报 `E0345_TYPE_MISMATCH`，临时改为 `[9]u8` 后三端 `--fn t` 全通）。
2. **[F 配套] 系统性 `const { f(...) } == f(...)` 双后端差分守卫**：新增正例语料 `compiler/tests/spec_corpus/E0355/E0355-P4.jn`（覆盖嵌套 `arr_fill` 写入、复合赋值、`.pN` 写入、嵌套 `as_mut_slice().swap`、`mut self`、`[st_arr()]u8` 与 `OwnExpr`）；`compiler/tests/sema/const_fn_tests.ts` 新增导出 `collectSystematicConstParityPrograms()` 与用例 8，自动扫描全部单文件 `E0355-P*` 正例与 `const_fn_tests` 的 `const fn` / `const {}` / 顶层 `const` 调用在 64/32 位 `jrt` 对拍；`compiler/tools/c99_diff.ts` 新增 `G8:const_fn:const_fn_systematic_parity` 在 `jrt` / C99-64 / C99-32 自动对拍全部收集程序。
3. **[G] `ConstEval` 支持 `OwnExpr`**：`const_eval.ts` 的 `evalConstIntExpr` 与 `evalExprRt` 均补充 `OwnExpr` 按值语义求值内部表达式；`rework/defect/q9b_own_in_const_fn.jn` 零诊断且三端 `--fn r` 均返回 `40`。
4. **[`impact-predict`]**：已在任务日志 §9 更新纳入 `rework/defect/q12_literal_vs_fill.jn`（`expected_new_reject`：`E0345`）、`q9b_own_in_const_fn.jn`（`expected_new_accept`：0 诊断）并注明 `q10`/`q11` 运行期转通过。

### 返工轮 2 提交态实测（提交 `5cd0d1f59`）

- **`node tools/orchestrator.ts verify`**：**通过（耗时 `1354.1s`，已入账）**
  - `preflight`：通过（`impact_scan` **0 处预测外变化**；`patch_census` **`S=102(+1) F=43(+1) T=5 R=214 W=166(+1) K=33 G=13`**，返工轮 2 全部 7 列 0 新增；`formal/` 未触及跳过）；
  - `regress`：**50 / 50 全部通过**；
  - `regress --catalog`：**一致**。
- **专项与撤回变异**：`E0355` 语料 **23/23**、`const_fn_tests` **8/8**、`c99_diff --filter G8:const_fn` **3/3（64/32 位 `NATIVE_OK`）**、`tsc` **0 错**、`lower_import_guard` **147 文件 0 违规 / 47/47**、`state_guard` **27/27 + 9/9**；导出副本撤回变异 **M_fill** 与 **M_own** 均在 `E0355`、`const_fn_tests` 与 `c99_diff --filter const_fn_systematic_parity` 三处精确翻红。

## 复核结论

- **结论：** 已验收
- **复核方**：`claude-acceptance`，2026-12-14；复核对象 `834f75cc`（返工轮 2 代码 `5cd0d1f5`）；报告 [`2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework2.md`](../tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_rework2.md)
- **门禁**：主控事实块 `regress --full` 50/50、`--catalog` 一致、`impact_scan` 预测外 0、新种子 fuzz `821093005` / `821093006` 均 0 / 0
- **F（嵌套 `fill` 写入）**：根本修复，统一 `Cell` 槽位写回。上一轮 3 条缺陷探针和本轮新增的二维 `fill` 别名、整体复制、`mut self`、切片、`swap`、跨模块写入探针，在 `jrt` / C99 64 / C99 32 三端都与运行期一致；`[fil()]u8` 正确定型为 `[9]u8`
- **系统性差分守卫**：撤回变异 M_slot（静默写错槽位）被 `const_fn_tests` 用例 8 的 `const { f() } == f()` 对拍抓到；M_field、M_mat 也都变红
- **G（`OwnExpr`）**：根本修复，`q9b` 与新增 `s02_own_edges` 三端一致
- **留出探针**：三轮累计 68 条全部符合期望
- **台账 / 提案收尾**：`D475`、`G-65` 追加“已验收（根本）”，总览状态改为已验收；`P-30` 卷首与总表追加“本单部分已验收”（仅 `S3-Spin-3`）
